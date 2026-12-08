import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "@/routes/root";
import { DesktopModelSettings } from "@/nimi/desktop-model-settings";

interface ProviderSettingsParams {
  provider: string;
}

export const providerSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/providers/$provider",
  params: {
    parse: (params: { provider: string }): ProviderSettingsParams => ({
      provider: params.provider,
    }),
  },
  component: function ProviderSettingsRouteComponent() {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <DesktopModelSettings variant="all" />
      </div>
    );
  },
});
