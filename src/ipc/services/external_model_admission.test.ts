// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { subscriptionBillingKey } from "./subscription_billing";
import type { UserSettings } from "@/lib/schemas";
import { DyadErrorKind } from "@/errors/dyad_error";
const mocks = vi.hoisted(() => ({ credits: vi.fn(), key: "checked-dyad-key" }));
vi.mock("@/ipc/utils/native_fetch", () => ({ default: mocks.credits }));
vi.mock("@/main/settings", () => ({
  readSettings: () => ({
    enableDyadPro: true,
    providerSettings: { auto: { apiKey: { value: mocks.key } } },
  }),
}));
vi.mock("./codex_subscription_account", () => ({
  getSubscriptionAccount: async () => ({
    connected: true,
    models: ["test-model"],
  }),
  markSubscriptionLimited: vi.fn(),
}));
vi.mock("./codex_subscription_auth", () => ({
  getCodexSubscriptionCredentials: async () => ({
    access: "test-access",
    accountId: "test-account",
  }),
}));
vi.mock("../shared/language_model_helpers", () => ({
  getLanguageModels: async () => [],
  getLanguageModelProviders: async () => [
    ...["custom", "lmstudio", "ollama"].map((id) => ({
      id,
      name: id,
      type: id === "custom" ? "custom" : "local",
      apiBaseUrl: "http://localhost:1234/v1",
    })),
    { id: "auto", name: "Dyad", type: "cloud", gatewayPrefix: "dyad/" },
    { id: "openai", name: "OpenAI", type: "cloud", gatewayPrefix: "" },
  ],
}));
vi.mock("../shared/remote_language_model_catalog", () => ({
  resolveBuiltinModelAlias: async (alias: string) =>
    alias === "dyad/auto/openai"
      ? { providerId: "openai", apiName: "test-model" }
      : null,
}));
vi.mock("electron-log", () => ({
  default: {
    scope: () => ({
      warn: vi.fn(),
      debug: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    }),
  },
}));
import { preflightSubscriptionTurn } from "./subscription_turn_preflight";
import {
  checkExternalModelAdmission,
  type ExternalModelAdmission,
} from "./external_model_admission";
import {
  startExternalModelUsage,
  interruptExternalModelUsage,
  finishExternalModelUsage,
} from "./external_model_usage";
import type { AutoModelCandidates } from "./auto_model_candidates";

const signal = () => new AbortController().signal;
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const balance = () =>
  new Response(
    JSON.stringify({
      totalCredits: 100,
      usedCredits: 1,
      budgetResetDate: "2026-10-01",
      userId: "test-user",
    }),
  );
const denied = () => new Response("out of credits", { status: 402 });
const billing = { connection: "local" as const, modelProvider: "ollama" };
const settings = () =>
  ({
    enableDyadPro: true,
    proModelUsage: "subscription",
    selectedChatMode: "local-agent",
    providerSettings: {
      auto: { apiKey: { value: mocks.key } },
      custom: { apiKey: { value: "provider-key" } },
    },
  }) as unknown as UserSettings;
