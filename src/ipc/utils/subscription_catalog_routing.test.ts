import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { generateText, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createDyadTextModel } from "@/main/nimi-model";
import { normalizeModelSelection } from "./model_effort";

vi.mock("@/main/nimi-model", () => ({ createDyadTextModel: vi.fn() }));
import type { UserSettings } from "@/lib/schemas";
import { DyadErrorKind } from "@/errors/dyad_error";

vi.mock("../services/codex_subscription_auth", () => ({
  getCodexSubscriptionStatus: () => ({ connected: true, pending: false }),
  getCodexSubscriptionCredentials: async () => ({
    access: "test-access",
    accountId: "test-account",
  }),
}));
vi.mock("../services/codex_subscription_usage", () => ({
  startSubscriptionUsage: async () => "test-usage",
  interruptSubscriptionUsage: vi.fn(),
  finishSubscriptionUsage: vi.fn(),
}));
vi.mock("electron-log", () => ({
  default: {
    scope: () => ({
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      log: vi.fn(),
    }),
  },
}));
vi.mock("../shared/remote_language_model_catalog", () => ({
  FALLBACK_CODEX_CLIENT_VERSION: "0.155.1",
  getCodexClientVersion: () => "0.155.1",
  getBuiltinLanguageModelCatalog: async () => ({
    modelsByProvider: { openai: [{ apiName: "gpt-fallback" }] },
  }),
  resolveBuiltinModelAlias: async (alias: string) =>
    alias === "dyad/auto/openai"
      ? { providerId: "openai", apiName: "gpt-fallback" }
      : alias === "dyad/auto/anthropic"
        ? { providerId: "anthropic", apiName: "claude-paid" }
        : null,
}));
vi.mock("../shared/language_model_helpers", () => ({
  getLanguageModels: async () => [],
  getLanguageModelProviders: async () => [
    { id: "auto", name: "Dyad", gatewayPrefix: "dyad/", type: "cloud" },
    { id: "openai", name: "OpenAI", gatewayPrefix: "", type: "cloud" },
    {
      id: "anthropic",
      name: "Anthropic",
      gatewayPrefix: "anthropic/",
      type: "cloud",
    },
  ],
}));
import {
  getModelClient,
  setModelClientFetchForTesting,
} from "./get_model_client";
import {
  getSubscriptionAccount,
  resetSubscriptionAccount,
} from "../services/codex_subscription_account";
import { usesChatGPTSubscription } from "@/lib/subscriptionModels";

const settings = {
  enableDyadPro: true,
  proModelUsage: "subscription",
  selectedChatMode: "ask",
  providerSettings: { auto: { apiKey: { value: "pro-test-key" } } },
} as unknown as UserSettings;

beforeEach(() => resetSubscriptionAccount());
afterEach(() => {
  vi.unstubAllGlobals();
  setModelClientFetchForTesting(undefined);
});

it.each([
  ["empty", "direct", "stream"],
  ["error", "direct", "generate"],
  ["empty", "auto", "stream"],
  ["error", "auto", "stream"],
] as const)(
  "keeps a rejected Nimi turn off the %s subscription catalog for %s/%s",
  async (catalogFailure, selection, method) => {
    const paidFetch = vi.fn(async () => {
      throw new Error("Unexpected Pro request");
    });
    setModelClientFetchForTesting(paidFetch);
    const subscriptionFetch = vi.fn(async (url: string) => {
      if (url.includes("/models?")) {
        if (catalogFailure === "error") throw new Error("catalog offline");
        return Response.json({ models: [] });
      }
      expect(url).toBe("https://chatgpt.com/backend-api/codex/responses");
      return Response.json(
        {
          error: {
            message: "Model is not available for this ChatGPT account",
            code: "model_not_found",
          },
        },
        { status: 404 },
      );
    });
    vi.stubGlobal("fetch", subscriptionFetch);
    const account = await getSubscriptionAccount({ includeUsage: false });
    expect(
      usesChatGPTSubscription(
        { provider: "openai", name: "gpt-fallback" },
        settings,
        account,
      ),
    ).toBe(true);
    const previous =
      selection === "auto"
        ? { provider: "auto", name: "auto" }
        : { provider: "openai", name: "gpt-fallback" };
    const normalized = await normalizeModelSelection({
      ...previous,
      effortLevel: "default",
    });
    const rejected = vi.fn(async (): Promise<never> => {
      throw Object.assign(new Error("Model is not available"), {
        kind: DyadErrorKind.Validation,
      });
    });
    const model = Object.assign(
      new MockLanguageModelV4({ doGenerate: rejected, doStream: rejected }),
      { supportsPdf: false },
    );
    vi.mocked(createDyadTextModel).mockResolvedValueOnce(model);
    const { modelClient, runtimeModel } = await getModelClient();
    expect(normalized).toMatchObject(runtimeModel);
    const request = {
      model: modelClient.model,
      prompt: "Hello",
      maxRetries: 0,
    };
    const expectedFailure = {
      kind: DyadErrorKind.Validation,
      message: "Model is not available",
    };
    if (method === "stream") {
      const onError = vi.fn();
      const stream = streamText({ ...request, onError });
      await stream.consumeStream();
      expect(onError).toHaveBeenCalledWith({
        error: expect.objectContaining(expectedFailure),
      });
    } else {
      await expect(generateText(request)).rejects.toMatchObject(
        expectedFailure,
      );
    }
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(
      subscriptionFetch.mock.calls.filter(([url]) =>
        url.includes("/responses"),
      ),
    ).toHaveLength(0);
    expect(paidFetch).not.toHaveBeenCalled();
    expect(
      (await getSubscriptionAccount({ includeUsage: false })).models,
    ).toEqual(["gpt-fallback"]);
  },
);
