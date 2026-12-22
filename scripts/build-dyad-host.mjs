import { build as bundle } from "esbuild";
import { execFileSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "vite";

const production = process.argv.includes("--production");
const target = process.argv
  .find((arg) => arg.startsWith("--target="))
  ?.slice("--target=".length);
const nativeTarget = {
  "darwin-arm64": "macos-aarch64",
  "win32-x64": "windows-x86_64",
}[`${process.platform}-${process.arch}`];
if (production && (!nativeTarget || (target && target !== nativeTarget))) {
  throw new Error(
    `Build ${target ?? "the native app"} on its matching host. Dyad bundles native SQLite, terminal, Git, and Nimi modules.`,
  );
}
// Windows x64 uses the SQLite and PTY binaries supplied by the installed packages.
if (!production && nativeTarget !== "windows-x86_64") {
  execFileSync("electron-rebuild", ["--only", "better-sqlite3,node-pty"], {
    stdio: "inherit",
  });
}
await rm("dist-electron", { recursive: true, force: true });
await mkdir("dist-electron", { recursive: true });
await bundle({
  entryPoints: ["src/main/nimi-entry.mts"],
  outfile: "dist-electron/main.js",
  bundle: true,
  minify: production,
  platform: "node",
  format: "esm",
  target: "node24",
  packages: production ? "bundle" : "external",
  external: [
    "electron",
    "original-fs",
    "sharp",
    "@nimiplatform/kit-protected-local-*",
  ],
  banner: {
    js: "import { createRequire as makeRequire } from 'node:module'; const require = makeRequire(import.meta.url);",
  },
  define: { __NIMI_ELECTRON_PRODUCTION__: String(production) },
});
await writeFile("dist-electron/package.json", '{"type":"module"}\n');

// Use the same physical Resources/nimi-native/protected-local layout as the
// App Tools macOS reference. The installed Kit owns the native package.
if (production && nativeTarget === "macos-aarch64") {
  const requireFromApp = createRequire(import.meta.url);
  const requireFromKit = createRequire(
    requireFromApp.resolve("@nimiplatform/kit/shell/electron/main"),
  );
  const entry = requireFromKit.resolve(
    "@nimiplatform/kit-protected-local-darwin-arm64",
  );
  await cp(path.dirname(entry), "dist-electron/nimi-native/protected-local", {
    recursive: true,
    dereference: true,
  });
}

// Electron Forge builds these same modules when packaging the installed App.
if (!production) {
  for (const [name, entry] of [
    ["main", "src/main.ts"],
    ["preload", "src/preload.ts"],
    ["code-explorer-worker", "workers/code_explorer/code_explorer_worker.ts"],
    ["sandbox-worker", "src/ipc/utils/sandbox/sandbox_worker.ts"],
    [
      "supabase-dependency-analysis-worker",
      "workers/supabase_dependency_analysis/supabase_dependency_analysis_worker.ts",
    ],
  ]) {
    await build({
      configFile: `vite.${name}.config.mts`,
      mode: "development",
      ssr: { noExternal: true },
      resolve: { conditions: ["node"] },
      build: {
        ssr: true,
        target: "node24",
        minify: false,
        outDir: ".vite/build",
        emptyOutDir: false,
        lib: {
          entry,
          ...(name === "preload" ? { formats: ["cjs"] } : {}),
          fileName: () => entry.split("/").at(-1).replace(/\.ts$/, ".js"),
        },
        rollupOptions: { external: ["electron", "original-fs"] },
      },
    });
  }
}
