import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AIGeneratorTab } from "./AIGeneratorTab";

const state = vi.hoisted(() => ({
  ready: false,
  hasAccess: true,
  openCenter: vi.fn(),
  fromUrl: vi.fn(),
  fromImages: vi.fn(),
}));

vi.mock("@/hooks/useLanguageModelProviders", () => ({
  useLanguageModelProviders: () => ({
    isLoading: false,
    isAnyProviderSetup: () => state.ready,
  }),
}));
vi.mock("@nimiplatform/app-shell/runtime", () => ({
  getNimiShell: () => ({ openCenter: state.openCenter }),
}));
vi.mock("@/hooks/useUserBudgetInfo", () => ({
  useUserBudgetInfo: () => ({ userBudget: state.hasAccess ? {} : undefined }),
}));
vi.mock("@/hooks/useCustomThemes", () => ({
  useGenerateThemePrompt: () => ({ mutateAsync: state.fromImages }),
  useGenerateThemeFromUrl: () => ({ mutateAsync: state.fromUrl }),
}));
vi.mock("@/ipc/types", () => ({ ipc: { template: {} } }));
vi.mock("@/lib/toast", () => ({ showError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("./ProBanner", () => ({ AiAccessBanner: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.ready = false;
  state.hasAccess = true;
});

function editor(onDraft = vi.fn()) {
  return (
    <AIGeneratorTab
      aiName="Custom"
      setAiName={vi.fn()}
      aiDescription=""
      setAiDescription={vi.fn()}
      aiGeneratedPrompt=""
      setAiGeneratedPrompt={onDraft}
      onSave={vi.fn()}
      isSaving={false}
      isDialogOpen
    />
  );
}

it("preserves the reference while choosing the chat model and never submits on selection", async () => {
  const onDraft = vi.fn();
  const view = render(editor(onDraft));
  fireEvent.click(screen.getByRole("button", { name: /Website URL/ }));
  const url = "https://example.com/theme";
  fireEvent.change(screen.getByPlaceholderText("https://example.com"), {
    target: { value: url },
  });
  fireEvent.click(screen.getByRole("button", { name: "Choose a chat model" }));
  expect(state.openCenter).toHaveBeenCalledWith({
    section: "models",
    slotId: "main",
  });

  state.ready = true;
  view.rerender(editor(onDraft));
  expect(screen.getByDisplayValue(url)).toBeTruthy();
  expect(state.fromUrl).not.toHaveBeenCalled();

  state.fromUrl.mockResolvedValueOnce({ prompt: "Use warm highlights" });
  fireEvent.click(
    screen.getByRole("button", { name: "Generate Theme Prompt" }),
  );
  expect(state.fromUrl).toHaveBeenCalledExactlyOnceWith({
    url,
    keywords: "",
    generationMode: "inspired",
  });
  await waitFor(() =>
    expect(onDraft).toHaveBeenCalledWith("Use warm highlights"),
  );
});

it("keeps Dyad Pro checks independent of model availability", () => {
  state.ready = true;
  state.hasAccess = false;
  render(editor());
  expect(screen.getByText("Pro-only feature")).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Generate Theme Prompt" }),
  ).toBeNull();
});
