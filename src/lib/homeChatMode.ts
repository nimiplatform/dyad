import {
  getEffectiveDefaultChatMode,
  type ChatMode,
  type UserSettings,
} from "./schemas";
import { getFreeProCompatibleChatMode } from "./freeProModel";

export function getHomeDefaultChatMode(settings: UserSettings): ChatMode {
  const effectiveDefault = getEffectiveDefaultChatMode(settings);
  return getFreeProCompatibleChatMode(settings.selectedModel, effectiveDefault);
}
