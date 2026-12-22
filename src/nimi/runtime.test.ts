import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
} from "@nimiplatform/app-shell/runtime";
import type { NimiLocalAppClient } from "@nimiplatform/sdk/app";
import {
  getDesktopRuntimeScope,
  useNimiDesktopLifecycle,
} from "./runtime";

const shellState = vi.hoisted(() => ({
  shell: null as { snapshot: NimiAppSessionSnapshot } | null,
}));

vi.mock("@nimiplatform/app-shell/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nimiplatform/app-shell/runtime")>()),
  getNimiShell: () => shellState.shell,
}));

function makeScope(viewKey = "connection-1"): NimiAppScope<NimiLocalAppClient> {
  return {
    client: {} as NimiLocalAppClient,
    features: {
      modelSettings: true,
      localAgents: false,
      agentManagement: false,
    },
    signal: new AbortController().signal,
    viewKey,
  };
}

function makeConnectedSnapshot(
  scope: NimiAppScope<NimiLocalAppClient>,
  overrides: Partial<NimiAppSessionSnapshot> = {},
): NimiAppSessionSnapshot {
  return Object.freeze({
    webView: null,
    pendingRevocation: false,
    identity: {
      status: "signed-in" as const,
      user: { displayName: "Dyad User", accountId: "acct-1" },
      viewKey: "identity-1",
      signal: new AbortController().signal,
    },
    runtime: {
      status: "connected" as const,
      scope,
    },
    busy: "none" as const,
    issue: null,
    revoked: false,
    view: { viewKey: scope.viewKey, scope },
    ...overrides,
  });
}

function makeSignedOutSnapshot(
  options: {
    explicit?: boolean;
    revoked?: boolean;
    issueReasonCode?: string;
    runtimeStatus?: "disconnected" | "unavailable";
  } = {},
): NimiAppSessionSnapshot {
  const runtimeStatus = options.runtimeStatus ?? "disconnected";
  return Object.freeze({
    webView: null,
    pendingRevocation: false,
    identity: { status: "signed-out" as const },
    runtime:
      runtimeStatus === "disconnected"
        ? {
            status: "disconnected" as const,
            ...(options.explicit ? { reason: "signed-out" as const } : {}),
          }
        : { status: "unavailable" as const },
    busy: "none" as const,
    issue: options.issueReasonCode
      ? {
          area: "runtime" as const,
          message: options.issueReasonCode,
          reasonCode: options.issueReasonCode,
        }
      : null,
    revoked: options.revoked ?? false,
    view: null,
  });
}

describe("Desktop App Shell lifecycle", () => {
  beforeEach(() => {
    shellState.shell = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  function publish(snapshot: NimiAppSessionSnapshot) {
    shellState.shell = { snapshot };
    act(() => {
      document.dispatchEvent(new CustomEvent("nimi:state-change", { detail: { snapshot } }));
    });
  }

  it("reads the Desktop view on mount and never treats an empty view as revocation", () => {
    const scope = makeScope();
    const connected = makeConnectedSnapshot(scope);
    shellState.shell = { snapshot: connected };
    const { result } = renderHook(() => useNimiDesktopLifecycle());
    expect(result.current.viewKey).toBe(scope.viewKey);
    expect(result.current.view).toBe(connected.view);
    expect(getDesktopRuntimeScope()).toBe(scope);
    publish({ ...connected, runtime: { status: "connecting" }, view: null });
    expect(result.current.connected).toBe(false);
    expect(result.current.revoked).toBe(false);
    expect(getDesktopRuntimeScope()).toBeNull();
    publish(makeSignedOutSnapshot());
    expect(result.current.revoked).toBe(false);
    expect(result.current.viewKey).toBeNull();
  });

  it("keeps a retained view key while replacing its connection", () => {
    const scope = makeScope();
    const view = { viewKey: "workspace-a", scope };
    const snapshot = makeConnectedSnapshot(scope, { view, webView: view });
    shellState.shell = { snapshot };
    const { result } = renderHook(() => useNimiDesktopLifecycle());
    expect(result.current.viewKey).toBe("workspace-a");
    const paused = { ...view, scope: null };
    publish({ ...snapshot, runtime: { status: "recovering" }, view: paused, webView: paused });
    expect(result.current.viewKey).toBe("workspace-a");
    expect(result.current.scope).toBeNull();
    const fresh = makeScope("connection-2");
    const resumed = { ...view, scope: fresh };
    publish(makeConnectedSnapshot(fresh, { view: resumed, webView: resumed }));
    expect(result.current.scope).toBe(fresh);
    expect(result.current.viewKey).toBe("workspace-a");
  });

  it("requires fresh admission after a revoked first mount without an issue code", () => {
    shellState.shell = { snapshot: makeConnectedSnapshot(makeScope(), { revoked: true, view: null }) };
    const { result } = renderHook(() => useNimiDesktopLifecycle());
    expect(result.current.revocationLatched).toBe(true);
    expect(getDesktopRuntimeScope()).toBeNull();
    publish(makeSignedOutSnapshot({ revoked: true }));
    expect(result.current.revoked).toBe(true);
    publish(makeSignedOutSnapshot({ explicit: true }));
    expect(result.current.revoked).toBe(false);
    expect(result.current.connected).toBe(false);
    const fresh = makeScope("connection-2");
    publish(makeConnectedSnapshot(fresh));
    expect(getDesktopRuntimeScope()).toBe(fresh);
  });
});
