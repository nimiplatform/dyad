import { DyadError, DyadErrorKind } from "@/errors/dyad_error";
import { SubscriptionStatusSchema } from "../types/system";
import type { ValidateProviderApiKeyInput } from "../types/settings";

// Dyad Pro is a business subscription. Testing a model vendor's key belongs
// to the connector owner in Home and must never dispatch a paid model probe.
export async function validateProviderApiKey({
  provider,
  apiKey,
}: ValidateProviderApiKeyInput): Promise<{ ok: true }> {
  if (provider !== "auto")
    throw new DyadError(
      "Manage model connections in Nimi Home.",
      DyadErrorKind.Precondition,
    );
  const result = await fetch(
    "https://academy.dyad.sh/api/desktop/subscription-status",
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!result.ok)
    throw new DyadError(
      `Dyad subscription check failed (HTTP ${result.status}).`,
      DyadErrorKind.Auth,
    );
  SubscriptionStatusSchema.parse(await result.json());
  return { ok: true };
}
