import { expect, it, vi } from "vitest";
import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";
import { apps, chats, messages } from "@/db/schema";
import { setupHandlerTestHarness } from "@/testing/handler_test_harness";
import { serveDyadCompanion } from "./nimi-companion";
import { replyChunk } from "../nimi/companion-contract";

vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock({ ipcHandlers: new Map() });
});

it("reads a selected chat's visible reply across UTF-8 pages and keeps later messages separate", async () => {
  const harness = setupHandlerTestHarness();
  const controller = new AbortController();
  try {
    const db = harness.db;
    const [project, other] = db
      .insert(apps)
      .values([
        { name: "Reading log", path: "reading" },
        { name: "Tea", path: "tea" },
      ])
      .returning()
      .all();
    const [chat] = db
      .insert(chats)
      .values({ appId: project.id, title: "Plan" })
      .returning()
      .all();
    const text = "a".repeat(65535) + "茶🍵";
    const [reply] = db
      .insert(messages)
      .values({
        chatId: chat.id,
        role: "assistant",
        content: text,
        aiMessagesJson: {
          sdkVersion: "ai@v6",
          messages: [{ role: "system", content: "private model transcript" }],
        },
      })
      .returning()
      .all();
    db.insert(messages)
      .values({ chatId: chat.id, role: "user", content: "another question" })
      .run();
    const requests = [
      { projectId: project.id, chatId: chat.id },
      {
        projectId: project.id,
        chatId: chat.id,
        messageId: reply.id,
        offset: 65536,
      },
      { projectId: other.id, chatId: chat.id },
    ];
    const responses: ReturnType<typeof replyChunk.parse>[] = [];
    const integration = {
      registerProvider: async () => ({ targetRef: "test-workspace" }),
      pollProvider: async () => ({
        calls: [
          {
            callId: String(responses.length),
            operation: "dyad.chats.read_reply",
            inputJson: JSON.stringify(requests[responses.length]),
          },
        ],
      }),
      completeProvider: async (result: {
        resultJson: string;
        errorCode: string;
      }) => {
        expect(result.errorCode).toBe("");
        responses.push(replyChunk.parse(JSON.parse(result.resultJson)));
        if (responses.length === 1)
          db.insert(messages)
            .values({
              chatId: chat.id,
              role: "assistant",
              content: "a newer reply",
            })
            .run();
        if (responses.length === requests.length) controller.abort();
      },
    };
    await serveDyadCompanion(
      { integration } as unknown as NimiElectronAppBusinessServices,
      controller.signal,
    );
    expect(responses.map((r) => r.nextOffset)).toEqual([65536, null, null]);
    expect(responses.map((r) => r.messageId)).toEqual([
      reply.id,
      reply.id,
      null,
    ]);
    expect(
      Buffer.concat(
        responses.slice(0, 2).map((r) => Buffer.from(r.bytesBase64, "base64")),
      ).toString("utf8"),
    ).toBe(text);
    expect(responses[2].bytesBase64).toBe("");
  } finally {
    controller.abort();
    harness.dispose();
  }
});
