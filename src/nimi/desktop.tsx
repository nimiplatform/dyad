/// <reference types="vite/client" />
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { NimiThemeProvider, TooltipProvider } from "@nimiplatform/kit/ui";
import { NimiAppChrome } from "@nimiplatform/kit/ui/app-chrome";
import {
  NimiAppAccessGate,
  NimiAppSessionProvider,
} from "@nimiplatform/kit/auth/app";
import { createDesktopNimiAppSession } from "@nimiplatform/kit/auth/app/desktop";
import { installNimiShellRuntimeBridge } from "@nimiplatform/kit/shell/renderer/bridge";
import metadata from "../../package.json";

installNimiShellRuntimeBridge();
const session = createDesktopNimiAppSession();
const Workspace = lazy(() => import("../renderer"));
const root = createRoot(document.getElementById("root")!);
const language = navigator.language.startsWith("zh") ? "zh" : "en";
root.render(
  <StrictMode>
    <NimiThemeProvider accentPack="nimi-accent">
      <TooltipProvider>
        <NimiAppSessionProvider session={session}>
          <div className="flex h-full min-h-0 flex-col">
            <NimiAppChrome
              metadata={{ name: "Dyad", version: metadata.version }}
              locale={language}
            />
            <div className="relative min-h-0 flex-1">
              <NimiAppAccessGate title="Dyad" language={language}>
                {() => (
                  <Suspense>
                    <Workspace />
                  </Suspense>
                )}
              </NimiAppAccessGate>
            </div>
          </div>
        </NimiAppSessionProvider>
      </TooltipProvider>
    </NimiThemeProvider>
  </StrictMode>,
);
void session.start();
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    session.dispose();
    root.unmount();
  });
