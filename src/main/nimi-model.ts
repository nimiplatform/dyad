import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
} from "@ai-sdk/provider";
import { createNimiLocalAppVercelLanguageModel } from "@nimiplatform/sdk-adapter-vercel-ai";
import { captureNimiSession } from "./nimi-session";

export const DYAD_TEXT_SLOT_ID = "main";

export async function createDyadTextModel(): Promise<
  LanguageModelV4 & { readonly supportsPdf: boolean }
> {
  const { services, signal } = captureNimiSession();
  const config = await services.aiConfig.get({
    slotId: DYAD_TEXT_SLOT_ID,
    includeRecords: true,
  });
  signal.throwIfAborted();
  const selection = config.effectiveSelections.find(
    (s) => s.capabilityContract === "text.generate",
  );
  if (selection?.state !== "ready") {
    throw new Error(
      "Choose an available text generation model using the Nimi side button.",
    );
  }
  const resource = selection.resource;
  const supportsPdf =
    resource?.oneofKind === "cloud"
      ? resource.cloud.target.supportedFeatures.includes("input.pdf")
      : resource?.oneofKind === "local"
        ? resource.local.configuredFeatures.includes("input.pdf")
        : resource?.oneofKind === "external" &&
          resource.external.target.supportedFeatures.includes("input.pdf");
  const expectedRevision = config.record?.revision || config.revision;
  const hasCommittedRevision =
    Boolean(config.record) &&
    typeof expectedRevision === "string" &&
    /^[1-9][0-9]*$/u.test(expectedRevision);
  const adapter = createNimiLocalAppVercelLanguageModel({
    ai: services.ai,
    slotId: DYAD_TEXT_SLOT_ID,
    ...(hasCommittedRevision
      ? {
          selection: {
            expectedRevision,
            ...(resource?.oneofKind === "local" && selection.localLoadoutRevision
              ? {
                  expectedLocalLoadoutRef: resource.local.loadoutRef,
                  expectedLocalLoadoutRevision: selection.localLoadoutRevision,
                }
              : {}),
          },
        }
      : {}),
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
