import { afterEach, describe, expect, it, vi } from "vitest";
import { validateProviderApiKey } from "./provider_api_key_validation_service";
import { DyadErrorKind } from "@/errors/dyad_error";

afterEach(() => vi.unstubAllGlobals());

describe("Dyad subscription validation", () => {
  it.each(["google", "openrouter"] as const)(
    "delegates %s credentials to Home without a network call",
    async (provider) => {
      const request = vi.fn();
      vi.stubGlobal("fetch", request);
      await expect(
        validateProviderApiKey({ provider, apiKey: "fixture" }),
      ).rejects.toMatchObject({ kind: DyadErrorKind.Precondition });
      expect(request).not.toHaveBeenCalled();
    },
  );
  it("validates the subscription without sending a model prompt", async () => {
    const request = vi
      .fn()
      .mockResolvedValue(
        Response.json({ alert: null, effectiveAt: null, actionUrl: null }),
      );
    vi.stubGlobal("fetch", request);
    await expect(
      validateProviderApiKey({ provider: "auto", apiKey: "fixture" }),
    ).resolves.toEqual({ ok: true });
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://academy.dyad.sh/api/desktop/subscription-status");
    expect(init.headers.Authorization).toBe("Bearer fixture");
    expect(init.body).toBeUndefined();
    expect(init.redirect).toBe("error");
  });
  it.each([401, 403])(
    "rejects an unsuccessful membership check (%i)",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(null, { status })),
      );
      await expect(
        validateProviderApiKey({ provider: "auto", apiKey: "fixture" }),
      ).rejects.toMatchObject({ kind: DyadErrorKind.Auth });
    },
  );
  it("keeps a temporary outage distinct from a rejected key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 503 })),
    );
    await expect(
      validateProviderApiKey({ provider: "auto", apiKey: "fixture" }),
    ).rejects.toMatchObject({ kind: DyadErrorKind.External });
  });
  it("rejects an unrelated successful JSON response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ text: "a model response" })),
    );
    await expect(
      validateProviderApiKey({ provider: "auto", apiKey: "fixture" }),
    ).rejects.toThrow();
  });
});
