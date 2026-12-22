import type { NimiElectronLocalAppMaintenanceFailure } from "@nimiplatform/kit/shell/electron/main";

export interface NimiSessionInvalidationWindowLike {
  isDestroyed(): boolean;
  webContents: {
    reload(): void;
  };
}

export interface NimiSessionInvalidationDeps {
  invalidateNimiSession(): void;
  resetHelpSessions(): void;
  cancelAllActiveStreams(): Promise<unknown>;
  stopClaudeProcesses(): void;
  stopAllAppTestsSync(): void;
  cleanupAppRuntime(): void;
  stopAllAppsSync(): void;
  killAllTerminals(): void;
  disposeAllAppRunActors(): Promise<void>;
  disposeAllMcpClients(): Promise<void>;
  getProductWindows(): Iterable<NimiSessionInvalidationWindowLike>;
  isAppQuitting(): boolean;
  onCleanupError?: (label: string, error: unknown) => void;
}

/**
 * Unconditionally tears down every session-bound AI turn and spawned preview /
 * child process resource when the protected Nimi session is invalidated.
 *
 * Intentionally ignores `cause?.retryable`: protected session invalidation on
 * Desktop always discards in-memory session state and terminates child
 * processes so no stale credentials, turns, preview dev servers, or ports
 * survive across revocation, sign-out, account switch, or runtime restart.
 */
export function createNimiSessionInvalidationHandler(
  deps: NimiSessionInvalidationDeps,
): (_cause?: NimiElectronLocalAppMaintenanceFailure) => void {
  return (_cause?: NimiElectronLocalAppMaintenanceFailure) => {
    deps.invalidateNimiSession();
    deps.resetHelpSessions();
    void deps.cancelAllActiveStreams().catch((error) => {
      deps.onCleanupError?.("chat-streams", error);
    });
    deps.stopClaudeProcesses();
    deps.stopAllAppTestsSync();
    deps.cleanupAppRuntime();
    deps.stopAllAppsSync();
    deps.killAllTerminals();
    void deps.disposeAllAppRunActors().catch((error) => {
      deps.onCleanupError?.("app-run-actors", error);
    });
    void deps.disposeAllMcpClients().catch((error) => {
      deps.onCleanupError?.("mcp-clients", error);
    });
    if (!deps.isAppQuitting()) {
      for (const window of deps.getProductWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.reload();
        }
      }
    }
  };
}
