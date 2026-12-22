import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLanguageModelProviders } from "./useLanguageModelProviders";

const { get, useSnapshot } = vi.hoisted(() => ({
  get: vi.fn(),
  useSnapshot: vi.fn(),
}));
vi.mock("@/nimi/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/nimi/runtime")>()),
  useNimiDesktopSnapshot: useSnapshot,
}));
afterEach(() => vi.clearAllMocks());
function mount(runtime: { status: string; scope?: { viewKey: string; signal: AbortSignal; client: unknown } }, revoked = false) {
  const scope = runtime.scope;
  useSnapshot.mockReturnValue({
    runtime, revoked, view: scope && !revoked ? { viewKey: scope.viewKey, scope } : null,
  });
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
it("rechecks chat only after changes to its own slot and unsubscribes on unmount", async () => {
  get.mockResolvedValue({ effectiveSelections: [] });
  const { result, unmount } = mount({
    status: "connected",
    scope: {
      viewKey: "project-b",
      signal: new AbortController().signal,
      client: { aiConfig: { get } },
    },
  });
  const changed = (slotId: string) =>
    document.dispatchEvent(
      new CustomEvent("nimi:slot-change", { detail: { slotId } }),
    );
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.isAnyProviderSetup()).toBe(false);
  act(() => {
    changed("image");
  });
  expect(get).toHaveBeenCalledOnce();
  get.mockResolvedValue({
    effectiveSelections: [
      { capabilityContract: "text.generate", state: "ready" },
    ],
  });
  act(() => {
    changed("main");
  });
  await waitFor(() => expect(result.current.isAnyProviderSetup()).toBe(true));
  unmount();
  changed("main");
  expect(get).toHaveBeenCalledTimes(2);
});

it("does not read model settings from a disconnected session", () => {
  const { result } = mount({ status: "disconnected" });
  expect(result.current.isAnyProviderSetup()).toBe(false);
  expect(get).not.toHaveBeenCalled();
});

it("does not read the model from an already revoked connection", () => {
  mount({
    status: "connected",
    scope: { viewKey: "old", signal: new AbortController().signal, client: { aiConfig: { get } } },
  }, true);
  expect(get).not.toHaveBeenCalled();
});
