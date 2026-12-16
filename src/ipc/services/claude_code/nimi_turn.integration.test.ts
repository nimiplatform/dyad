// The existing imported-chat suite runs against the scripted model server.
// These cases exercise the published Nimi adapter and its slot selection.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { NimiLocalAppTextTurnInput } from "@nimiplatform/sdk/app";
import { chats, messages } from "@/db/schema";
import { ipc } from "@/ipc/types";
import { invalidateNimiSession } from "@/main/nimi-session";
import { writeSettings } from "@/main/settings";
import { h } from "@/testing/hybrid.setup";
import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { bindTestChat } from "@/testing/nimi_chat";

const calls = vi.hoisted(() => ({
  run: vi.fn(),
  beforeBridge: vi.fn(),
  beforeAdmission: vi.fn(),
  reportUsage: vi.fn(),
}));
vi.mock("./runtime", async (original) => ({
  ...(await original<typeof import("./runtime")>()),
  claudeStatus: async () => ({
    connected: true,
    compatible: true,
    version: "2.1.261",
    detail: "ready",
  }),
  runClaudeTurn: calls.run,
}));
vi.mock("./accounting", async (original) => ({
  ...(await original<typeof import("./accounting")>()),
  reportClaudeUsage: calls.reportUsage,
}));
vi.mock("./tool_bridge", async (original) => ({
  ...(await original<typeof import("./tool_bridge")>()),
  createDyadToolBridge: calls.beforeBridge,
}));
vi.mock("../external_model_usage", async (original) => ({
  ...(await original<typeof import("../external_model_usage")>()),
  startExternalModelUsage: calls.beforeAdmission,
}));

let harness: HybridChatHarness;
beforeAll(async () => {
  harness = await setupHybridChatHarness({
    electronMock: h,
    provider: { id: "nimi" },
    settings: { isTestMode: true },
    engine: true,
  });
  writeSettings({
    selectedModel: { provider: "claude-code", name: "sonnet" },
    enableDyadPro: false,
    enableClaudeCodeSubscription: true,
    selectedChatMode: "build",
    defaultChatMode: "build",
  });
}, 60_000);
afterAll(async () => {
  invalidateNimiSession();
  await harness?.dispose();
});
beforeEach(() => {
  writeSettings({ enableClaudeCodeSubscription: true });
  for (const call of Object.values(calls)) call.mockClear();
});

async function runSelectedTurn(chatId: number, prompt: string) {
  const turns: NimiLocalAppTextTurnInput[] = [];
  bindTestChat((turn) => turns.push(turn));
  const result = await harness.streamChat(prompt, { chatId });
  expect(result.eventsFor("chat:response:error")).toHaveLength(0);
  expect(turns).toHaveLength(1);
  expect(turns[0].selection).toMatchObject({
    slotId: "main",
    expectedRevision: "4",
  });
  expect(calls.beforeBridge).not.toHaveBeenCalled();
  expect(calls.beforeAdmission).not.toHaveBeenCalled();
  expect(calls.run).not.toHaveBeenCalled();
  expect(calls.reportUsage).not.toHaveBeenCalled();
  return turns[0];
}

