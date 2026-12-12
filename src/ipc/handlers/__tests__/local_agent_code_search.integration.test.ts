// Exercise the real code-search tool, ranking, IPC, persistence and tool card.
// Only the model response and the embeddings are supplied by the harness.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { invalidateNimiSession, onNimiSessionReady } from "@/main/nimi-session";

import { screen, waitFor } from "@testing-library/react";

import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { h } from "@/testing/hybrid.setup";

describe("local-agent code_search (integration)", () => {
  let harness: HybridChatHarness;

  beforeAll(async () => {
    harness = await setupHybridChatHarness({
      electronMock: h,
      engine: true,
      chatMode: "local-agent",
      settings: {
        isTestMode: true,
        enableDyadPro: true,
        providerSettings: { auto: { apiKey: { value: "testdyadkey" } } },
        // Exercise the direct fallback when Explorer delegation is disabled.
        enableExplorerSubagent: false,
        enableCodeExplorer: false,
      },
    });
  }, 60_000);

  afterAll(async () => {
    invalidateNimiSession();
    await harness?.dispose();
  });

  it("ranks project files through the selected Nimi embedding model", async () => {
    const execute = vi.fn(
      async ({ inputs, purpose }: { inputs: string[]; purpose: string }) => ({
        output: {
          type: "text-embed",
          spaceId: "test-project",
          vectors: inputs.map((text) => {
            if (
              purpose === "retrieval-query" ||
              text.startsWith("src/App.tsx\n")
            )
              return [1, 0];
            if (text.startsWith("src/main.tsx\n")) return [1, 1];
            return [0, 1];
          }),
        },
      }),
    );
    onNimiSessionReady({
      aiConfig: { get: async () => ({ effectiveSelections: [] }) },
      ai: { scenario: { execute } },
    } as unknown as Parameters<typeof onNimiSessionReady>[0]);
    harness.mount();

    await waitFor(
      () => {
        expect(screen.getByTestId("messages-list")).toBeTruthy();
        expect(screen.getByTestId("chat-input-container")).toBeTruthy();
      },
      { timeout: 15_000 },
    );

    const { send } = await harness.typeInChat("tc=local-agent/code-search");
    send();

    // The code_search tool call renders its Code Search card in the DOM,
    // including the query in the card header.
    await waitFor(() => expect(screen.getByText("Code Search")).toBeTruthy(), {
      timeout: 20_000,
    });
    await waitFor(
      () => expect(screen.getByText("React component rendering")).toBeTruthy(),
      { timeout: 20_000 },
    );
    // The agent's final message text also renders.
    await waitFor(
      () => expect(screen.getByText(/I found the relevant files/)).toBeTruthy(),
      { timeout: 20_000 },
    );

    // Gate main-side (db) assertions on the real end-of-stream event.
    await harness.waitForStreamEnd(harness.chatId);
    expect(
      harness.bridge.sentEvents.filter(
        (e) => e.channel === "chat:response:error",
      ),
    ).toHaveLength(0);

    const messages = await harness.db.query.messages.findMany({
      where: (messages, { eq }) => eq(messages.chatId, harness.chatId),
      orderBy: (messages, { asc }) => [asc(messages.id)],
    });
    const assistant = messages[messages.length - 1];
    expect(assistant.role).toBe("assistant");
    const content = assistant.content;

    expect(content).toContain(
      "I'll search for files related to React components in the codebase.",
    );
    expect(content).toContain(
      "I found the relevant files! The main React component is in src/App.tsx which handles the app rendering.",
    );

    expect(execute).toHaveBeenCalledWith(
      {
        type: "text-embed",
        inputs: ["React component rendering"],
        purpose: "retrieval-query",
      },
      expect.objectContaining({ selection: { slotId: "embed" } }),
    );
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "text-embed",
        purpose: "retrieval-document",
      }),
      expect.objectContaining({ selection: { slotId: "embed" } }),
    );
    const xmlMatch = content.match(
      /<dyad-code-search query="React component rendering">([\s\S]*?)<\/dyad-code-search>/,
    );
    expect(xmlMatch).not.toBeNull();
    const resultText = xmlMatch![1];
    expect(resultText).not.toContain("No relevant files found.");
    const entries = resultText
      .split("\n")
      .filter((line) => line.startsWith(" - "));
    expect(entries[0]).toBe(" - src/App.tsx");
    expect(entries[1]).toBe(" - src/main.tsx");
    expect(entries.length).toBeLessThanOrEqual(10);
    expect(new Set(entries).size).toBe(entries.length);

    // Every channel the UI invoked had a real handler.
    expect([...harness.bridge.missingChannels]).toEqual([]);
  }, 60_000);
});
