import { beforeEach, expect, it, vi } from "vitest";
import { generateText, streamText } from "ai";
import {
  createNimiLocalAppAIConsumptionClient,
  type NimiLocalAppTextTurnInput,
} from "@nimiplatform/sdk/app";
import { createDyadTextModel } from "./nimi-model";
import { getModelClient } from "@/ipc/utils/get_model_client";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./nimi-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./nimi-session")>()),
  captureNimiSession: capture,
}));

const turns: NimiLocalAppTextTurnInput[] = [];
let lifetime: AbortController;
let supportedFeatures: string[];
let slotRecord: { slotId: string; revision: string } | undefined;

beforeEach(() => {
  turns.length = 0;
  lifetime = new AbortController();
  supportedFeatures = ["input.pdf"];
  slotRecord = { slotId: "main", revision: "4" };
  const unused = async (): Promise<never> => {
    throw new Error("Unexpected operation");
  };
  const ai = createNimiLocalAppAIConsumptionClient({
    text: {
      streamTurn: async (input) => {
        turns.push(input);
        return {
          events: (async function* () {
            yield {
              type: "delta",
              sequence: "1",
              traceId: "test",
              itemIndex: 0,
              text: "茶杯计数",
            };
            yield {
              type: "completed",
              sequence: "2",
              traceId: "test",
              finishReason: "stop",
            };
          })(),
          cancel: async () => {},
        };
      },
    },
    scenario: { execute: unused },
    scenarioJobs: {
      submit: unused,
      get: unused,
      subscribe: unused,
      cancel: unused,
    },
    artifacts: { upload: unused, uploadStream: unused, read: unused },
    voiceAssets: { list: unused, delete: unused },
  });
  capture.mockReturnValue({
    signal: lifetime.signal,
    services: {
      ai,
      aiConfig: {
        get: async () => ({
          record: slotRecord,
          revision: slotRecord?.revision ?? "0",
          effectiveSelections: [
            {
              capabilityContract: "text.generate",
              state: "ready",
              resource: {
                oneofKind: "cloud",
                cloud: { target: { supportedFeatures } },
              },
            },
          ],
        }),
      },
    },
  });
});

it("uses the captured slot selection and preserves Chinese content through the public adapter", async () => {
  const model = await createDyadTextModel();
  expect(model.supportsPdf).toBe(true);
  const result = await generateText({
    model,
    prompt: "制作一个计数器",
    maxRetries: 0,
  });
  expect(result.text).toBe("茶杯计数");
  expect(turns[0].selection).toEqual({
    slotId: "main",
    expectedRevision: "4",
  });
  expect(turns[0].messages[0].text).toBe("制作一个计数器");
});

it("uses a ready default slot selection without a committed revision", async () => {
  slotRecord = undefined;
  const model = await createDyadTextModel();
  const result = await generateText({ model, prompt: "你好", maxRetries: 0 });
  expect(result.text).toBe("茶杯计数");
  expect(turns).toHaveLength(1);
  expect(turns[0].selection).toEqual({ slotId: "main" });
});

it("keeps the original lifetime and never dispatches a later step after invalidation", async () => {
  const model = await createDyadTextModel();
  lifetime.abort(new Error("registration changed"));
  await expect(
    generateText({ model, prompt: "continue", maxRetries: 0 }),
  ).rejects.toThrow("registration changed");
  expect(turns).toHaveLength(0);
});

it("checks PDF support against the selected target and rejects oversized tool sets before dispatch", async () => {
  supportedFeatures = ["input.image"];
  const model = await createDyadTextModel();
  expect(model.supportsPdf).toBe(false);
  const tools = Array.from({ length: 65 }, (_, i) => ({
    type: "function" as const,
    name: `tool_${i}`,
    inputSchema: { type: "object" as const },
  }));
  await expect(async () =>
    model.doGenerate({ prompt: [], tools }),
  ).rejects.toThrow("64-tool limit");
  expect(turns).toHaveLength(0);
});

