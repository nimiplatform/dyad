import { app } from "electron";
import { and, desc, eq, sql } from "drizzle-orm";
import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";
import type { NimiIntegrationProviderCall } from "@nimiplatform/sdk/app";
import { db } from "../db";
import { apps, chats, messages } from "../db/schema";
import {
  companionId,
  companionOperations,
  listProjects,
  planProject,
  readReply,
  selectProject,
} from "../nimi/companion-contract";

export async function serveDyadCompanion(
  services: NimiElectronAppBusinessServices,
  signal: AbortSignal,
) {
  const integration = services.integration;
  const target = await integration.registerProvider({
    integrationId: companionId,
    displayName: app.isPackaged
      ? "Dyad installed workspace"
      : "Dyad development workspace",
    operations: companionOperations,
    skill:
      "Browse local projects and their recent chats, or create a planning conversation for a selected project.",
  });
  async function dispatch(call: NimiIntegrationProviderCall) {
    signal.throwIfAborted();
    const input: unknown = JSON.parse(call.inputJson);
    switch (call.operation) {
      case "dyad.projects.list": {
        listProjects.parse(input);
        return {
          projects: db
            .select({ id: apps.id, name: apps.name })
            .from(apps)
            .orderBy(desc(apps.updatedAt))
            .all(),
        };
      }
      case "dyad.chats.list": {
        const { projectId } = selectProject.parse(input);
        return {
          chats: db
            .select({ id: chats.id, title: chats.title })
            .from(chats)
            .where(eq(chats.appId, projectId))
            .orderBy(desc(chats.id))
            .limit(30)
            .all(),
        };
      }
      case "dyad.chats.read_reply": {
        const { projectId, chatId, messageId, offset } = readReply.parse(input);
        const content = sql`CAST(${messages.content} AS BLOB)`;
        const reply = db
          .select({
            id: messages.id,
            size: sql<number>`length(${content})`,
            part: sql<Buffer>`substr(${content}, ${offset + 1}, 65536)`,
          })
          .from(messages)
          .innerJoin(chats, eq(chats.id, messages.chatId))
          .where(
            and(
              eq(chats.id, chatId),
              eq(chats.appId, projectId),
              eq(messages.role, "assistant"),
              messageId === undefined ? undefined : eq(messages.id, messageId),
            ),
          )
          .orderBy(desc(messages.id))
          .limit(1)
          .get();
        if (!reply) {
          if (messageId !== undefined || offset)
            throw new Error("Reply no longer available");
          return { messageId: null, bytesBase64: "", nextOffset: null };
        }
        if (offset > reply.size) throw new Error("Invalid reply offset");
        const end = offset + reply.part.byteLength;
        return {
          messageId: reply.id,
          bytesBase64: Buffer.from(reply.part).toString("base64"),
          nextOffset: end < reply.size ? end : null,
        };
      }
      case "dyad.plan.create": {
        const { projectId, prompt } = planProject.parse(input);
        const project = db
          .select({ name: apps.name })
          .from(apps)
          .where(eq(apps.id, projectId))
          .get();
        if (!project) throw new Error("Project unavailable");
        const result = await services.ai.scenario.execute(
          {
            type: "text-generate",
            messages: [
              {
                role: "system",
                text: "Write a practical implementation plan for the user's app brief. Describe the screens, interactions and acceptance criteria. You have the project name and the brief only.",
              },
              {
                role: "user",
                text: JSON.stringify({ project: project.name, brief: prompt }),
              },
            ],
          },
          { signal },
        );
        signal.throwIfAborted();
        if (result.output.type !== "text-generate")
          throw new Error("Unexpected response");
        const text = result.output.items
          .filter((item) => item.type === "text")
          .map((item) => item.text)
          .join("");
        if (!text.trim()) throw new Error("No plan returned");
        const chatId = db.transaction((tx) => {
          const { id } = tx
            .insert(chats)
            .values({
              appId: projectId,
              title: prompt.slice(0, 80),
              chatMode: "ask",
            })
            .returning({ id: chats.id })
            .get();
          tx.insert(messages)
            .values([
              { chatId: id, role: "user", content: prompt },
              { chatId: id, role: "assistant", content: text },
            ])
            .run();
          return id;
        });
        return { chatId, text };
      }
      default:
        throw new Error("Unknown Dyad operation");
    }
  }
  try {
    while (!signal.aborted) {
      const batch = await integration.pollProvider({ waitMs: 25000 });
      for (const call of batch.calls) {
        signal.throwIfAborted();
        let resultJson = "",
          errorCode = "";
        try {
          resultJson = JSON.stringify(await dispatch(call));
        } catch {
          errorCode = "DYAD_WORKSPACE_REQUEST_FAILED";
        }
        signal.throwIfAborted();
        await integration.completeProvider({
          callId: call.callId,
          resultJson,
          errorCode,
        });
      }
    }
  } finally {
    if (!signal.aborted)
      await integration.unregisterProvider({ targetRef: target.targetRef });
  }
}
