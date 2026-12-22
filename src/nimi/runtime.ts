import { useSyncExternalStore } from "react";
import {
  ensureNimiShellMounted,
  getNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiAppWebView,
  type NimiScopeChangeReason,
  type NimiShellBootstrap,
  type NimiShellElement,
  type NimiShellEvents,
} from "@nimiplatform/app-shell/runtime";
import type { NimiLocalAppClient } from "@nimiplatform/sdk/app";

/** Canonical `@nimiplatform/app-shell@0.27.0` revocation/pause reason codes. */
export const NIMI_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  "RUNTIME_CLIENT_SOURCE_PAUSED",
  "RUNTIME_CLIENT_NOT_ADMITTED",
  "SOURCE_NOT_ALLOWED",
  "RUNTIME_CLIENT_CONTEXT_INVALID",
  "PRIMARY_RUNTIME_BINDING_CHANGED",
  "RUNTIME_CLIENT_SOURCE_CHANGED",
]);

export function getDesktopShellBootstrap(): NimiShellBootstrap {
  const projected =
    typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== "undefined"
      ? __NIMI_APP_SHELL_BOOTSTRAP__
      : undefined;
  if (!projected) {
    throw new Error(
      "Missing build-time __NIMI_APP_SHELL_BOOTSTRAP__ projected from nimi.app.yaml.",
    );
  }
  return Object.freeze({
    ...projected,
    carrier: projected.carrier ?? "native",
  });
}

const DISCONNECTED_SNAPSHOT: NimiAppSessionSnapshot = Object.freeze({
  identity: { status: "signed-out" as const },
  runtime: { status: "disconnected" as const },
  busy: "none" as const,
  issue: null,
  pendingRevocation: false,
  webView: null,
});

export interface NimiDesktopLifecycleState {
  readonly snapshot: NimiAppSessionSnapshot;
  readonly scope: NimiAppScope<NimiLocalAppClient> | null;
  readonly viewKey: string | null;
  readonly webView: NimiAppWebView | null;
  readonly revocationLatched: boolean;
  readonly revoked: boolean;
  readonly connected: boolean;
}

export type NimiDesktopLifecycleEvent =
  | {
      readonly type: "ready" | "state-change" | "sync";
      readonly snapshot: NimiAppSessionSnapshot;
    }
  | {
      readonly type: "scope-change";
      readonly snapshot: NimiAppSessionSnapshot;
      readonly detail: {
        readonly scope: NimiAppScope | null;
        readonly viewKey: string | null;
        readonly retained: boolean;
        readonly reason: NimiScopeChangeReason;
      };
    }
  | {
      readonly type: "revoked";
      readonly snapshot: NimiAppSessionSnapshot;
      readonly reasonCode?: string;
    }
  | {
      readonly type: "disconnected";
      readonly snapshot: NimiAppSessionSnapshot;
      readonly manual: boolean;
      readonly retained: boolean;
    };

export function isRevocationReasonCode(
  reasonCode: string | null | undefined,
): boolean {
  return Boolean(reasonCode && NIMI_REVOCATION_REASON_CODES.has(reasonCode));
}

