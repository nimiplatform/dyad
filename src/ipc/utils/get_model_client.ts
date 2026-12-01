import type { LanguageModel } from "ai";
import type {
  LargeLanguageModel,
  ModelSelection,
  UserSettings,
} from "@/lib/schemas";
import { DyadError, DyadErrorKind } from "@/errors/dyad_error";
import { createDyadTextModel } from "@/main/nimi-model";
import type { AutoModelCandidates } from "../services/auto_model_candidates";
import type { ExternalModelAdmission } from "../services/external_model_admission";
import {
  findInvalidProviderApiKeyCharacter,
  formatInvalidProviderApiKeyMessage,
  normalizeProviderApiKeyInput,
} from "@/lib/providerApiKey";

export { setModelClientFetchForTesting } from "./test_fetch_override";

export interface ModelClient {
  model: LanguageModel;
  supportsPdf?: boolean;
  builtinProviderId?: string;
  reasoningEffortProviderId?: string;
  getRuntimeModel?: () => ModelSelection;
}
export interface ModelClientResult {
  modelClient: ModelClient;
  runtimeModel: LargeLanguageModel;
  isEngineEnabled?: boolean;
  isSmartContextEnabled?: boolean;
}
export function modelClientSupportsPdfInput(client: ModelClient) {
  return client.supportsPdf === true;
}
export async function getModelClient(
  _model: LargeLanguageModel,
  _settings: UserSettings,
  _selection?: ModelSelection,
  _context?: {
    chatId: number;
    autoModelCandidates?: AutoModelCandidates;
    externalModelAdmission?: ExternalModelAdmission;
  },
): Promise<ModelClientResult> {
  const model = await createDyadTextModel();
  return {
    modelClient: { model, supportsPdf: model.supportsPdf },
    runtimeModel: { name: "text.generate", provider: "nimi" },
  };
}

export function getProviderApiKeyForRequest(
  value: string | null | undefined,
  providerDisplayName: string,
): string | undefined {
  const normalizedValue = normalizeProviderApiKeyInput(value);
  if (!normalizedValue) {
    return undefined;
  }
  const invalidCharacter = findInvalidProviderApiKeyCharacter(normalizedValue);
  if (invalidCharacter) {
    throw new DyadError(
      formatInvalidProviderApiKeyMessage(providerDisplayName, invalidCharacter),
      DyadErrorKind.Validation,
    );
  }
  return normalizedValue;
}
