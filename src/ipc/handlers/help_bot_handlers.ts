import { app } from "electron";
import { streamText, tool, isStepCount } from "ai";
import { z } from "zod";
import { createDyadTextModel } from "@/main/nimi-model";
import { searchWithJev } from "@/main/nimi-search";
import { captureNimiSession } from "@/main/nimi-session";

import log from "electron-log";
import { safeSend } from "../utils/safe_sender";
import {
  cancelOrphanedBaseStream,
  fastTextOutput,
} from "../utils/stream_text_utils";
import { createTypedHandler } from "./base";
import { helpContracts } from "../types/help";
import { DyadError, DyadErrorKind } from "@/errors/dyad_error";

const logger = log.scope("help-bot");

// In-memory session store for help bot conversations
type HelpMessage = { role: "user" | "assistant"; content: string };
const helpSessions = new Map<string, HelpMessage[]>();
const activeHelpStreams = new Map<string, AbortController>();

export function resetHelpSessions() {
  for (const controller of activeHelpStreams.values()) controller.abort();
  activeHelpStreams.clear();
  helpSessions.clear();
}

export function registerHelpBotHandlers() {
  app?.on?.("before-quit", resetHelpSessions);
  createTypedHandler(helpContracts.start, async (event, params) => {
    const { sessionId, message } = params;
    try {
      if (!sessionId || !message?.trim()) {
        throw new DyadError(
          "Missing sessionId or message",
          DyadErrorKind.External,
        );
      }

      // Clear any existing active streams (only one session at a time)
      for (const [existingSessionId, controller] of activeHelpStreams) {
        controller.abort();
        activeHelpStreams.delete(existingSessionId);
        helpSessions.delete(existingSessionId);
      }

      // Append user message to session history
      const history = helpSessions.get(sessionId) ?? [];
      const updatedHistory: HelpMessage[] = [
        ...history,
        { role: "user", content: message },
      ];

      const abortController = new AbortController();
      activeHelpStreams.set(sessionId, abortController);
      const signal = AbortSignal.any([
        abortController.signal,
        captureNimiSession().signal,
      ]);
      const model = await createDyadTextModel();
      let assistantContent = "";

      const stream = streamText({
        output: fastTextOutput(),
        model,
        abortSignal: signal,
        system:
          "Help the user use Dyad. Search the official documentation directory for relevant links. Never claim to have read a page you only have a link for.",
        tools: {
          find_dyad_docs: tool({
            description: "Find official Dyad guide links by topic.",
            inputSchema: z.object({ topic: z.string().min(1).max(120) }),
            execute: ({ topic }) => searchWithJev(`site:dyad.sh/docs ${topic}`, signal),
          }),
        },
        stopWhen: isStepCount(3),
        messages: updatedHistory as any,
        maxRetries: 1,
        onError: (error) => {
          let errorMessage = (error as any)?.error?.message;
          logger.error("help bot stream error", errorMessage);
          safeSend(event.sender, "help:chat:response:error", {
            sessionId,
            error: String(errorMessage),
          });
        },
      });

      // Read .fullStream now (not lazily) so the SDK's `teeStream()`
      // runs synchronously, then cancel the orphaned tee branch before
      // any chunks are pumped. See `cancelOrphanedBaseStream` for why
      // this is required.
      const fullStream = stream.fullStream;
      cancelOrphanedBaseStream(stream);

      (async () => {
        try {
          for await (const part of fullStream) {
            signal.throwIfAborted();
            if (part.type === "error") throw part.error;

            if (part.type === "text-delta") {
              assistantContent += part.text;
              safeSend(event.sender, "help:chat:response:chunk", {
                sessionId,
                delta: part.text,
                type: "text",
              });
            }
          }

          signal.throwIfAborted();
          // Finalize session history
          const finalHistory: HelpMessage[] = [
            ...updatedHistory,
            { role: "assistant", content: assistantContent },
          ];
          helpSessions.set(sessionId, finalHistory);

          safeSend(event.sender, "help:chat:response:end", { sessionId });
        } catch (err) {
          if (signal.aborted || (err as any)?.name === "AbortError") {
            logger.log("help bot stream aborted", sessionId);
            return;
          }
          logger.error("help bot stream loop error", err);
          safeSend(event.sender, "help:chat:response:error", {
            sessionId,
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeHelpStreams.get(sessionId) === abortController) activeHelpStreams.delete(sessionId);
        }
      })();

      return { ok: true } as const;
    } catch (err) {
      logger.error("help:chat:start error", err);
      throw err instanceof Error ? err : new Error(String(err));
    }
  });

  createTypedHandler(helpContracts.cancel, async (_, sessionId) => {
    const controller = activeHelpStreams.get(sessionId);
    if (controller) {
      controller.abort();
      activeHelpStreams.delete(sessionId);
    }
    return { ok: true } as const;
  });
}
