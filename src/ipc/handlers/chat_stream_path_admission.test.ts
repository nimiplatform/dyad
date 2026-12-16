// @vitest-environment node
import { renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { apps, messages } from "@/db/schema";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import { getCurrentCommitHash } from "@/ipc/utils/git_utils";
import { invalidateNimiSession } from "@/main/nimi-session";
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "@/testing/chat_flow_harness";
import { createFakeIpcEvent } from "@/testing/electron_mock";
import { bindTestChat } from "@/testing/nimi_chat";

const electronMock = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map() };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(electronMock);
});

let harness: ChatFlowHarness;
beforeAll(async () => {
  harness = await setupChatFlowHarness({
    electronMock,
    provider: { id: "nimi" },
    chatMode: "ask",
  });
}, 60_000);
afterAll(async () => {
  invalidateNimiSession();
  await harness?.dispose();
});

it("reads the current Git revision and project rules after relocation during model selection", async () => {
  const relocated = harness.appDir + "-relocated";
  const rule = "Use the relocated project's Juniper theme.";
  const systemMessages: string[] = [];
  const setAppPath = (path: string) =>
    harness.db
      .update(apps)
      .set({ path })
      .where(eq(apps.id, harness.appId))
      .run();
  let moved = false;
  bindTestChat(
    ({ messages }) => {
      for (const message of messages) {
        if (message.role === "system") systemMessages.push(message.text);
      }
    },
    vi.fn().mockImplementationOnce(() => {
      renameSync(harness.appDir, relocated);
      moved = true;
      setAppPath(relocated);
      writeFileSync(path.join(relocated, "AI_RULES.md"), rule);
    }),
  );

  try {
    const result = await harness.streamChat(
      "Read the project without editing.",
    );
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(systemMessages.join("\n")).toContain(rule);
    expect(result.messages.find((m) => m.role === "assistant")).toMatchObject({
      sourceCommitHash: await getCurrentCommitHash({ path: relocated }),
      inferenceSource: "nimi",
      content: expect.stringContaining("Reply from the selected model."),
    });
  } finally {
    if (moved) {
      renameSync(relocated, harness.appDir);
      setAppPath(harness.appDir);
    }
  }
}, 30_000);

it("stops a turn waiting for a path writer without dispatching or emitting an error", async () => {
  await harness.db.delete(messages);
  const onTurn = vi.fn();
  bindTestChat(onTurn);
  const { appId, chatId } = harness;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writer = appOperationCoordinator.run(
    { appId, operation: "move-app", resources: ["app-path"] },
    () => gate,
  );
  const prompt = "Read the project rules.";
  const stream = harness.streamChat(prompt);
  try {
    // Only the queued Git snapshot claims repository-ref. The writer keeps
    // the path until Stop has finished draining the stream.
    const snapshotPending = () =>
      appOperationCoordinator.isBusy(appId, ["repository-ref"]);
    await vi.waitFor(() => expect(snapshotPending()).toBe(true));
    const cancel = harness.electronMock.ipcHandlers.get("chat:cancel")!;
    const stopping = cancel(createFakeIpcEvent([]), chatId);
    await vi.waitFor(() => expect(snapshotPending()).toBe(false));
    expect(await stopping).toMatchObject({ ok: true, value: true });
    const result = await stream;
    expect(result.eventsFor("chat:response:error")).toHaveLength(0);
    expect(result.eventsFor("chat:response:end")).toHaveLength(1);
    expect(result.event("chat:response:end")?.payload).toMatchObject({
      chatId,
      wasCancelled: true,
    });
    expect(result.messages).toMatchObject([{ role: "user", content: prompt }]);
    expect(onTurn).not.toHaveBeenCalled();
  } finally {
    release();
    await Promise.all([writer, stream]);
  }
});
