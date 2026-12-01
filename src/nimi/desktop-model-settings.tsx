import { useQueryClient } from "@tanstack/react-query";
import { DyadModelSettings } from "./model-settings";

export function DesktopModelSettings() {
  const cache = useQueryClient();
  return (
    <DyadModelSettings
      onClose={() =>
        void cache.invalidateQueries({ queryKey: ["dyad-model-availability"] })
      }
    />
  );
}
