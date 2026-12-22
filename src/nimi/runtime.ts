import { useSyncExternalStore } from "react";
import {
  ensureNimiShellMounted,
  getNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiAppView,
  type NimiShellBootstrap,
  type NimiShellElement,
  type NimiShellEvents,
} from "@nimiplatform/app-shell/runtime";
import type { NimiLocalAppClient } from "@nimiplatform/sdk/app";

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
  revoked: false,
  webView: null,
  view: null,
});

export interface NimiDesktopLifecycleState {
  readonly snapshot: NimiAppSessionSnapshot;
  readonly scope: NimiAppScope<NimiLocalAppClient> | null;
  readonly viewKey: string | null;
  readonly view: NimiAppView | null;
  readonly revocationLatched: boolean;
  readonly revoked: boolean;
  readonly connected: boolean;
}

let desktopShellInitialized = false;

export function initNimiDesktopShell(): NimiShellElement | null {
  if (typeof document === "undefined") return null;
  if (!document.getElementById("nimi-shell-bootstrap")) {
    const script = document.createElement("script");
    script.id = "nimi-shell-bootstrap";
    script.type = "application/json";
    script.textContent = JSON.stringify(getDesktopShellBootstrap());
    (document.head ?? document.documentElement).appendChild(script);
  }
  const shell = ensureNimiShellMounted(document);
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

export function useNimiDesktopLifecycle(): NimiDesktopLifecycleState {
  const snapshot = useNimiDesktopSnapshot();
  const view = snapshot.revoked ? null : snapshot.view;
  const scope = view?.scope ?? null;
  return {
    snapshot, view, scope: scope as NimiAppScope<NimiLocalAppClient> | null,
    viewKey: view?.viewKey ?? null,
    revocationLatched: snapshot.revoked,
    revoked: snapshot.revoked,
    connected: scope !== null,
  };
}

export function getDesktopShellSnapshot(): NimiAppSessionSnapshot {
  return getNimiShell()?.snapshot ?? DISCONNECTED_SNAPSHOT;
}

export function getDesktopRuntimeScope(): NimiAppScope<NimiLocalAppClient> | null {
  const snapshot = getDesktopShellSnapshot();
  return snapshot.revoked
    ? null
    : (snapshot.view?.scope as NimiAppScope<NimiLocalAppClient> | null) ?? null;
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
