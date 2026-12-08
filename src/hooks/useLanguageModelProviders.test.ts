import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLanguageModelProviders } from "./useLanguageModelProviders";

const { get, useSnapshot } = vi.hoisted(() => ({
  get: vi.fn(),
  useSnapshot: vi.fn(),
}));
vi.mock("@/nimi/runtime", () => ({
  useNimiDesktopSnapshot: useSnapshot,
  subscribeNimiSlotChange: () => () => {},
}));
afterEach(() => vi.clearAllMocks());
function mount(runtime: object) {
  useSnapshot.mockReturnValue({ runtime });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(useLanguageModelProviders, {
    wrapper: ({ children }) =>
      React.createElement(QueryClientProvider, { client }, children),
  });
}
it.each(["ready", "unavailable"])(
  "reports the configured text slot as %s",
  async (state) => {
    get.mockResolvedValue({
      effectiveSelections: [
        { capabilityContract: "image.generate", state: "ready" },
        { capabilityContract: "text.generate", state },
      ],
    });
    const { result } = mount({
      status: "connected",
      scope: {
        viewKey: "project-a",
        signal: new AbortController().signal,
        client: { aiConfig: { get } },
      },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(get).toHaveBeenCalledWith({ slotId: "main" });
    expect(result.current.isAnyProviderSetup()).toBe(state === "ready");
    expect(result.current.isProviderSetup("nimi")).toBe(state === "ready");
    expect(result.current.isProviderSetup("custom")).toBe(false);
  },
);
it("does not read model settings from a disconnected session", () => {
  const { result } = mount({ status: "disconnected" });
  expect(result.current.isAnyProviderSetup()).toBe(false);
  expect(get).not.toHaveBeenCalled();
});
