import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from "@nimiplatform/app-shell/runtime";
import type { NimiLocalAppClient } from "@nimiplatform/sdk/app";
import {
  NIMI_REVOCATION_REASON_CODES,
  createInitialDesktopLifecycleState,
  getDesktopLifecycleState,
  getDesktopRuntimeScope,
  isSnapshotRevoked,
  reduceDesktopLifecycleState,
  resetNimiDesktopLifecycleForTests,
  resolveDesktopViewKey,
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
    pendingRevocation: false,
    webView: null,
    ...overrides,
  });
}

function makeSignedOutSnapshot(
  options: {
    explicit?: boolean;
    pendingRevocation?: boolean;
    issueReasonCode?: string;
    runtimeStatus?: "disconnected" | "unavailable";
  } = {},
): NimiAppSessionSnapshot {
  const runtimeStatus = options.runtimeStatus ?? "disconnected";
  return Object.freeze({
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
    pendingRevocation: options.pendingRevocation ?? false,
    webView: null,
  });
}

describe("Desktop app-shell@0.27.0 lifecycle", () => {
  beforeEach(() => {
    shellState.shell = null;
    resetNimiDesktopLifecycleForTests();
  });

  afterEach(() => {
    resetNimiDesktopLifecycleForTests();
    vi.clearAllMocks();
  });

  it("uses unified viewKey precedence without comparing connection-* against identity-* or webView", () => {
    const scope = makeScope("connection-42");
    const connected = makeConnectedSnapshot(scope);

    // Never reads identity.viewKey ("identity-1") when disconnected.
    const signedInDisconnected: NimiAppSessionSnapshot = {
      ...connected,
      runtime: { status: "disconnected" },
      webView: null,
    };
    expect(resolveDesktopViewKey(signedInDisconnected)).toBeNull();

    // Desktop connected: falls back to scope.viewKey when webView is null.
    expect(resolveDesktopViewKey(connected)).toBe("connection-42");

    // Precedence: ev.detail.viewKey > snapshot.webView.viewKey > scope.viewKey > null.
    const withWebView: NimiAppSessionSnapshot = {
      ...connected,
      webView: { viewKey: "web-1-1", scope },
    };
    expect(resolveDesktopViewKey(withWebView)).toBe("web-1-1");
    expect(resolveDesktopViewKey(withWebView, "detail-view-key", scope)).toBe(
      "detail-view-key",
    );
    expect(resolveDesktopViewKey(connected, null, null)).toBeNull();
  });

  it("enforces revocation-first for pendingRevocation and all 6 canonical 0.27.0 REVOCATION_REASON_CODES", () => {
    const canonicalCodes = [
      "RUNTIME_CLIENT_SOURCE_PAUSED",
      "RUNTIME_CLIENT_NOT_ADMITTED",
      "SOURCE_NOT_ALLOWED",
      "RUNTIME_CLIENT_CONTEXT_INVALID",
      "PRIMARY_RUNTIME_BINDING_CHANGED",
      "RUNTIME_CLIENT_SOURCE_CHANGED",
    ] as const;

    expect(NIMI_REVOCATION_REASON_CODES.size).toBe(6);
    for (const code of canonicalCodes) {
      expect(NIMI_REVOCATION_REASON_CODES.has(code)).toBe(true);
      const scope = makeScope("connection-1");
      const snapshot = makeConnectedSnapshot(scope, {
        issue: {
          area: "runtime",
          message: `Blocked by ${code}`,
          reasonCode: code,
        },
      });
      expect(isSnapshotRevoked(snapshot)).toBe(true);
      const state = reduceDesktopLifecycleState(
        createInitialDesktopLifecycleState(),
        { type: "state-change", snapshot },
      );
      expect(state.revoked).toBe(true);
      expect(state.revocationLatched).toBe(true);
      expect(state.connected).toBe(false);
      expect(state.scope).toBeNull();
      expect(state.viewKey).toBeNull();
      expect(state.webView).toBeNull();
    }

    const pendingSnapshot = makeConnectedSnapshot(makeScope("connection-2"), {
      pendingRevocation: true,
    });
    expect(isSnapshotRevoked(pendingSnapshot)).toBe(true);
    const pendingState = reduceDesktopLifecycleState(
      createInitialDesktopLifecycleState(),
      { type: "state-change", snapshot: pendingSnapshot },
    );
    expect(pendingState.revoked).toBe(true);
    expect(pendingState.revocationLatched).toBe(true);
    expect(pendingState.connected).toBe(false);
    expect(pendingState.scope).toBeNull();
  });

  it("preserves revocationLatched on non-explicit signed-out and clears ONLY on explicit runtime.reason === 'signed-out'", () => {
    const scope = makeScope("connection-1");
    let state = reduceDesktopLifecycleState(
      createInitialDesktopLifecycleState(),
      {
        type: "state-change",
        snapshot: makeConnectedSnapshot(scope),
      },
    );
    expect(state.connected).toBe(true);
    expect(state.revocationLatched).toBe(false);

    // 1. Revocation latches on nimi:revoked.
    const unexpectedSignedOut = makeSignedOutSnapshot({ explicit: false });
    state = reduceDesktopLifecycleState(state, {
      type: "revoked",
      snapshot: unexpectedSignedOut,
      reasonCode: "RUNTIME_CLIENT_SOURCE_PAUSED",
    });
    expect(state.revocationLatched).toBe(true);
    expect(state.revoked).toBe(true);
    expect(state.connected).toBe(false);

    // 2. Same-tick non-explicit identity: signed-out (runtime.reason !== "signed-out")
    //    MUST preserve active revocationLatched.
    state = reduceDesktopLifecycleState(state, {
      type: "scope-change",
      snapshot: unexpectedSignedOut,
      detail: {
        scope: null,
        viewKey: null,
        retained: false,
        reason: "signed-out",
      },
    });
    expect(state.revocationLatched).toBe(true);
    expect(state.revoked).toBe(true);

    state = reduceDesktopLifecycleState(state, {
      type: "state-change",
      snapshot: unexpectedSignedOut,
    });
    expect(state.revocationLatched).toBe(true);
    expect(state.revoked).toBe(true);

    // 3. Explicit signed-out WITH pendingRevocation=true MUST NOT clear the latch.
    const explicitPending = makeSignedOutSnapshot({
      explicit: true,
      pendingRevocation: true,
    });
    state = reduceDesktopLifecycleState(state, {
      type: "state-change",
      snapshot: explicitPending,
    });
    expect(state.revocationLatched).toBe(true);

    // 4. Explicit signed-out WITH a revocation issue.reasonCode MUST NOT clear the latch.
    const explicitWithIssue = makeSignedOutSnapshot({
      explicit: true,
      issueReasonCode: "RUNTIME_CLIENT_NOT_ADMITTED",
    });
    state = reduceDesktopLifecycleState(state, {
      type: "state-change",
      snapshot: explicitWithIssue,
    });
    expect(state.revocationLatched).toBe(true);

    // 5. Explicit runtime.reason === "signed-out" with pendingRevocation === false
    //    and no revocation issue.reasonCode CLEARS revocationLatched.
    const cleanExplicitSignOut = makeSignedOutSnapshot({ explicit: true });
    state = reduceDesktopLifecycleState(state, {
      type: "state-change",
      snapshot: cleanExplicitSignOut,
    });
    expect(state.revocationLatched).toBe(false);
    expect(state.revoked).toBe(false);
    expect(state.connected).toBe(false);
    expect(state.webView).toBeNull();
  });

  it("latches revocation on direct unexpected signed-out from a connected desktop session", () => {
    const scope = makeScope("connection-7");
    let state = reduceDesktopLifecycleState(
      createInitialDesktopLifecycleState(),
      {
        type: "state-change",
        snapshot: makeConnectedSnapshot(scope),
      },
    );
    expect(state.connected).toBe(true);

    // Unexpected sign-out: identity signed-out with runtime.reason !== "signed-out".
    state = reduceDesktopLifecycleState(state, {
      type: "state-change",
      snapshot: makeSignedOutSnapshot({
        explicit: false,
        runtimeStatus: "unavailable",
      }),
    });
    expect(state.revocationLatched).toBe(true);
    expect(state.revoked).toBe(true);
    expect(state.connected).toBe(false);
    expect(state.scope).toBeNull();
  });

  it("keeps desktop webView === null consistent across nimi:scope-change and same-tick nimi:state-change", () => {
    const scope1 = makeScope("connection-1");
    const connectedSnapshot = makeConnectedSnapshot(scope1);
    shellState.shell = { snapshot: connectedSnapshot };

    const { result } = renderHook(() => useNimiDesktopLifecycle());
    expect(result.current.connected).toBe(true);
    expect(result.current.viewKey).toBe("connection-1");
    expect(result.current.webView).toBeNull();
    expect(getDesktopRuntimeScope()).toBe(scope1);

    // Simulate desktop revocation: same-tick nimi:revoked -> nimi:scope-change -> nimi:state-change
    // where desktop webView remains strictly null across every event.
    const signedOutUnexpected = makeSignedOutSnapshot({ explicit: false });
    shellState.shell = { snapshot: signedOutUnexpected };

    act(() => {
      document.dispatchEvent(
        new CustomEvent("nimi:revoked", {
          detail: { reasonCode: "PRIMARY_RUNTIME_BINDING_CHANGED" },
        }),
      );
      expect(getDesktopLifecycleState().webView).toBeNull();
      expect(getDesktopLifecycleState().revocationLatched).toBe(true);

      document.dispatchEvent(
        new CustomEvent("nimi:scope-change", {
          detail: {
            scope: null,
            viewKey: null,
            retained: false,
            reason: "revoked" satisfies NimiScopeChangeReason,
          },
        }),
      );
      expect(getDesktopLifecycleState().webView).toBeNull();
      expect(getDesktopLifecycleState().viewKey).toBeNull();
      expect(getDesktopLifecycleState().revocationLatched).toBe(true);

      document.dispatchEvent(
        new CustomEvent("nimi:state-change", {
          detail: { snapshot: signedOutUnexpected },
        }),
      );
    });

    expect(result.current.webView).toBeNull();
    expect(result.current.connected).toBe(false);
    expect(result.current.revoked).toBe(true);
    expect(result.current.revocationLatched).toBe(true);
    expect(result.current.scope).toBeNull();
    expect(result.current.viewKey).toBeNull();
    expect(getDesktopRuntimeScope()).toBeNull();

    // Fresh explicit sign-out clears the latch.
    const explicitSignOut = makeSignedOutSnapshot({ explicit: true });
    shellState.shell = { snapshot: explicitSignOut };
    act(() => {
      document.dispatchEvent(
        new CustomEvent("nimi:state-change", {
          detail: { snapshot: explicitSignOut },
        }),
      );
    });
    expect(result.current.revocationLatched).toBe(false);
    expect(result.current.revoked).toBe(false);
    expect(result.current.webView).toBeNull();

    // Reconnecting with a new scope updates viewKey cleanly to connection-2.
    const scope2 = makeScope("connection-2");
    const reconnectedSnapshot = makeConnectedSnapshot(scope2);
    shellState.shell = { snapshot: reconnectedSnapshot };
    act(() => {
      document.dispatchEvent(
        new CustomEvent("nimi:scope-change", {
          detail: {
            scope: scope2,
            viewKey: "connection-2",
            retained: false,
            reason: "connected" satisfies NimiScopeChangeReason,
          },
        }),
      );
      document.dispatchEvent(
        new CustomEvent("nimi:state-change", {
          detail: { snapshot: reconnectedSnapshot },
        }),
      );
    });
    expect(result.current.connected).toBe(true);
    expect(result.current.revocationLatched).toBe(false);
    expect(result.current.viewKey).toBe("connection-2");
    expect(result.current.webView).toBeNull();
    expect(getDesktopRuntimeScope()).toBe(scope2);
  });
});
