import { useState } from "react";
import { AppModelConfigSurface } from "@nimiplatform/kit/features/model-config";
import { useNimiAppSession } from "@nimiplatform/kit/auth/app";

export function DyadModelSettings({ onClose }: { onClose?: () => void } = {}) {
  const { snapshot } = useNimiAppSession();
  const [open, setOpen] = useState(false);
  const language = navigator.language.startsWith("zh") ? "zh" : "en";
  const label = language === "zh" ? "模型设置" : "Model settings";
  return (
    <>
      <button
        type="button"
        disabled={snapshot.runtime.status !== "connected"}
        className="rounded-md border px-3 py-1 text-sm"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open && (
        <section
          role="region"
          aria-label={label}
          className="fixed inset-x-4 top-[8vh] z-40 mx-auto max-h-[84dvh] w-[min(52rem,94vw)] overflow-auto rounded-xl border bg-background p-5 text-foreground shadow-lg"
        >
          <header className="mb-4 flex items-center justify-between">
            <h2>{label}</h2>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onClose?.();
              }}
            >
              {language === "zh" ? "完成" : "Done"}
            </button>
          </header>
          {open && snapshot.runtime.status === "connected" && (
            <AppModelConfigSurface
              scope={snapshot.runtime.scope}
              appId="io.github.nimiplatform.dyad"
              language={language}
              capabilityContracts={[
                "text.generate",
                "text.embed",
                "image.generate",
                "audio.transcribe",
              ]}
              contentLayer="dialog"
            />
          )}
        </section>
      )}
    </>
  );
}