beforeEach(() => {
  mocks.key = "checked-dyad-key";
  mocks.credits.mockReset().mockImplementation(async () => balance());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(["openai", "ollama", "lmstudio", "custom"])(
  "%s carries preflight admission into exactly its first external request",
  async (provider) => {
    const candidates: AutoModelCandidates = new Map();
    const turnSignal = signal();
    const admitted = await preflightSubscriptionTurn(
      {
        provider,
        name: "test-model",
        effortLevel: "medium",
      },
      settings(),
      turnSignal,
      candidates,
    );
    expect(admitted.externalModelAdmission).toBeDefined();
    expect(mocks.credits).toHaveBeenCalledTimes(1);
    // A duplicate post-acceptance lookup would now reject the accepted turn.
    mocks.credits.mockImplementation(async () => denied());
    const start = () =>
      startExternalModelUsage(
        admitted.model.name,
        turnSignal,
        billing,
        mocks.key,
        admitted.externalModelAdmission,
      );
    const first = await start();
    expect(first).toBeDefined();
    interruptExternalModelUsage(first, true);
    expect(mocks.credits).toHaveBeenCalledTimes(1);
    await expect(start()).rejects.toMatchObject({
      kind: DyadErrorKind.Precondition,
    });
    expect(mocks.credits).toHaveBeenCalledTimes(2);
  },
);

it("does not reserve external usage for a Nimi-bound automatic choice", async () => {
  const candidates: AutoModelCandidates = new Map();
  const turn = await preflightSubscriptionTurn(
    { provider: "auto", name: "auto", effortLevel: "medium" },
    settings(),
    signal(),
    candidates,
  );
  expect(turn.externalModelAdmission).toBeUndefined();
  expect(mocks.credits).not.toHaveBeenCalled();
});

it.each(["outage", "timeout", "malformed"])(
  "retains preflight's fail-open admission after %s",
  async (failure) => {
    if (failure === "outage")
      mocks.credits.mockRejectedValueOnce(new Error("offline"));
    if (failure === "timeout")
      mocks.credits.mockRejectedValueOnce(
        new DOMException("Timed out", "TimeoutError"),
      );
    if (failure === "malformed")
      mocks.credits.mockResolvedValueOnce(
        new Response('{"totalCredits":null}'),
      );
    const admitted = await preflightSubscriptionTurn(
      { provider: "openai", name: "test-model", effortLevel: "medium" },
      settings(),
      signal(),
    );
    mocks.credits.mockImplementation(async () => denied());
    const id = await startExternalModelUsage(
      "test-model",
      undefined,
      undefined,
      mocks.key,
      admitted.externalModelAdmission,
    );
    interruptExternalModelUsage(id, true);
    expect(mocks.credits).toHaveBeenCalledTimes(1);
    await expect(
      startExternalModelUsage(
        "test-model",
        undefined,
        undefined,
        mocks.key,
        admitted.externalModelAdmission,
      ),
    ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
  },
);

it("does not mint admission after confirmed denial", async () => {
  mocks.credits.mockResolvedValueOnce(denied());
  await expect(
    checkExternalModelAdmission(mocks.key, signal()),
  ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
});

it("requires a fresh check for another account and retires the mismatched admission", async () => {
  const admission = await checkExternalModelAdmission(mocks.key, signal());
  mocks.credits.mockImplementation(async () => denied());
  await expect(
    startExternalModelUsage(
      "test-model",
      undefined,
      billing,
      "different-key",
      admission,
    ),
  ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
  expect(mocks.credits.mock.calls[1][1].headers.Authorization).toBe(
    "Bearer different-key",
  );
  await expect(
    startExternalModelUsage(
      "test-model",
      undefined,
      billing,
      mocks.key,
      admission,
    ),
  ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
  expect(mocks.credits).toHaveBeenCalledTimes(3);
});

it("only one concurrent request can consume admission", async () => {
  const admission = await checkExternalModelAdmission(mocks.key, signal());
  mocks.credits.mockImplementation(async () => denied());
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      startExternalModelUsage(
        "test-model",
        undefined,
        billing,
        mocks.key,
        admission,
      ),
    ),
  );
  expect(results.map((result) => result.status)).toEqual([
    "fulfilled",
    "rejected",
  ]);
  if (results[0].status === "fulfilled")
    interruptExternalModelUsage(results[0].value, true);
  expect(mocks.credits).toHaveBeenCalledTimes(2);
});

it.each([undefined, {} as ExternalModelAdmission])(
  "checks callers without a valid minted admission (%j)",
  async (admission) => {
    mocks.credits.mockImplementation(async () => denied());
    await expect(
      startExternalModelUsage(
        "test-model",
        undefined,
        billing,
        mocks.key,
        admission,
      ),
    ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
    expect(mocks.credits).toHaveBeenCalledTimes(1);
  },
);

it("does not honor admission after its turn is cancelled", async () => {
  const controller = new AbortController();
  const admission = await checkExternalModelAdmission(
    mocks.key,
    controller.signal,
  );
  controller.abort();
  await expect(
    startExternalModelUsage(
      "test-model",
      controller.signal,
      billing,
      mocks.key,
      admission,
    ),
  ).rejects.toMatchObject({ kind: DyadErrorKind.UserCancelled });
  mocks.credits.mockImplementation(async () => denied());
  await expect(
    startExternalModelUsage(
      "test-model",
      signal(),
      billing,
      mocks.key,
      admission,
    ),
  ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
});

it("cannot reuse the admission after the first completed request", async () => {
  const admitted = await preflightSubscriptionTurn(
    { provider: "openai", name: "test-model", effortLevel: "medium" },
    settings(),
    signal(),
  );
  mocks.credits.mockImplementation(async () => denied());
  const reports = vi.fn(async () => Response.json({ chargedUsd: 0 }));
  vi.stubGlobal("fetch", reports);
  const start = () =>
    startExternalModelUsage(
      admitted.model.name,
      signal(),
      undefined,
      mocks.key,
      admitted.externalModelAdmission,
    );
  const id = await start();
  await finishExternalModelUsage(id, admitted.model.name, usage);
  expect(reports).toHaveBeenCalledTimes(1);
  expect(mocks.credits).toHaveBeenCalledTimes(1);
  await expect(start()).rejects.toMatchObject({
    kind: DyadErrorKind.Precondition,
  });
  expect(reports).toHaveBeenCalledTimes(1);
});

it("subscription requests cannot spend another account's admission after a settings change", async () => {
  const admitted = await preflightSubscriptionTurn(
    { provider: "openai", name: "test-model", effortLevel: "medium" },
    settings(),
    signal(),
  );
  mocks.key = "changed-account-key";
  mocks.credits.mockImplementation(async () => denied());
  const inference = vi.fn();
  vi.stubGlobal("fetch", inference);
  await expect(
    startExternalModelUsage(
      admitted.model.name,
      signal(),
      undefined,
      mocks.key,
      admitted.externalModelAdmission,
    ),
  ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
  expect(mocks.credits.mock.calls[1][1].headers.Authorization).toBe(
    "Bearer changed-account-key",
  );
  expect(inference).not.toHaveBeenCalled();
});

it.each(
  (["build", "ask", "plan", "local-agent"] as const).flatMap(
    (selectedChatMode) =>
      [true, false].map((enableDyadPro) => ({
        selectedChatMode,
        enableDyadPro,
      })),
  ),
)(
  "reports subscription usage only for Pro Agent ($selectedChatMode, Pro=$enableDyadPro)",
  async ({ selectedChatMode, enableDyadPro }) => {
    const billed = enableDyadPro && selectedChatMode === "local-agent";
    const turnSettings = { ...settings(), selectedChatMode, enableDyadPro };
    if (!billed) mocks.credits.mockImplementation(async () => denied());
    const requests = vi.fn(async (_url: string) =>
      Response.json({ chargedUsd: 0.1 }),
    );
    vi.stubGlobal("fetch", requests);
    const admitted = await preflightSubscriptionTurn(
      { provider: "openai", name: "test-model", effortLevel: "medium" },
      turnSettings,
      signal(),
    );
    // Check both steps at the usage service. Nimi inference never receives a billing credential.
    for (let step = 0; step < 2; step++) {
      const id = await startExternalModelUsage(
        admitted.model.name,
        signal(),
        undefined,
        subscriptionBillingKey(turnSettings),
        admitted.externalModelAdmission,
      );
      await finishExternalModelUsage(id, admitted.model.name, usage);
    }
    expect(mocks.credits).toHaveBeenCalledTimes(billed ? 2 : 0);
    const reports = requests.mock.calls.filter(([url]) =>
      url.endsWith("/track-usage"),
    );
    expect(reports).toHaveLength(billed ? 2 : 0);
  },
);
