import { useSyncExternalStore } from "react";
import {
  ensureNimiShellMounted,
  getNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellBootstrap,
  type NimiShellElement,
} from "@nimiplatform/app-shell/runtime";
import type { NimiLocalAppClient } from "@nimiplatform/sdk/app";

export type DyadAiSlotId = "main" | "embed" | "image" | "transcribe";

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

export function getDesktopShellSnapshot(): NimiAppSessionSnapshot {
  return getNimiShell()?.snapshot ?? DISCONNECTED_SNAPSHOT;
}

export function getDesktopRuntimeScope(): NimiAppScope<NimiLocalAppClient> | null {
  const runtime = getDesktopShellSnapshot().runtime;
  if (runtime.status !== "connected") return null;
  return runtime.scope as NimiAppScope<NimiLocalAppClient>;
}

export function subscribeNimiDesktopShell(listener: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const onEvent = () => listener();
  document.addEventListener("nimi:ready", onEvent);
  document.addEventListener("nimi:state-change", onEvent);
  document.addEventListener("nimi:scope-change", onEvent);
  document.addEventListener("nimi:slot-change", onEvent);
  return () => {
    document.removeEventListener("nimi:ready", onEvent);
    document.removeEventListener("nimi:state-change", onEvent);
    document.removeEventListener("nimi:scope-change", onEvent);
    document.removeEventListener("nimi:slot-change", onEvent);
  };
}

export function subscribeNimiSlotChange(
  listener: (slotId: string) => void,
): () => void {
  if (typeof document === "undefined") return () => {};
  const onSlotChange = (event: Event) => {
    const detail = (event as CustomEvent<{ readonly slotId?: string }>).detail;
    listener(detail?.slotId ?? "main");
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

export function openDyadModelDrawer(slotId?: DyadAiSlotId): void {
  getNimiShell()?.openModelDrawer(slotId);
}
