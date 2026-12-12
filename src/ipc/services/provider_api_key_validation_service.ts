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
  if (result.status === 401 || result.status === 403) {
    throw new DyadError(
      "Dyad rejected this API key. Check the key in your Dyad Pro account.",
      DyadErrorKind.Auth,
    );
  }
  if (!result.ok) {
    throw new DyadError(
      "Dyad could not verify the subscription. Try again later.",
      DyadErrorKind.External,
    );
  }
  const status = SubscriptionStatusSchema.safeParse(await result.json());
  if (!status.success) {
    throw new DyadError(
      "Dyad returned an incomplete subscription status. Try again later.",
      DyadErrorKind.External,
    );
  }
  return { ok: true };
}
