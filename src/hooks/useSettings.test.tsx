import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { getHomeDefaultChatMode } from "@/lib/homeChatMode";
import { useSettings } from "./useSettings";

const mocks = vi.hoisted(() => ({
  getEnvVars: vi.fn(),
  subscription: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@/ipc/types", () => ({
  ipc: {
    settings: {
      getUserSettings: async () => ({
        telemetryConsent: "opted_in",
        enableDyadPro: false,
        selectedModel: { provider: "nimi", name: "text.generate" },
      }),
      getCodexSubscriptionStatus: mocks.subscription,
    },
    misc: { getEnvVars: mocks.getEnvVars },
    system: {
      getSystemPlatform: async () => "win32",
      getInitialLoadTelemetryContext: async () => ({ isFirstSession: true }),
    },
  },
}));
vi.mock("./useAppVersion", () => ({ useAppVersion: () => "1.0" }));
vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));

it("opens the first prompt without probing third-party accounts or reading model credentials", async () => {
  const client = new QueryClient();
  const { result, unmount } = renderHook(() => useSettings(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  try {
    await waitFor(() => expect(result.current.settings).not.toBeNull());
    expect(getHomeDefaultChatMode(result.current.settings!)).toBe(
      "local-agent",
    );
    await waitFor(() =>
      expect(mocks.capture).toHaveBeenCalledWith(
        "app:initial-load",
        expect.anything(),
      ),
    );
    expect(mocks.subscription).not.toHaveBeenCalled();
    expect(mocks.getEnvVars).not.toHaveBeenCalled();
  } finally {
    unmount();
    client.clear();
  }
});
