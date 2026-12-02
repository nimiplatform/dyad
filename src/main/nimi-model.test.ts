import { beforeEach, expect, it, vi } from "vitest";
import { generateText } from "ai";
import {
  createNimiLocalAppAIConsumptionClient,
  type NimiLocalAppTextTurnInput,
} from "@nimiplatform/sdk/app";
import { createDyadTextModel } from "./nimi-model";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./nimi-session", () => ({ captureNimiSession: capture }));

const turns: NimiLocalAppTextTurnInput[] = [];
let lifetime: AbortController;
let supportedFeatures: string[];
let configRef: string | undefined;
beforeEach(() => {
  turns.length = 0;
  lifetime = new AbortController();
  supportedFeatures = ["input.pdf"];
  configRef = "0123456789abcdef0123456789abcdef";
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
    artifacts: { upload: unused, read: unused },
    voiceAssets: { list: unused, delete: unused },
  });
  capture.mockReturnValue({
    signal: lifetime.signal,
    services: {
      ai,
      aiConfig: {
        get: async () => ({
          record: configRef ? { configRef } : undefined,
          revision: "4",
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

it("uses the captured configuration and preserves Chinese content through the public adapter", async () => {
  const model = await createDyadTextModel();
  expect(model.supportsPdf).toBe(true);
  const result = await generateText({
    model,
    prompt: "制作一个计数器",
    maxRetries: 0,
  });
  expect(result.text).toBe("茶杯计数");
  expect(turns[0].configuration).toEqual({
    configRef: "0123456789abcdef0123456789abcdef",
    expectedRevision: "4",
  });
  expect(turns[0].messages[0].text).toBe("制作一个计数器");
});

it("uses a ready default selection without a named configuration", async () => {
  configRef = undefined;
  const model = await createDyadTextModel();
  const result = await generateText({ model, prompt: "你好", maxRetries: 0 });
  expect(result.text).toBe("茶杯计数");
  expect(turns).toHaveLength(1);
  expect(turns[0].configuration).toBeUndefined();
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