it.each([true, false])(
  "continues visible history through Nimi with a saved CLI preference (subscription %s)",
  async (enabled) => {
    writeSettings({ enableClaudeCodeSubscription: enabled });
    const chatId = await ipc.chat.createChat({ appId: harness.appId });
    await harness.db
      .update(chats)
      .set({
        executionBackend: "claude-code",
        modelSelection: {
          provider: "claude-code",
          name: "sonnet",
          effortLevel: "medium",
        },
        claudeSessionId: "old-session",
        claudeSessionState: "ready",
      })
      .where(eq(chats.id, chatId));
    await harness.db.insert(messages).values([
      { chatId, role: "user", content: "Earlier forked request" },
      {
        chatId,
        role: "assistant",
        content: "Earlier visible answer",
        model: "claude-prior",
      },
    ]);
    const turn = await runSelectedTurn(
      chatId,
      "Continue from the restored files",
    );
    expect(turn.messages).toContainEqual(
      expect.objectContaining({
        role: "assistant",
        turnItems: [
          {
            type: "output",
            output: { type: "text", text: "Earlier visible answer" },
          },
        ],
      }),
    );
    const chat = await harness.db.query.chats.findFirst({
      where: eq(chats.id, chatId),
      with: { messages: true },
    });
    expect(chat?.messages).toMatchObject([
      { role: "user", content: "Earlier forked request" },
      {
        role: "assistant",
        content: "Earlier visible answer",
        model: "claude-prior",
      },
      { role: "user", content: "Continue from the restored files" },
      {
        role: "assistant",
        inferenceSource: "nimi",
        model: "text.generate",
        content: expect.stringContaining("Reply from the selected model."),
      },
    ]);
  },
);

it("expands summary references and records native chat attribution despite a saved CLI default", async () => {
  const source = await ipc.chat.createChat({ appId: harness.appId });
  await harness.db.insert(messages).values({
    chatId: source,
    role: "user",
    content: "violet lighthouse source context",
  });
  const target = await ipc.chat.createChat({ appId: harness.appId });
  const turn = await runSelectedTurn(
    target,
    `Summarize from chat-id=${source}`,
  );
  expect(turn.messages.map((message) => message.text).join("\n")).toContain(
    "violet lighthouse source context",
  );
  const chat = await harness.db.query.chats.findFirst({
    where: eq(chats.id, target),
    with: { messages: true },
  });
  expect(chat).toMatchObject({
    executionBackend: "dyad",
    claudeSessionId: null,
    claudeSessionState: null,
  });
  expect(chat?.messages.find((m) => m.role === "assistant")).toMatchObject({
    model: "text.generate",
    inferenceSource: "nimi",
  });
});

it("keeps Build security reviews read-only and includes project rules on the selected model", async () => {
  const chatId = await ipc.chat.createChat({ appId: harness.appId });
  await writeFile(
    path.join(harness.appDir, "SECURITY_RULES.md"),
    "Check violet access control",
  );
  const turn = await runSelectedTurn(chatId, "/security-review");
  const system = turn.messages
    .filter((m) => m.role === "system")
    .map((m) => m.text)
    .join("\n");
  expect(system).toContain("dyad-security-finding");
  expect(system).toContain("Check violet access control");
  const tools = turn.tools?.map((tool) => tool.name);
  expect(tools).toContain("read_file");
  expect(tools).not.toContain("write_file");
  expect(tools).not.toContain("search_replace");
  expect(tools).not.toContain("rename_file");
  expect(tools).not.toContain("delete_file");
});

it("refuses a saved CLI default when the Nimi session is missing and leaves the chat untouched", async () => {
  invalidateNimiSession();
  const chatId = await ipc.chat.createChat({ appId: harness.appId });
  await harness.db.insert(messages).values({
    chatId,
    role: "assistant",
    content: "Preserve me",
  });
  const result = await harness.streamChat("Do not execute", { chatId });
  expect(result.eventsFor("chat:response:error")).toEqual([
    expect.objectContaining({
      payload: expect.objectContaining({
        error: expect.stringContaining("Connect Dyad to Nimi Home"),
      }),
    }),
  ]);
  expect(calls.beforeBridge).not.toHaveBeenCalled();
  expect(calls.run).not.toHaveBeenCalled();
  expect(calls.reportUsage).not.toHaveBeenCalled();
  const chat = await harness.db.query.chats.findFirst({
    where: eq(chats.id, chatId),
    with: { messages: true },
  });
  expect(chat).toMatchObject({
    executionBackend: "dyad",
    claudeSessionId: null,
    claudeSessionState: null,
    messages: [{ role: "assistant", content: "Preserve me" }],
  });
});
