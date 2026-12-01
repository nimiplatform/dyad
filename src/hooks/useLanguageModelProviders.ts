import { useQuery } from "@tanstack/react-query";
import { useNimiAppSession } from "@nimiplatform/kit/auth/app";
import type { LanguageModelProvider } from "@/ipc/types";

export function useLanguageModelProviders() {
  const { snapshot } = useNimiAppSession();
  const scope =
    snapshot.runtime.status === "connected" ? snapshot.runtime.scope : null;
  const query = useQuery({
    queryKey: ["dyad-model-availability", scope?.viewKey],
    enabled: !!scope,
    staleTime: 0,
    queryFn: async () => {
      if (!scope) throw new Error("Connect to Nimi Home.");
      const config = await scope.client.aiConfig.get();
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