export function isSnapshotRevoked(
  snapshot: NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) return false;
  return (
    snapshot.pendingRevocation === true ||
    isRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

function isExplicitSignOut(snapshot: NimiAppSessionSnapshot): boolean {
  return (
    snapshot.runtime.status === "disconnected" &&
    snapshot.runtime.reason === "signed-out" &&
    !isSnapshotRevoked(snapshot)
  );
}

/**
 * Unified `0.27.0` viewKey precedence:
 * `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`.
 *
 * Never reads or compares `identity.viewKey` (`identity-*`) and never compares
 * `scope.viewKey` (`connection-*`) against `webView.viewKey`.
 */
export function resolveDesktopViewKey(
  snapshot: NimiAppSessionSnapshot | null | undefined,
  detailViewKey?: string | null,
  detailScope?: NimiAppScope | null,
): string | null {
  const scope =
    detailScope !== undefined
      ? detailScope
      : snapshot?.runtime.status === "connected"
        ? snapshot.runtime.scope
        : null;
  return detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null;
}

export function createInitialDesktopLifecycleState(
  snapshot: NimiAppSessionSnapshot = DISCONNECTED_SNAPSHOT,
): NimiDesktopLifecycleState {
  const revoked = isSnapshotRevoked(snapshot);
  const scope =
    !revoked && snapshot.runtime.status === "connected"
      ? (snapshot.runtime.scope as NimiAppScope<NimiLocalAppClient>)
      : null;
  const viewKey = revoked
    ? null
    : resolveDesktopViewKey(snapshot, undefined, scope);
  return Object.freeze({
    snapshot,
    scope,
    viewKey,
    webView: snapshot.webView ?? null,
    revocationLatched: revoked,
    revoked,
    connected: !revoked && scope !== null,
  });
}

function sameLifecycleState(
  a: NimiDesktopLifecycleState,
  b: NimiDesktopLifecycleState,
): boolean {
  return (
    a.snapshot === b.snapshot &&
    a.scope === b.scope &&
    a.viewKey === b.viewKey &&
    a.webView === b.webView &&
    a.revocationLatched === b.revocationLatched &&
    a.revoked === b.revoked &&
    a.connected === b.connected
  );
}

export function reduceDesktopLifecycleState(
  prev: NimiDesktopLifecycleState,
  event: NimiDesktopLifecycleEvent,
): NimiDesktopLifecycleState {
  const snapshot = event.snapshot;
  const snapshotRevoked = isSnapshotRevoked(snapshot);
  const explicitSignOut = isExplicitSignOut(snapshot);
  const webView = snapshot.webView ?? null;

  if (event.type === "revoked") {
    const next: NimiDesktopLifecycleState = Object.freeze({
      snapshot,
      scope: null,
      viewKey: null,
      webView,
      revocationLatched: true,
      revoked: true,
      connected: false,
    });
    return sameLifecycleState(prev, next) ? prev : next;
  }

  if (event.type === "scope-change") {
    const { detail } = event;
    const eventRevoked = detail.reason === "revoked";
    const unexpectedSignOut =
      prev.connected &&
      detail.reason === "signed-out" &&
      !explicitSignOut &&
      snapshot.identity.status === "signed-out";

    let revocationLatched = prev.revocationLatched;
    if (snapshotRevoked || eventRevoked || unexpectedSignOut) {
      revocationLatched = true;
    } else if (explicitSignOut) {
      revocationLatched = false;
    } else if (
      detail.reason === "connected" &&
      detail.scope !== null &&
      snapshot.identity.status === "signed-in" &&
      snapshot.runtime.status === "connected"
    ) {
      revocationLatched = false;
    }

    const revoked = revocationLatched || snapshotRevoked || eventRevoked;
    const scope =
      !revoked && detail.scope !== null
        ? (detail.scope as NimiAppScope<NimiLocalAppClient>)
        : null;
    const viewKey = revoked
      ? null
      : resolveDesktopViewKey(snapshot, detail.viewKey, scope);
    const connected =
      !revoked && scope !== null && snapshot.runtime.status === "connected";

    const next: NimiDesktopLifecycleState = Object.freeze({
      snapshot,
      scope,
      viewKey,
      webView,
      revocationLatched,
      revoked,
      connected,
    });
    return sameLifecycleState(prev, next) ? prev : next;
  }

  if (event.type === "disconnected") {
    let revocationLatched = prev.revocationLatched;
    if (snapshotRevoked) {
      revocationLatched = true;
    } else if (explicitSignOut) {
      revocationLatched = false;
    }
    const revoked = revocationLatched || snapshotRevoked;
    const next: NimiDesktopLifecycleState = Object.freeze({
      snapshot,
      scope: null,
      viewKey: revoked
        ? null
        : resolveDesktopViewKey(snapshot, undefined, null),
      webView,
      revocationLatched,
      revoked,
      connected: false,
    });
    return sameLifecycleState(prev, next) ? prev : next;
  }

  // ready | state-change | sync
  const unexpectedSignOut =
    prev.connected &&
    snapshot.identity.status === "signed-out" &&
    !explicitSignOut;

  let revocationLatched = prev.revocationLatched;
  if (snapshotRevoked || unexpectedSignOut) {
    revocationLatched = true;
  } else if (explicitSignOut) {
    revocationLatched = false;
  } else if (
    snapshot.identity.status === "signed-in" &&
    snapshot.runtime.status === "connected"
  ) {
    revocationLatched = false;
  }
  // Note: non-explicit `identity.status === "signed-out"` where
  // `runtime.reason !== "signed-out"` preserves an active `revocationLatched`.

  const revoked = revocationLatched || snapshotRevoked;
  const scope =
    !revoked && snapshot.runtime.status === "connected"
      ? (snapshot.runtime.scope as NimiAppScope<NimiLocalAppClient>)
      : null;
  const viewKey = revoked
    ? null
    : resolveDesktopViewKey(snapshot, undefined, scope);
  const connected = !revoked && scope !== null;

  const next: NimiDesktopLifecycleState = Object.freeze({
    snapshot,
    scope,
    viewKey,
    webView,
    revocationLatched,
    revoked,
    connected,
  });
  return sameLifecycleState(prev, next) ? prev : next;
}

let desktopShellInitialized = false;
let desktopLifecycleState: NimiDesktopLifecycleState =
  createInitialDesktopLifecycleState();
const lifecycleListeners = new Set<() => void>();
let detachLifecycleDocumentListeners: (() => void) | null = null;

function dispatchLifecycleEvent(event: NimiDesktopLifecycleEvent): void {
  const next = reduceDesktopLifecycleState(desktopLifecycleState, event);
  if (next === desktopLifecycleState) return;
  desktopLifecycleState = next;
  for (const listener of lifecycleListeners) {
    listener();
  }
}

function syncLifecycleFromShell(): void {
  const snapshot = getNimiShell()?.snapshot;
  if (!snapshot) return;
  dispatchLifecycleEvent({ type: "sync", snapshot });
}

function ensureLifecycleDocumentListeners(): void {
  if (detachLifecycleDocumentListeners || typeof document === "undefined") {
    return;
  }
  const onReady = (event: Event) => {
    const detail = (event as NimiShellEvents["nimi:ready"]).detail;
    const snapshot =
      detail?.snapshot ??
      getNimiShell()?.snapshot ??
      desktopLifecycleState.snapshot;
    dispatchLifecycleEvent({ type: "ready", snapshot });
  };
  const onStateChange = (event: Event) => {
    const detail = (event as NimiShellEvents["nimi:state-change"]).detail;
    const snapshot =
      detail?.snapshot ??
      getNimiShell()?.snapshot ??
      desktopLifecycleState.snapshot;
    dispatchLifecycleEvent({ type: "state-change", snapshot });
  };
  const onScopeChange = (event: Event) => {
    const detail = (event as NimiShellEvents["nimi:scope-change"]).detail;
    const snapshot = getNimiShell()?.snapshot ?? desktopLifecycleState.snapshot;
    if (!detail) {
      dispatchLifecycleEvent({ type: "sync", snapshot });
      return;
    }
    dispatchLifecycleEvent({ type: "scope-change", snapshot, detail });
  };
  const onRevoked = (event: Event) => {
    const detail = (event as NimiShellEvents["nimi:revoked"]).detail;
    const snapshot = getNimiShell()?.snapshot ?? desktopLifecycleState.snapshot;
    dispatchLifecycleEvent({
      type: "revoked",
      snapshot,
      reasonCode: detail?.reasonCode,
    });
  };
  const onDisconnected = (event: Event) => {
    const detail = (event as NimiShellEvents["nimi:disconnected"]).detail;
    const snapshot = getNimiShell()?.snapshot ?? desktopLifecycleState.snapshot;
    dispatchLifecycleEvent({
      type: "disconnected",
      snapshot,
      manual: Boolean(detail?.manual),
      retained: Boolean(detail?.retained),
    });
  };

  document.addEventListener("nimi:ready", onReady);
  document.addEventListener("nimi:state-change", onStateChange);
  document.addEventListener("nimi:scope-change", onScopeChange);
  document.addEventListener("nimi:revoked", onRevoked);
  document.addEventListener("nimi:disconnected", onDisconnected);
  detachLifecycleDocumentListeners = () => {
    document.removeEventListener("nimi:ready", onReady);
    document.removeEventListener("nimi:state-change", onStateChange);
    document.removeEventListener("nimi:scope-change", onScopeChange);
    document.removeEventListener("nimi:revoked", onRevoked);
    document.removeEventListener("nimi:disconnected", onDisconnected);
    detachLifecycleDocumentListeners = null;
  };
}

export function resetNimiDesktopLifecycleForTests(
  snapshot: NimiAppSessionSnapshot = DISCONNECTED_SNAPSHOT,
): void {
  detachLifecycleDocumentListeners?.();
  lifecycleListeners.clear();
  desktopLifecycleState = createInitialDesktopLifecycleState(snapshot);
  desktopShellInitialized = false;
}

export function initNimiDesktopShell(): NimiShellElement | null {
  if (typeof document === "undefined") return null;
  if (!document.getElementById("nimi-shell-bootstrap")) {
    const script = document.createElement("script");
    script.id = "nimi-shell-bootstrap";
    script.type = "application/json";
    script.textContent = JSON.stringify(getDesktopShellBootstrap());
    (document.head ?? document.documentElement).appendChild(script);
  }
  ensureLifecycleDocumentListeners();
  const shell = ensureNimiShellMounted(document);
  syncLifecycleFromShell();
  if (!desktopShellInitialized && typeof window !== "undefined") {
    desktopShellInitialized = true;
    window.addEventListener(
      "pagehide",
      () => getNimiShell()?.session?.dispose(),
      { once: true },
    );
  }
  return shell;
}

export function getDesktopLifecycleState(): NimiDesktopLifecycleState {
  return desktopLifecycleState;
}

export function subscribeNimiDesktopLifecycle(
  listener: () => void,
): () => void {
  if (typeof document === "undefined") return () => {};
  ensureLifecycleDocumentListeners();
  syncLifecycleFromShell();
  lifecycleListeners.add(listener);
  return () => {
    lifecycleListeners.delete(listener);
  };
}

export function useNimiDesktopLifecycle(): NimiDesktopLifecycleState {
  return useSyncExternalStore(
    subscribeNimiDesktopLifecycle,
    getDesktopLifecycleState,
    () => createInitialDesktopLifecycleState(),
  );
}

export function getDesktopShellSnapshot(): NimiAppSessionSnapshot {
  return getNimiShell()?.snapshot ?? DISCONNECTED_SNAPSHOT;
}

export function getDesktopRuntimeScope(): NimiAppScope<NimiLocalAppClient> | null {
  const snapshot = getDesktopShellSnapshot();
  if (desktopLifecycleState.revocationLatched || isSnapshotRevoked(snapshot)) {
    return null;
  }
  const runtime = snapshot.runtime;
  if (runtime.status !== "connected") return null;
  return runtime.scope as NimiAppScope<NimiLocalAppClient>;
}

export function subscribeNimiDesktopShell(listener: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const onEvent = () => listener();
  document.addEventListener("nimi:ready", onEvent);
  document.addEventListener("nimi:state-change", onEvent);
  document.addEventListener("nimi:scope-change", onEvent);
  document.addEventListener("nimi:revoked", onEvent);
  document.addEventListener("nimi:disconnected", onEvent);
  return () => {
    document.removeEventListener("nimi:ready", onEvent);
    document.removeEventListener("nimi:state-change", onEvent);
    document.removeEventListener("nimi:scope-change", onEvent);
    document.removeEventListener("nimi:revoked", onEvent);
    document.removeEventListener("nimi:disconnected", onEvent);
  };
}

export function subscribeNimiSlotChange(
  listener: (slotId: string) => void,
): () => void {
  if (typeof document === "undefined") return () => {};
  const onSlotChange = (event: Event) => {
    listener((event as NimiShellEvents["nimi:slot-change"]).detail.slotId);
  };
  document.addEventListener("nimi:slot-change", onSlotChange);
  return () => {
    document.removeEventListener("nimi:slot-change", onSlotChange);
  };
}

export function useNimiDesktopSnapshot(): NimiAppSessionSnapshot {
  return useSyncExternalStore(
    subscribeNimiDesktopShell,
    getDesktopShellSnapshot,
    () => DISCONNECTED_SNAPSHOT,
  );
}

export function openChatModelSettings(): void {
  getNimiShell()?.openCenter({ section: "models", slotId: "main" });
}

export function promptForMissingMediaModel(
  slotId: "image" | "transcribe",
): boolean {
  const shell = getNimiShell();
  if (
    !shell?.scope ||
    shell.getSlotState(slotId)?.posture !== "not-configured"
  ) {
    return false;
  }
  shell.openCenter({ section: "models", slotId });
  return true;
}
