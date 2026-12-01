import { defineConfig, loadEnv, mergeConfig } from "vite";
import { nimiWebViteConfig } from "@nimiplatform/app-tools/web";
import renderer from "./vite.renderer.config.mts";

export default defineConfig(({ command, mode }) =>
  mergeConfig(
    mergeConfig(renderer, {
      cacheDir: "node_modules/.vite-dyad-web",
      build: { outDir: "dist-web" },
      optimizeDeps: { entries: ["src/nimi/web.tsx"] },
      plugins: [
        {
          name: "dyad-web-entry",
          transformIndexHtml: {
            order: "pre",
            handler: (html: string) =>
              html.replace("/src/nimi/desktop.tsx", "/src/nimi/web.tsx"),
          },
        },
      ],
    }),
    nimiWebViteConfig({
      root: import.meta.dirname,
      env: { ...loadEnv(mode, import.meta.dirname, ""), ...process.env },
      credentialMode: "same-origin-cookie",
      serve: command === "serve",
      release: mode === "web-release",
    }),
  ),
);
