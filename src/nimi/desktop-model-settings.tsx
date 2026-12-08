import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DyadModelSettings } from "./model-settings";
import { subscribeNimiSlotChange } from "./runtime";

export function DesktopModelSettings({
  variant = "compact",
}: {
  variant?: "compact" | "all";
} = {}) {
  const cache = useQueryClient();
  useEffect(
    () =>
      subscribeNimiSlotChange(() => {
        void cache.invalidateQueries({
          queryKey: ["dyad-model-availability"],
        });
      }),
    [cache],
  );
  return <DyadModelSettings variant={variant} />;
}
