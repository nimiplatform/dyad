// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";
import {
  captureNimiSession,
  invalidateNimiSession,
  onNimiSessionReady,
} from "./nimi-session";
import {
  createNimiSessionInvalidationHandler,
  type NimiSessionInvalidationWindowLike,
} from "./nimi-invalidation";

const settingsMock = vi.hoisted(() => ({
  previewIdleTimeoutPolicy: "default" as "default" | "never",
}));

vi.mock("./settings", () => ({
  readSettings: () => ({
    previewIdleTimeoutPolicy: settingsMock.previewIdleTimeoutPolicy,
  }),
}));

import {
  runningApps,
  setCurrentlySelectedAppId,
  stopAllAppsForShutdown,
  stopAllAppsSync,
  stopInactiveAppsOnProjectSwitch,
} from "@/ipc/utils/process_manager";

const spawnedChildren: ChildProcess[] = [];

async function spawnLoopbackPreviewServer(): Promise<{
  child: ChildProcess;
  port: number;
}> {
  const script = `
    const http = require("node:http");
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("preview-ok");
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      process.stdout.write("READY:" + addr.port + "\\n");
    });
    process.on("SIGTERM", () => {
      server.close(() => process.exit(0));
    });
  `;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  spawnedChildren.push(child);

  const port = await new Promise<number>((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for synthetic preview server"));
    }, 10_000);

    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const match = /READY:(\d+)/u.exec(buffer);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      reject(
        new Error(
          `Preview server exited before ready (code=${code}, signal=${signal})`,
        ),
      );
    });
  });

  return { child, port };
}

function httpGetStatus(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
  });
}

async function waitForProcessExitAndPortRelease(
  child: ChildProcess,
  port: number,
  timeoutMs = 8_000,
): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Process ${child.pid} did not exit in time`)),
        timeoutMs,
      );
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const bound = await new Promise<boolean>((resolve) => {
      const probe = net.createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => {
        probe.close(() => resolve(true));
      });
    });
    if (bound) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Port ${port} remained occupied after server shutdown`);
}

