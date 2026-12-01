import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";

import { serveDyadCompanion } from "./nimi-companion";

let active:
  | { services: NimiElectronAppBusinessServices; signal: AbortSignal }
  | undefined;
let lifetime: AbortController | undefined;

export function onNimiSessionReady(services: NimiElectronAppBusinessServices) {
  if (active) return;
  lifetime = new AbortController();
  const signal = lifetime.signal;
  active = { services, signal };
  void serveDyadCompanion(services, signal).catch((error) => {
    if (!signal.aborted) console.error("Dyad companion unavailable", error);
  });
}

export function invalidateNimiSession() {
  lifetime?.abort(new Error("The Nimi session ended."));
  active = undefined;
  lifetime = undefined;
}

export function captureNimiSession() {
  if (!active) throw new Error("Connect Dyad to Nimi Home to continue.");
  return active;
}
