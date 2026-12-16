// The CLI runtime and MCP bridge have their own process and tool tests. This
// boundary is the desktop IPC path: an imported chat may still refer to a
// subscription, but a new turn must never start or resume the external CLI.
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { chats, messages } from "@/db/schema";
import { DyadError, DyadErrorKind } from "@/errors/dyad_error";
import { ipc } from "@/ipc/types";
import { getModelClient } from "@/ipc/utils/get_model_client";
import { writeSettings } from "@/main/settings";
import {
  assistantAttribution,
  nimiTextSelection,
} from "@/shared/execution_backend";
import { h } from "@/testing/hybrid.setup";
import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { runClaudeTurn } from "./runtime";
import { reportClaudeUsage } from "./accounting";

vi.mock("./runtime", async (original) => ({
  ...(await original<typeof import("./runtime")>()),
  claudeStatus: async () => ({
    connected: true,
    compatible: true,
    version: "2.1.261",
    detail: "ready",
  }),
  runClaudeTurn: vi.fn(async () => {
    throw new Error("Unexpected CLI turn");
  }),
}));
vi.mock("./accounting", async (original) => ({
  ...(await original<typeof import("./accounting")>()),
  reportClaudeUsage: vi.fn(),
}));

const oldSelection = {
  provider: "claude-code",
  name: "sonnet",
  effortLevel: "medium",
};
let harness: HybridChatHarness;

beforeAll(async () => {
  harness = await setupHybridChatHarness({
    electronMock: h,
    settings: { isTestMode: true },
    engine: true,
  });
}, 60_000);

afterAll(async () => harness?.dispose());

beforeEach(() => {
  vi.mocked(getModelClient).mockClear();
  writeSettings({
    selectedModel: oldSelection,
    enableDyadPro: false,
    enableClaudeCodeSubscription: true,
    selectedChatMode: "build",
    defaultChatMode: "build",
  });
});

afterEach(() => {
  expect(runClaudeTurn).not.toHaveBeenCalled();
  expect(reportClaudeUsage).not.toHaveBeenCalled();
});

async function importedChat(state: "ready" | "running" | "interrupted" | null) {
  const chatId = await ipc.chat.createChat({ appId: harness.appId });
  await harness.db
    .update(chats)
    .set({
      executionBackend: "claude-code",
      modelSelection: oldSelection,
      claudeSessionId: "private-cli-session",
      claudeSessionState: state,
    })
    .where(eq(chats.id, chatId));
  await harness.db.insert(messages).values([
    { chatId, role: "user", content: "Previous design request" },
    {
      chatId,
      role: "assistant",
      model: oldSelection.name,
      content: "Saved design",
    },
  ]);
  return chatId;
}

const readChat = (id: number) =>
  harness.db.query.chats.findFirst({ where: eq(chats.id, id) });
const readHistory = (id: number) =>
  harness.db.query.messages.findMany({
    where: eq(messages.chatId, id),
    orderBy: (row, { asc }) => asc(row.id),
  });

