import { builtinModules } from "node:module";
import { defineConfig } from "vite";
import path from "path";
import { posthogHiddenSourcemapsPlugin } from "./src/lib/posthog_sourcemaps";

const nodeBuiltins = builtinModules.flatMap((name) => [name, `node:${name}`]);

// https://vitejs.dev/config
export default defineConfig(({ forgeConfigSelf }) => ({
  ssr: { noExternal: true },
  resolve: {
    conditions: ["node"],
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "pg-schema-classifier": path.resolve(
        __dirname,
        "./packages/pg-schema-classifier/src/index.ts",
      ),
      "ts-pg-schema-diff": path.resolve(
        __dirname,
        "./packages/ts-pg-schema-diff/src/index.ts",
      ),
    },
  },
  build: {
    ssr: true,
    // Defining lib here makes the Forge/Vite contract explicit. Forge skips
    // its CommonJS defaults whenever the user config supplies this object.
    lib: {
      entry: forgeConfigSelf?.entry ?? "src/main.ts",
      fileName: (_format, entryName) => `${entryName}.js`,
      formats: ["cjs"],
    },
    rollupOptions: {
      output: {
        // Squirrel handling depends on main.ts remaining behind the conditional
        // dynamic import in main_bootstrap.ts.
        inlineDynamicImports: false,
      },
      external: [
        ...nodeBuiltins,
        "electron",
        "original-fs",
        "better-sqlite3",
        "dyad-keychain-reader",
        "node-pty",
        "ssh2",
        "mustardscript",
        "pg",
        "ws",
      ],
    },
  },
  plugins: [
    ...posthogHiddenSourcemapsPlugin(),
    {
      name: "restart",
      closeBundle() {
        process.stdin.emit("data", "rs");
      },
    },
  ],
}));
