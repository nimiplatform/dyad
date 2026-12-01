import { app, ipcMain, Menu, protocol, session, webContents } from "electron";
import { configureNimiElectronAppHostProfile } from "@nimiplatform/kit/shell/electron/host-profile";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[Dyad] ${String(error)}\n`);
  app.exit(78);
  throw error;
}

async function launch() {
  const {
    NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
    createNimiElectronAppChromeHost,
    registerNimiElectronAppBridge,
  } = await import("@nimiplatform/kit/shell/electron/main");

  protocol.registerSchemesAsPrivileged([
    NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
    {
      scheme: "dyad-media",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ]);

  const appId = "io.github.nimiplatform.dyad";
  app.setName("Dyad");
  if (process.platform === "win32") {
    app.setAppUserModelId(
      `ai.nimi.${__NIMI_ELECTRON_PRODUCTION__ ? "" : "dev."}apps.${appId}`,
    );
  }
  const buildDirectory = __NIMI_ELECTRON_PRODUCTION__
    ? import.meta.dirname
    : path.resolve(import.meta.dirname, "../.vite/build");
  const developmentRenderer = readDevelopmentRendererUrl();
  const rendererUrl =
    developmentRenderer ||
    pathToFileURL(
      path.join(buildDirectory, "../renderer/main_window/index.html"),
    ).href;
  const chromeHost = createNimiElectronAppChromeHost({
    app,
    metadata: { name: "Dyad", version: app.getVersion() },
    allowedRendererUrls: [rendererUrl],
    menu: {
      buildFromTemplate: (items) =>
        Menu.buildFromTemplate(items as Electron.MenuItemConstructorOptions[]),
      setApplicationMenu: (menu) =>
        Menu.setApplicationMenu(menu as Electron.Menu | null),
    },
  });
  const dyad = createRequire(import.meta.url)(
    path.join(buildDirectory, "main.js"),
  ) as typeof import("../main");
  dyad.configureDyadHost(developmentRenderer, chromeHost.bindWindow, () =>
    registerNimiElectronAppBridge({
      appId,
      ipcMain,
      chromeHost,
      allowedRendererUrls: [rendererUrl],
      assetMediaPlatform: {
        protocol,
        webRequest: session.defaultSession.webRequest,
        webContents,
      },
      onSessionReady: dyad.onNimiSessionReady,
      onSessionInvalidated: dyad.onNimiSessionInvalidated,
    }),
  );
}

await launch();
function readDevelopmentRendererUrl(): string {
  const flag = "--nimi-dev-renderer-url";
  const prefix = "--nimi-dev-renderer-url=";
  const hasDevelopmentRendererArgument = process.argv.some(
    (value) => value === flag || value.startsWith(prefix),
  );
  if (__NIMI_ELECTRON_PRODUCTION__ && hasDevelopmentRendererArgument) {
    throw new Error(
      "The production Electron bundle rejects --nimi-dev-renderer-url.",
    );
  }
  if (process.argv.includes(flag))
    throw new Error("Nimi development renderer URL is missing.");
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) return "";
  if (values.length !== 1)
    throw new Error("Nimi development renderer URL must be singular.");
  const selected = values[0];
  if (!selected) throw new Error("Nimi development renderer URL is missing.");
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]", "::1"].includes(
      parsed.hostname.toLowerCase(),
    ) ||
    !parsed.port ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname !== "/" && parsed.pathname !== "") ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Nimi development renderer URL must be exact loopback.");
  }
  return parsed.origin;
}
