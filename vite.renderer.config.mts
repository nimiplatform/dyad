import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { posthogHiddenSourcemapsPlugin } from "./src/lib/posthog_sourcemaps";

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  server: { watch: { ignored: ["**/.nimi/local/**"] } },
  plugins: [react(), tailwindcss(), ...posthogHiddenSourcemapsPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
