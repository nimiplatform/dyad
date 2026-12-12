import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DyadErrorKind } from "@/errors/dyad_error";
import { ProviderSettingsPage } from "./ProviderSettingsPage";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  routerBack: vi.fn(),
  updateSettings: vi.fn(),
  validateProviderApiKey: vi.fn(),
  openExternalUrl: vi.fn(),
  settings: {
    providerSettings: {},
    enableDyadPro: false,
    defaultChatMode: "build",
  } as any,
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useRouter: () => ({
    history: {
      length: 1,
      back: mocks.routerBack,
    },
  }),
}));

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    settings: mocks.settings,
    envVars: {},
    loading: false,
    error: null,
    updateSettings: mocks.updateSettings,
  }),
}));

vi.mock("@/hooks/useLanguageModelProviders", () => ({
  useLanguageModelProviders: () => ({
    data: [
      {
        id: "google",
        name: "Google",
        type: "local",
        envVarName: "GOOGLE_API_KEY",
        websiteUrl: "https://example.com/api-keys",
      },
      {
        id: "anthropic",
        name: "Anthropic",
        type: "cloud",
        envVarName: "ANTHROPIC_API_KEY",
        websiteUrl: "https://example.com/api-keys",
      },
    ],
    isLoading: false,
    error: null,
  }),
}));

vi.mock("@/ipc/types", () => ({
  ipc: {
    settings: {
      validateProviderApiKey: mocks.validateProviderApiKey,
    },
    system: {
      openExternalUrl: mocks.openExternalUrl,
    },
  },
}));

function validationError(message: string, kind: DyadErrorKind) {
  return Object.assign(new Error(message), { kind });
}

function renderProviderSettingsPage(provider = "google") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  const Wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return render(<ProviderSettingsPage provider={provider} />, {
    wrapper: Wrapper,
  });
}

async function saveApiKey(
  providerName = "Google",
  provider = "google",
  action: "Set" | "Update" = "Set",
) {
  fireEvent.change(screen.getByLabelText(`${action} ${providerName} API Key`), {
    target: { value: "test-google-key" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save Key" }));

  await waitFor(() => {
    expect(mocks.validateProviderApiKey).toHaveBeenCalledWith({
      provider,
      apiKey: "test-google-key",
    });
  });
}

describe("ProviderSettingsPage", () => {
  beforeEach(() => {
    mocks.navigate.mockReset();
    mocks.routerBack.mockReset();
    mocks.updateSettings.mockReset();
    mocks.validateProviderApiKey.mockReset();
    mocks.openExternalUrl.mockReset();
    mocks.settings = {
      providerSettings: {},
      enableDyadPro: false,
      defaultChatMode: "build",
    };
  });

  it("titles auth validation errors as rejected API keys", async () => {
    mocks.validateProviderApiKey.mockRejectedValue(
      validationError("Google rejected this API key.", DyadErrorKind.Auth),
    );

    renderProviderSettingsPage();
    await saveApiKey();

    expect(await screen.findByText("API key rejected")).not.toBeNull();
    expect(screen.queryByText("API key check failed")).toBeNull();
  });

  it("updates the subscription without changing the model or navigating away", async () => {
    mocks.validateProviderApiKey.mockResolvedValue(undefined);
    mocks.updateSettings.mockResolvedValue(undefined);

    renderProviderSettingsPage("auto");
    await saveApiKey("Dyad", "auto");
    await waitFor(() =>
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        providerSettings: { auto: { apiKey: { value: "test-google-key" } } },
        enableDyadPro: true,
        defaultChatMode: "local-agent",
      }),
    );
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.queryByText("AI access is ready")).toBeNull();
  });

  it("keeps an existing chat mode when renewing Dyad Pro", async () => {
    mocks.settings.providerSettings = {
      auto: { apiKey: { value: "old-test-key" } },
    };
    mocks.validateProviderApiKey.mockResolvedValue(undefined);
    mocks.updateSettings.mockResolvedValue(undefined);
    renderProviderSettingsPage("auto");
    await saveApiKey("Dyad", "auto", "Update");
    await waitFor(() => expect(mocks.updateSettings).toHaveBeenCalled());
    expect(mocks.updateSettings.mock.calls[0][0]).not.toHaveProperty(
      "defaultChatMode",
    );
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("keeps a rejected Dyad subscription out of settings", async () => {
    mocks.validateProviderApiKey.mockRejectedValue(
      validationError("Dyad rejected this API key.", DyadErrorKind.Auth),
    );
    renderProviderSettingsPage("auto");
    await saveApiKey("Dyad", "auto");
    expect(await screen.findByText("API key rejected")).toBeTruthy();
    expect(screen.queryByText("Keep invalid API key")).toBeNull();
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("nudges toward Paste & Save after returning from the provider website", async () => {
    renderProviderSettingsPage();

    expect(screen.queryByText(/Copied your API key/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Setup API Key" }));
    expect(mocks.openExternalUrl).toHaveBeenCalledWith(
      "https://example.com/api-keys",
    );
    // The nudge should wait until the user comes back to the window.
    expect(screen.queryByText(/Copied your API key/)).toBeNull();

    fireEvent.focus(window);
    expect(await screen.findByText(/Copied your API key/)).not.toBeNull();

    // Typing a key manually dismisses the nudge.
    fireEvent.change(screen.getByLabelText("Set Google API Key"), {
      target: { value: "typed-key" },
    });
    await waitFor(() => {
      expect(screen.queryByText(/Copied your API key/)).toBeNull();
    });
  });

  it.each([
    [DyadErrorKind.RateLimited, "Google rate limited the API key check."],
    [
      DyadErrorKind.Precondition,
      "Couldn't reach Google to check this API key.",
    ],
    [
      DyadErrorKind.External,
      "Dyad could not verify this Google API key: Internal error.",
    ],
  ])(
    "titles %s validation errors as unverified API keys",
    async (kind, message) => {
      mocks.validateProviderApiKey.mockRejectedValue(
        validationError(message, kind),
      );

      renderProviderSettingsPage();
      await saveApiKey();

      expect(
        await screen.findByText("Could not verify API key"),
      ).not.toBeNull();
      expect(screen.queryByText("API key check failed")).toBeNull();
    },
  );
});
