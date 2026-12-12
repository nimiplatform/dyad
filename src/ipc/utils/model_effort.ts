import type {
  LargeLanguageModel,
  ModelSelection,
  UserSettings,
} from "@/lib/schemas";
import { getModelPreferenceKey } from "@/lib/modelEffort";
import { nimiTextSelection } from "@/shared/execution_backend";

export async function resolveModelSelection({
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
  return resolveModelSelection({
    model: nimiTextSelection,
    preferredEffortLevel:
      settings.modelEffortPreferences?.[
        getModelPreferenceKey(nimiTextSelection)
      ],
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
