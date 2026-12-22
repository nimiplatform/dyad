import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  isSnapshotRevoked,
  resolveDesktopViewKey,
  subscribeNimiSlotChange,
  useNimiDesktopSnapshot,
} from "@/nimi/runtime";
import type { LanguageModelProvider } from "@/ipc/types";

export function useLanguageModelProviders() {
  const snapshot = useNimiDesktopSnapshot();
  const queryClient = useQueryClient();
  const scope =
    !isSnapshotRevoked(snapshot) && snapshot.runtime.status === "connected"
      ? snapshot.runtime.scope
      : null;
  const viewKey = resolveDesktopViewKey(snapshot, undefined, scope);

  useEffect(
    () =>
      subscribeNimiSlotChange((slotId) => {
        if (slotId !== "main") return;
        void queryClient.invalidateQueries({
          queryKey: ["dyad-model-availability"],
        });
      }),
    [queryClient],
  );

  const query = useQuery({
    queryKey: ["dyad-model-availability", viewKey],
    enabled: !!scope,
    staleTime: 0,
    queryFn: async () => {
      if (!scope) throw new Error("Connect to Nimi Home.");
      const config = await scope.client.aiConfig.get({ slotId: "main" });
      scope.signal.throwIfAborted();
      return config.effectiveSelections.some(
        (s) => s.capabilityContract === "text.generate" && s.state === "ready",
      );
    },
  });
  return {
    ...query,
    data: [] as LanguageModelProvider[],
    isLoading: query.isLoading,
    isAnyProviderSetup: () => query.data === true,
    isProviderSetup: (id: string) => id === "nimi" && query.data === true,
  };
}
