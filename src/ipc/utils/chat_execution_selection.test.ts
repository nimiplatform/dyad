import { expect, it } from "vitest";
import { initialChatExecution } from "./chat_execution_selection";
import { assistantAttribution } from "@/shared/execution_backend";

it("keeps a new chat on the native tool loop and normalizes imported model choices", async () => {
  expect(await initialChatExecution()).toEqual({
    executionBackend: "dyad",
    modelSelection: undefined,
  });
  expect(
    await initialChatExecution({
      provider: "claude-code",
      name: "sonnet",
      effortLevel: "medium",
    }),
  ).toEqual({
    executionBackend: "dyad",
    modelSelection: {
      provider: "nimi",
      name: "text.generate",
      effortLevel: "medium",
    },
  });
});

it("preserves the original model attribution in a continued legacy chat", () => {
  expect(assistantAttribution("claude-code", "sonnet")).toBe(
    "Claude Code (sonnet)",
  );
  expect(assistantAttribution("claude-code", "text.generate")).toBe(
    "Nimi (text.generate)",
  );
});
