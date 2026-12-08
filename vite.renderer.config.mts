import { readFileSync } from "node:fs";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import {
  parseAppManifestV2,
  projectShellBootstrapFromManifest,
} from "@nimiplatform/app-tools/vite";
import { posthogHiddenSourcemapsPlugin } from "./src/lib/posthog_sourcemaps";

const dyadShellBootstrap = projectShellBootstrapFromManifest(
  parseAppManifestV2(
    readFileSync(path.resolve(__dirname, "nimi.app.yaml"), "utf8"),
  ),
  { carrier: "native" },
);

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  define: {
    __NIMI_APP_SHELL_BOOTSTRAP__: JSON.stringify(dyadShellBootstrap),
  },
  server: { watch: { ignored: ["**/.nimi/local/**"] } },
  plugins: [react(), tailwindcss(), ...posthogHiddenSourcemapsPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
