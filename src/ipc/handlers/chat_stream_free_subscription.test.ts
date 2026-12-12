// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { bindTestChat } from "@/testing/nimi_chat";
import { invalidateNimiSession } from "@/main/nimi-session";
import { eq } from "drizzle-orm";
import { chats, messages } from "@/db/schema";
import { writeSettings } from "@/main/settings";
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "@/testing/chat_flow_harness";

const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  process.env.E2E_TEST_BUILD = "true";
  return {
    ipcHandlers: new Map(),
    credits: vi.fn(),
    model: vi.fn(),
    account: vi.fn(),
    selection: vi.fn(),
  };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
vi.mock("@/ipc/services/codex_subscription_account", () => ({
  getSubscriptionAccount: h.account,
}));
vi.mock("@/ipc/services/codex_subscription_auth", () => ({
  getCodexSubscriptionCredentials: async () => ({
    access: "test-access",
    accountId: "test-account",
  }),
}));
vi.mock("@/ipc/services/codex_subscription_credit_check", () => ({
  checkSubscriptionCredits: h.credits,
}));
let harness: ChatFlowHarness;
beforeAll(async () => {
  harness = await setupChatFlowHarness({
    electronMock: h,
    provider: { id: "nimi" },
    selectedModel: { provider: "openai", name: "gpt-5" },
    chatMode: "local-agent",
    settings: {
      enableDyadPro: false,
      proModelUsage: "subscription",
      providerSettings: {},
    },
  });
}, 60_000);
beforeEach(async () => {
  h.account
    .mockReset()
    .mockResolvedValue({ connected: true, models: ["gpt-5"] });
  writeSettings({
    enableDyadPro: false,
    selectedChatMode: "local-agent",
    defaultChatMode: "local-agent",
    providerSettings: {},
  });
  await harness.db
    .update(chats)
    .set({ chatMode: "local-agent" })
    .where(eq(chats.id, harness.chatId));
  h.credits
    .mockReset()
    .mockRejectedValue(new Error("Free users must not check Pro credits"));
  h.model.mockClear();
  h.selection.mockReset();
  bindTestChat(h.model, h.selection);
  await harness.db.delete(messages);
});
afterAll(async () => {
  invalidateNimiSession();
  await harness?.dispose();
});

it.each(["build", "ask", "plan", "local-agent"] as const)(
  "keeps the stored %s mode for Pro without using a separate subscription for inference",
  async (chatMode) => {
    writeSettings({
      enableDyadPro: true,
      selectedChatMode: chatMode === "local-agent" ? "build" : "local-agent",
      providerSettings: { auto: { apiKey: { value: "pro-key" } } },
    });
    await harness.db
      .update(chats)
      .set({ chatMode })
      .where(eq(chats.id, harness.chatId));
    const result = await harness.streamChat(
      "Say hello without changing files.",
    );
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(h.account).not.toHaveBeenCalled();
    expect(h.credits).not.toHaveBeenCalled();
    expect(h.model).toHaveBeenCalled();
    const storedChat = await harness.db.query.chats.findFirst({
      where: eq(chats.id, harness.chatId),
    });
    expect(storedChat?.chatMode).toBe(chatMode);
    const stored = await harness.db.select().from(messages);
    expect(
      stored.find((message) => message.role === "user")
        ?.usingFreeAgentModeQuota,
    ).toBeFalsy();
  },
  30_000,
);

it.each(["build", "local-agent"] as const)(
  "retries admission when the implicit default changes to %s during preflight",
  async (defaultChatMode) => {
    writeSettings({
      enableDyadPro: true,
      defaultChatMode: defaultChatMode === "build" ? "local-agent" : "build",
      providerSettings: { auto: { apiKey: { value: "pro-key" } } },
    });
    await harness.db
      .update(chats)
      .set({ chatMode: null })
      .where(eq(chats.id, harness.chatId));
    h.selection.mockImplementationOnce(() =>
      writeSettings({ defaultChatMode }),
    );
    const result = await harness.streamChat(
      "Say hello without changing files.",
    );
    expect(h.selection.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(h.account).not.toHaveBeenCalled();
    expect(h.credits).not.toHaveBeenCalled();
    expect(h.model).toHaveBeenCalled();
    const chat = await harness.db.query.chats.findFirst({
      where: eq(chats.id, harness.chatId),
    });
    expect(chat?.chatMode).toBe(defaultChatMode);
  },
  30_000,
);

it("records Basic Agent quota once without charging a separate subscription", async () => {
  const result = await harness.streamChat("Say hello without changing files.");
  expect(result.eventsFor("chat:response:error")).toHaveLength(0);
  expect(h.model).toHaveBeenCalled();
  expect(h.credits).not.toHaveBeenCalled();
  const stored = await harness.db.select().from(messages);
  expect(
    stored.find((message) => message.role === "user")?.usingFreeAgentModeQuota,
  ).toBe(true);
  expect(
    stored.some(
      (message) =>
        message.role === "assistant" && message.inferenceSource === "nimi",
    ),
  ).toBe(true);
}, 30_000);

it("blocks exhausted Basic Agent quota before Runtime inference and preserves Agent mode", async () => {
  vi.stubEnv("DYAD_SIMULATE_FREE_AGENT_QUOTA_EXCEEDED", "true");
  try {
    const result = await harness.streamChat("This turn must not run.");
    expect(JSON.stringify(result.eventsFor("chat:response:error"))).toContain(
      "FREE_AGENT_QUOTA_EXCEEDED",
    );
    expect(h.model).not.toHaveBeenCalled();
    expect(h.credits).not.toHaveBeenCalled();
    const chat = await harness.db
      .select()
      .from(chats)
      .where(eq(chats.id, harness.chatId));
    expect(chat[0].chatMode).toBe("local-agent");
    expect(await harness.db.select().from(messages)).toHaveLength(0);
  } finally {
    vi.unstubAllEnvs();
  }
}, 30_000);
