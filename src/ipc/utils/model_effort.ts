import type {
  LargeLanguageModel,
  ModelSelection,
  UserSettings,
} from "@/lib/schemas";
import { getModelPreferenceKey } from "@/lib/modelEffort";
import { modelForChatBackend, nimiTextSelection } from "@/shared/execution_backend";

export async function resolveModelSelection({
  model,
  preferredEffortLevel,
}: {
  model: LargeLanguageModel;
  preferredEffortLevel?: string | null;
}): Promise<ModelSelection> {
  return {
    ...nimiTextSelection,
    effortLevel: preferredEffortLevel ?? "default",
  };
}

export async function resolveDefaultModelSelection(
  settings: UserSettings,
): Promise<ModelSelection> {
  const selectedModel = modelForChatBackend(undefined, settings);
  return resolveModelSelection({
    model: selectedModel,
    preferredEffortLevel:
      settings.modelEffortPreferences?.[getModelPreferenceKey(selectedModel)],
  });
}

export async function normalizeModelSelection(
  selection: ModelSelection,
): Promise<ModelSelection> {
  return resolveModelSelection({
    model: selection,
    preferredEffortLevel: selection.effortLevel,
  });
}
