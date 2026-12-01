import type { ModelSelection, UserSettings } from "@/lib/schemas";
import { normalizeModelSelection } from "./model_effort";

/** New chats use Dyad's native tool loop, including imports from older backends. */
export async function initialChatExecution(
  modelSelection?: ModelSelection,
  _settings?: UserSettings,
) {
  return {
    modelSelection: modelSelection
      ? await normalizeModelSelection(modelSelection)
      : undefined,
    executionBackend: "dyad" as const,
  };
}
