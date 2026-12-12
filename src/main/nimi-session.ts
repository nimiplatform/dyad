import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";

let active:
  | { services: NimiElectronAppBusinessServices; signal: AbortSignal }
  | undefined;
let lifetime: AbortController | undefined;

export function onNimiSessionReady(services: NimiElectronAppBusinessServices) {
  if (active) return;
  lifetime = new AbortController();
  const signal = lifetime.signal;
  active = { services, signal };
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

export const DYAD_TEXT_SLOT_ID = "main";

/** The composer can estimate a draft before a model is configured. */
export async function selectedContextWindow() {
  const session = active;
  if (!session) return undefined;
  const { effectiveSelections } = await session.services.aiConfig.get({
    slotId: DYAD_TEXT_SLOT_ID,
  });
  session.signal.throwIfAborted();
  return effectiveSelections.find(
    (s) => s.capabilityContract === "text.generate" && s.state === "ready",
  )?.capabilityProfile?.contextWindowTokens;
}
