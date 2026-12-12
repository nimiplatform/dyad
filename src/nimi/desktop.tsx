/// <reference types="vite/client" />
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { NimiThemeProvider, TooltipProvider } from "@nimiplatform/kit/ui";
import { NimiAppChrome } from "@nimiplatform/kit/ui/app-chrome";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import metadata from "../../package.json";
import { initNimiDesktopShell, useNimiDesktopSnapshot } from "./runtime";

initNimiDesktopShell();

const Workspace = lazy(() => import("../renderer"));
const root = createRoot(document.getElementById("root")!);

function DesktopShellHost() {
  const snapshot = useNimiDesktopSnapshot();
  const { i18n: locale } = useTranslation("common", { i18n });
  const connected = snapshot.runtime.status === "connected";
  return (
    <NimiThemeProvider>
      <TooltipProvider>
        <div className="flex h-full min-h-0 flex-col">
          <NimiAppChrome
            metadata={{ name: "Dyad", version: metadata.version }}
            locale={locale.language.startsWith("zh") ? "zh" : "en"}
          />
          <div className="relative min-h-0 flex-1">
            {connected ? (
              <Suspense>
                <Workspace />
              </Suspense>
            ) : null}
          </div>
        </div>
      </TooltipProvider>
    </NimiThemeProvider>
  );
}

root.render(
  <StrictMode>
    <DesktopShellHost />
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    root.unmount();
  });
}
