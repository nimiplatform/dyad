/// <reference types="vite/client" />
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { NimiThemeProvider, TooltipProvider } from "@nimiplatform/kit/ui";
import { NimiAppChrome } from "@nimiplatform/kit/ui/app-chrome";
import metadata from "../../package.json";
import { initNimiDesktopShell, useNimiDesktopSnapshot } from "./runtime";

initNimiDesktopShell();

const Workspace = lazy(() => import("../renderer"));
const root = createRoot(document.getElementById("root")!);
const language = navigator.language.startsWith("zh") ? "zh" : "en";

function DesktopShellHost() {
  const snapshot = useNimiDesktopSnapshot();
  const connected = snapshot.runtime.status === "connected";
  return (
    <NimiThemeProvider>
      <TooltipProvider>
        <div className="flex h-full min-h-0 flex-col">
          <NimiAppChrome
            metadata={{ name: "Dyad", version: metadata.version }}
            locale={language}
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
