// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { chats, messages } from "@/db/schema";
import { bindTestChat } from "@/testing/nimi_chat";
import { invalidateNimiSession } from "@/main/nimi-session";
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "@/testing/chat_flow_harness";
const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map(), credits: vi.fn(), model: vi.fn() };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
vi.mock("@/ipc/services/codex_subscription_credit_check", () => ({
  checkSubscriptionCredits: h.credits,
}));
let harness: ChatFlowHarness;
beforeAll(async () => {
  harness = await setupChatFlowHarness({
    electronMock: h,
    provider: { id: "nimi" },
    settings: {
      enableDyadPro: true,
      providerSettings: { auto: { apiKey: { value: "admitted-key" } } },
    },
  });
}, 60_000);
beforeEach(async () => {
  h.credits
    .mockReset()
    .mockRejectedValue(new Error("Unexpected provider credit check"));
  h.model.mockClear();
  bindTestChat(h.model);
  await harness.db.delete(messages);
});
afterAll(async () => {
  invalidateNimiSession();
  await harness?.dispose();
});

it.each(["ask", "build", "local-agent", "plan"] as const)(
  "%s uses the selected Runtime model without charging a separate API account",
  async (chatMode) => {
    await harness.db
      .update(chats)
      .set({ chatMode })
      .where(eq(chats.id, harness.chatId));
    const result = await harness.streamChat(
      "Say hello without changing files.",
    );
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(
      result.messages.some(
        (message) => message.role === "assistant" && Boolean(message.content),
      ),
    ).toBe(true);
    expect(h.credits).not.toHaveBeenCalled();
    expect(h.model).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: expect.objectContaining({
          slotId: "main",
          expectedRevision: "4",
        }),
      }),
    );
    const stored = await harness.db.select().from(messages);
    expect(
      stored
        .filter((message) => message.role === "assistant")
        .every((message) => message.inferenceSource === "nimi"),
    ).toBe(true);
    expect(
      stored.find((message) => message.role === "user")?.inferenceSource,
    ).toBeNull();
  },
  30_000,
);

it("rejects environment file attachments before the model receives a turn", async () => {
  const result = await harness.streamChat("Check this file", {
    attachments: [
      {
        name: ".env.test",
        type: "text/plain",
        data: "data:text/plain;base64,c2FtcGxl",
        attachmentType: "chat-context",
      },
    ],
  });
  expect(result.eventsFor("chat:response:error")).toHaveLength(1);
  expect(h.model).not.toHaveBeenCalled();
  expect(await harness.db.select().from(messages)).toHaveLength(0);
});