it("reuses the captured selection through the chat client without provider overrides", async () => {
  const { modelClient } = await getModelClient();
  slotRecord = { slotId: "main", revision: "5" };
  await generateText({
    model: modelClient.model,
    prompt: "first",
    maxRetries: 0,
  });
  const next = await getModelClient();
  await generateText({
    model: next.modelClient.model,
    prompt: "second",
    maxRetries: 0,
  });

  expect(turns.map((turn) => turn.selection)).toEqual([
    { slotId: "main", expectedRevision: "4" },
    { slotId: "main", expectedRevision: "5" },
  ]);
  for (const turn of turns) {
    expect(turn).not.toHaveProperty("providerOptions");
    expect(turn).not.toHaveProperty("headers");
  }
});

it("rejects a missing selection before sending any content", async () => {
  capture.mockReturnValueOnce({
    signal: lifetime.signal,
    services: { aiConfig: { get: async () => ({ effectiveSelections: [] }) } },
  });
  await expect(getModelClient()).rejects.toThrow(
    "Choose an available text generation model",
  );
  expect(turns).toEqual([]);
});

it("aborts an in-flight Adapter 0.11 stream turn immediately on session invalidation", async () => {
  let cancelled = false;
  let releaseSecondChunk!: () => void;
  const secondChunkGate = new Promise<void>((resolve) => {
    releaseSecondChunk = resolve;
  });
  const cancelTurn = vi.fn(async () => {
    cancelled = true;
    releaseSecondChunk();
  });

  const unused = async (): Promise<never> => {
    throw new Error("Unexpected operation");
  };
  const ai = createNimiLocalAppAIConsumptionClient({
    text: {
      streamTurn: async (input) => {
        turns.push(input);
        return {
          events: (async function* () {
            yield {
              type: "delta",
              sequence: "1",
              traceId: "in-flight",
              itemIndex: 0,
              text: "partial-",
            };
            await secondChunkGate;
            if (cancelled) return;
            yield {
              type: "delta",
              sequence: "2",
              traceId: "in-flight",
              itemIndex: 0,
              text: "never-delivered",
            };
            yield {
              type: "completed",
              sequence: "3",
              traceId: "in-flight",
              finishReason: "stop",
            };
          })(),
          cancel: cancelTurn,
        };
      },
    },
    scenario: { execute: unused },
    scenarioJobs: {
      submit: unused,
      get: unused,
      subscribe: unused,
      cancel: unused,
    },
    artifacts: { upload: unused, uploadStream: unused, read: unused },
    voiceAssets: { list: unused, delete: unused },
  });

  capture.mockReturnValueOnce({
    signal: lifetime.signal,
    services: {
      ai,
      aiConfig: {
        get: async () => ({
          record: slotRecord,
          revision: slotRecord?.revision ?? "0",
          effectiveSelections: [
            {
              capabilityContract: "text.generate",
              state: "ready",
              resource: {
                oneofKind: "cloud",
                cloud: { target: { supportedFeatures } },
              },
            },
          ],
        }),
      },
    },
  });

  const model = await createDyadTextModel();
  const callerAbort = new AbortController();
  const result = streamText({
    model,
    prompt: "stream until invalidated",
    abortSignal: callerAbort.signal,
    maxRetries: 0,
  });

  const chunks: string[] = [];
  const consume = (async () => {
    for await (const delta of result.textStream) {
      chunks.push(delta);
      lifetime.abort(new Error("The Nimi session ended."));
    }
  })();

  await consume.catch(() => undefined);
  expect(chunks).toEqual(["partial-"]);
  expect(cancelled).toBe(true);
  expect(callerAbort.signal.aborted).toBe(false);
  expect(cancelTurn).toHaveBeenCalled();

  // Subsequent step on the same model rejects immediately without dispatching.
  await expect(
    generateText({ model, prompt: "after invalidation", maxRetries: 0 }),
  ).rejects.toThrow("The Nimi session ended.");
  expect(turns).toHaveLength(1);
});
