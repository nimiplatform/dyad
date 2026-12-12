// @vitest-environment node
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { chats, messages } from "@/db/schema";
import { eq } from "drizzle-orm";
import { parkChatQueue } from "@/chat_stream/persistence";
import { cancelActiveStreamsForChat } from "./chat_stream_handlers";
import { DyadError, DyadErrorKind } from "@/errors/dyad_error";
import { getModelClient } from "@/ipc/utils/get_model_client";
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "@/testing/chat_flow_harness";

const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map() };
});

vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
describe("redo turn admission", () => {
  let harness: ChatFlowHarness;
  let originalMessages: Array<typeof messages.$inferSelect>;

  beforeAll(async () => {
    harness = await setupChatFlowHarness({ electronMock: h });
  }, 60_000);

  beforeEach(async () => {
    vi.mocked(getModelClient).mockClear();
    await harness.db
      .update(chats)
      .set({ modelSelection: null })
      .where(eq(chats.id, harness.chatId));
    await harness.db.delete(messages);
    originalMessages = await harness.db
      .insert(messages)
      .values([
        { chatId: harness.chatId, role: "user", content: "Earlier prompt" },
        { chatId: harness.chatId, role: "assistant", content: "Earlier reply" },
        { chatId: harness.chatId, role: "user", content: "Retry this prompt" },
        {
          chatId: harness.chatId,
          role: "assistant",
          content: "Original reply",
        },
      ])
      .returning();
  });

  afterAll(async () => {
    await harness?.dispose();
  });

  it.each([
    ["Choose an available text generation model", DyadErrorKind.Precondition],
    ["Reconnect Dyad to Nimi Home", DyadErrorKind.Auth],
  ])(
    "preserves the entire exchange when preflight rejects: %s",
    async (message, kind) => {
      vi.mocked(getModelClient).mockRejectedValueOnce(
        new DyadError(message, kind),
      );

      const result = await harness.streamChat("tc=no-code-response", {
        redo: true,
      });

      expect(getModelClient).toHaveBeenCalled();
      expect(result.eventsFor("chat:response:error")).toEqual([
        expect.objectContaining({
          payload: expect.objectContaining({
            error: expect.stringContaining(message),
          }),
        }),
      ]);
      expect(result.messages).toEqual(originalMessages);
    },
  );

  it("parks the queue and stops during preflight without replacing the redo exchange", async () => {
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const resolveModel = vi.mocked(getModelClient).getMockImplementation()!;
    vi.mocked(getModelClient).mockImplementationOnce(async (...args) => {
      entered();
      await gate;
      return resolveModel(...args);
    });
    const stream = harness.streamChat("tc=no-code-response", { redo: true });
    await started;
    try {
      await parkChatQueue(harness.db, harness.chatId);
      await cancelActiveStreamsForChat(harness.chatId, undefined);
      const result = await stream;
      expect(result.messages).toEqual(originalMessages);
    } finally {
      release();
      await stream;
    }
  }, 30_000);

  it("continues the visible conversation from an older Claude Code workspace through the current model", async () => {
    await harness.db
      .update(chats)
      .set({
        executionBackend: "claude-code",
        modelSelection: {
          provider: "claude-code",
          name: "sonnet",
          effortLevel: "default",
        },
      })
      .where(eq(chats.id, harness.chatId));
    try {
      const result = await harness.streamChat("tc=no-code-response");
      expect(result.eventsFor("chat:response:error")).toHaveLength(0);
      expect(result.messages.slice(0, originalMessages.length)).toEqual(
        originalMessages,
      );
      expect(result.messages.at(-1)).toMatchObject({
        role: "assistant",
        model: "text.generate",
      });
      expect(getModelClient).toHaveBeenCalled();
    } finally {
      await harness.db
        .update(chats)
        .set({ executionBackend: "dyad", modelSelection: null })
        .where(eq(chats.id, harness.chatId));
    }
  });

  it.each(["A new message", "[dyad-qa=add-dep]"])(
    "keeps a new turn out of history when model selection fails for %s",
    async (prompt) => {
      vi.mocked(getModelClient).mockRejectedValueOnce(
        new DyadError("Select a chat model", DyadErrorKind.Precondition),
      );

      const result = await harness.streamChat(prompt);
      expect(result.eventsFor("chat:response:error")).toHaveLength(1);
      expect(getModelClient).toHaveBeenCalledTimes(1);
      expect(result.messages).toEqual(originalMessages);
    },
  );

  it("replaces only the latest exchange when preflight succeeds", async () => {
    const result = await harness.streamChat("tc=no-code-response", {
      redo: true,
    });

    expect(getModelClient).toHaveBeenCalledTimes(1);
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(result.messages).toHaveLength(4);
    expect(result.messages.slice(0, 2)).toEqual(originalMessages.slice(0, 2));
    expect(result.messages[2]).toMatchObject({
      role: "user",
      content: "tc=no-code-response",
    });
    expect(result.messages[3].role).toBe("assistant");
    expect(result.messages.map((message) => message.id)).not.toContain(
      originalMessages[2].id,
    );
    expect(result.messages.map((message) => message.id)).not.toContain(
      originalMessages[3].id,
    );
  }, 30_000);
});
