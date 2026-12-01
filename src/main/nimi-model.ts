import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
} from "@ai-sdk/provider";
import { createNimiLocalAppVercelLanguageModel } from "@nimiplatform/sdk-adapter-vercel-ai";
import { captureNimiSession } from "./nimi-session";

export async function createDyadTextModel(): Promise<
  LanguageModelV4 & { readonly supportsPdf: boolean }
> {
  const { services, signal } = captureNimiSession();
  const config = await services.aiConfig.get({ includeRecords: true });
  signal.throwIfAborted();
  if (!config.record)
    throw new Error(
      "Open Model settings and configure text generation for Dyad.",
    );
  const selection = config.effectiveSelections.find(
    (s) => s.capabilityContract === "text.generate",
  );
  if (selection?.state !== "ready") throw new Error("Choose an available text generation model in Dyad Model settings.");
  const resource = selection.resource;
  const supportsPdf =
    (resource?.oneofKind === "cloud"
      ? resource.cloud.target.supportedFeatures.includes("input.pdf")
      : resource?.oneofKind === "local"
        ? resource.local.configuredFeatures.includes("input.pdf")
        : resource?.oneofKind === "external" &&
          resource.external.target.supportedFeatures.includes("input.pdf"));
  const adapter = createNimiLocalAppVercelLanguageModel({
    ai: services.ai,
    configuration: {
      configRef: config.record.configRef,
      expectedRevision: config.revision,
      ...(resource?.oneofKind === "local" && selection?.localLoadoutRevision
        ? {
            expectedLocalLoadoutRef: resource.local.loadoutRef,
            expectedLocalLoadoutRevision: selection.localLoadoutRevision,
          }
        : {}),
    },
  });
  function forTurn(
    options: LanguageModelV4CallOptions,
  ): LanguageModelV4CallOptions {
    signal.throwIfAborted();
    if ((options.tools?.length ?? 0) > 64) {
      throw new Error(
        "This turn exceeds Nimi’s 64-tool limit. Disable unused MCP tools and try again.",
      );
    }
    return {
      ...options,
      abortSignal: options.abortSignal
        ? AbortSignal.any([options.abortSignal, signal])
        : signal,
    };
  }
  return {
    ...adapter,
    supportsPdf,
    doGenerate: (options) => adapter.doGenerate(forTurn(options)),
    doStream: (options) => adapter.doStream(forTurn(options)),
  };
}