describe.each([false, true])("stored CLI preference enabled: %s", (enabled) => {
  beforeEach(() => writeSettings({ enableClaudeCodeSubscription: enabled }));

  it("opens a new chat without inheriting a private session", async () => {
    const id = await ipc.chat.createChat({ appId: harness.appId });
    expect(await readChat(id)).toMatchObject({
      executionBackend: "dyad",
      claudeSessionId: null,
      claudeSessionState: null,
    });
    const turn = await harness.streamChat("tc=no-code-response", {
      chatId: id,
    });
    expect(turn.eventsFor("chat:response:error")).toHaveLength(0);
    expect(turn.messages.at(-1)).toMatchObject({
      role: "assistant",
      model: nimiTextSelection.name,
    });
    expect(getModelClient).toHaveBeenCalled();
  });

  it("normalizes a copied model choice while preserving the selected effort", async () => {
    const id = await ipc.chat.createChat({
      appId: harness.appId,
      modelSelection: oldSelection,
    });
    expect(await readChat(id)).toMatchObject({
      executionBackend: "dyad",
      modelSelection: { ...nimiTextSelection, effortLevel: "medium" },
    });
  });

  it.each(["ready", "running", "interrupted", null] as const)(
    "continues a %s import through the workspace model without sending the CLI session ID",
    async (state) => {
      const chatId = await importedChat(state);
      const before = await readHistory(chatId);
      const prompt = `[dump] Continue the saved design for chat ${chatId}`;
      const result = await harness.streamChat(prompt, { chatId });
      expect(result.eventsFor("chat:response:error")).toHaveLength(0);
      expect(getModelClient).toHaveBeenCalled();
      expect(result.messages.slice(0, before.length)).toEqual(before);
      const last = result.messages.at(-1);
      expect(last).toMatchObject({
        role: "assistant",
        model: nimiTextSelection.name,
      });
      const chat = await readChat(chatId);
      expect(chat?.executionBackend).toBe("claude-code");
      expect(
        assistantAttribution(chat?.executionBackend, before[1].model),
      ).toBe("Claude Code (sonnet)");
      expect(assistantAttribution(chat?.executionBackend, last?.model)).toBe(
        "Nimi",
      );
      const dump = result.getServerDump({ type: "all-messages" });
      expect(dump.text).toContain(prompt);
      expect(dump.text).toContain("Previous design request");
      expect(dump.text).toContain("Saved design");
      expect(dump.text).not.toContain("private-cli-session");
    },
  );

  it.each([false, true])(
    "leaves imported history untouched on model access failure (redo: %s)",
    async (redo) => {
      const chatId = await importedChat("ready");
      const before = await readHistory(chatId);
      vi.mocked(getModelClient).mockRejectedValueOnce(
        new DyadError("Reconnect Dyad to Nimi Home", DyadErrorKind.Auth),
      );
      const result = await harness.streamChat("Try again", { chatId, redo });
      expect(result.eventsFor("chat:response:error")).toHaveLength(1);
      expect(result.messages).toEqual(before);
      expect(await readHistory(chatId)).toEqual(before);
      expect(getModelClient).toHaveBeenCalledOnce();
    },
  );

  it("rejects a CLI override without changing the stored model or the conversation", async () => {
    const chatId = await importedChat("interrupted");
    const before = await readHistory(chatId);
    await ipc.chat.updateChat({
      chatId,
      modelSelection: { ...nimiTextSelection, effortLevel: "medium" },
    });
    await expect(
      ipc.chat.updateChat({ chatId, modelSelection: oldSelection }),
    ).rejects.toThrow(/Nimi/);
    expect((await readChat(chatId))?.modelSelection).toMatchObject(
      nimiTextSelection,
    );
    expect(await readHistory(chatId)).toEqual(before);
  });
});

it("expands the visible transcript of a referenced chat without reusing its CLI metadata", async () => {
  const source = await importedChat("ready");
  const target = await ipc.chat.createChat({ appId: harness.appId });
  await harness.db.insert(messages).values({
    chatId: source,
    role: "user",
    content: "[dump] Summarize my design",
  });
  const turn = await harness.streamChat(`Summarize from chat-id=${source}`, {
    chatId: target,
  });
  expect(turn.eventsFor("chat:response:error")).toHaveLength(0);
  const request = turn.getServerDump({ type: "all-messages" });
  expect(request.text).toContain("Saved design");
  expect(request.text).not.toContain("private-cli-session");
  expect(await readChat(target)).toMatchObject({
    executionBackend: "dyad",
    claudeSessionId: null,
  });
});

it("resolves a new model client on each turn even after the CLI preference changes", async () => {
  const chatId = await importedChat("ready");
  const first = await harness.streamChat("tc=no-code-response", { chatId });
  expect(first.eventsFor("chat:response:error")).toHaveLength(0);
  vi.mocked(getModelClient).mockClear();
  writeSettings({ enableClaudeCodeSubscription: false });
  const second = await harness.streamChat("tc=no-code-response", { chatId });
  expect(second.eventsFor("chat:response:error")).toHaveLength(0);
  expect(getModelClient).toHaveBeenCalled();
  expect(second.messages.slice(0, first.messages.length)).toEqual(
    first.messages,
  );
  expect(second.messages.at(-1)).toMatchObject({
    role: "assistant",
    model: nimiTextSelection.name,
  });
});