describe("onSessionInvalidated and preview server shutdown boundary", () => {
  beforeEach(() => {
    settingsMock.previewIdleTimeoutPolicy = "default";
    runningApps.clear();
    setCurrentlySelectedAppId(null);
    invalidateNimiSession();
  });

  afterEach(() => {
    stopAllAppsSync();
    runningApps.clear();
    setCurrentlySelectedAppId(null);
    invalidateNimiSession();
    for (const child of spawnedChildren.splice(0)) {
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      }
    }
  });

  it.each([
    { reasonCode: "runtime-restarted", retryable: true },
    { reasonCode: "revoked", retryable: false },
  ])(
    "unconditionally tears down session, AI turns, child processes, and previews for %o (zero retryable retention)",
    async (cause) => {
      const fakeServices = {} as NimiElectronAppBusinessServices;
      onNimiSessionReady(fakeServices);
      const { signal } = captureNimiSession();
      expect(signal.aborted).toBe(false);

      const { child, port } = await spawnLoopbackPreviewServer();
      runningApps.set(42, {
        process: child,
        processId: 1,
        mode: "host",
        lastViewedAt: Date.now(),
        originalUrl: `http://127.0.0.1:${port}`,
      });
      expect(await httpGetStatus(port)).toBe(200);

      const resetHelpSessions = vi.fn();
      const cancelAllActiveStreams = vi.fn().mockResolvedValue(true);
      const stopClaudeProcesses = vi.fn();
      const stopAllAppTestsSync = vi.fn();
      const cleanupAppRuntime = vi.fn();
      const killAllTerminals = vi.fn();
      const disposeAllAppRunActors = vi.fn().mockResolvedValue(undefined);
      const disposeAllMcpClients = vi.fn().mockResolvedValue(undefined);
      const liveReload = vi.fn();
      const deadReload = vi.fn();
      const windows: NimiSessionInvalidationWindowLike[] = [
        { isDestroyed: () => false, webContents: { reload: liveReload } },
        { isDestroyed: () => true, webContents: { reload: deadReload } },
      ];

      const handler = createNimiSessionInvalidationHandler({
        invalidateNimiSession,
        resetHelpSessions,
        cancelAllActiveStreams,
        stopClaudeProcesses,
        stopAllAppTestsSync,
        cleanupAppRuntime,
        stopAllAppsSync,
        killAllTerminals,
        disposeAllAppRunActors,
        disposeAllMcpClients,
        getProductWindows: () => windows,
        isAppQuitting: () => false,
      });

      handler(cause);

      expect(signal.aborted).toBe(true);
      expect(() => captureNimiSession()).toThrow(
        "Connect Dyad to Nimi Home to continue.",
      );
      expect(resetHelpSessions).toHaveBeenCalledOnce();
      expect(cancelAllActiveStreams).toHaveBeenCalledOnce();
      expect(stopClaudeProcesses).toHaveBeenCalledOnce();
      expect(stopAllAppTestsSync).toHaveBeenCalledOnce();
      expect(cleanupAppRuntime).toHaveBeenCalledOnce();
      expect(killAllTerminals).toHaveBeenCalledOnce();
      expect(disposeAllAppRunActors).toHaveBeenCalledOnce();
      expect(disposeAllMcpClients).toHaveBeenCalledOnce();
      expect(liveReload).toHaveBeenCalledOnce();
      expect(deadReload).not.toHaveBeenCalled();

      await waitForProcessExitAndPortRelease(child, port);
      expect(runningApps.size).toBe(0);
    },
    15_000,
  );

  it("does not reload windows during app quit invalidation", () => {
    const reload = vi.fn();
    const handler = createNimiSessionInvalidationHandler({
      invalidateNimiSession,
      resetHelpSessions: vi.fn(),
      cancelAllActiveStreams: vi.fn().mockResolvedValue(true),
      stopClaudeProcesses: vi.fn(),
      stopAllAppTestsSync: vi.fn(),
      cleanupAppRuntime: vi.fn(),
      stopAllAppsSync: vi.fn(),
      killAllTerminals: vi.fn(),
      disposeAllAppRunActors: vi.fn().mockResolvedValue(undefined),
      disposeAllMcpClients: vi.fn().mockResolvedValue(undefined),
      getProductWindows: () => [
        { isDestroyed: () => false, webContents: { reload } },
      ],
      isAppQuitting: () => true,
    });

    handler({ reasonCode: "session-invalid", retryable: false });
    expect(reload).not.toHaveBeenCalled();
  });

  it("terminates previous project preview server and releases its port on project switch", async () => {
    const { child, port } = await spawnLoopbackPreviewServer();
    runningApps.set(101, {
      process: child,
      processId: 1,
      mode: "host",
      lastViewedAt: Date.now(),
      originalUrl: `http://127.0.0.1:${port}`,
    });
    setCurrentlySelectedAppId(101);
    expect(await httpGetStatus(port)).toBe(200);

    // Switch from project 101 to project 102 in a single window.
    setCurrentlySelectedAppId(102);
    await stopInactiveAppsOnProjectSwitch(102, {
      isAppVisibleInOtherWindow: () => false,
    });

    await waitForProcessExitAndPortRelease(child, port);
    expect(runningApps.has(101)).toBe(false);
  }, 15_000);

  it("preserves another window's active preview on switch, then kills all previews unconditionally on app close", async () => {
    const { child, port } = await spawnLoopbackPreviewServer();
    runningApps.set(201, {
      process: child,
      processId: 1,
      mode: "host",
      lastViewedAt: Date.now(),
      originalUrl: `http://127.0.0.1:${port}`,
    });

    // Multi-window: Window 1 still shows project 201 while Window 2 switches to 202.
    setCurrentlySelectedAppId(202);
    await stopInactiveAppsOnProjectSwitch(202, {
      isAppVisibleInOtherWindow: (appId) => appId === 201,
    });
    expect(runningApps.has(201)).toBe(true);
    expect(await httpGetStatus(port)).toBe(200);

    // Even if user configured "never" idle timeout, app close MUST stop all preview servers.
    settingsMock.previewIdleTimeoutPolicy = "never";
    await stopAllAppsForShutdown();
    await waitForProcessExitAndPortRelease(child, port);
    expect(runningApps.size).toBe(0);
  }, 15_000);
});
