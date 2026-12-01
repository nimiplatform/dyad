import { DesktopModelSettings } from "@/nimi/desktop-model-settings";
import { ChatModeSelector } from "./ChatModeSelector";

export function ChatInputControls() {
  return (
    <div className="flex items-center">
      <ChatModeSelector />
      <div className="w-1.5"></div>
      <DesktopModelSettings />
    </div>
  );
}
