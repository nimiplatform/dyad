import { useState } from "react";
import {
  ArrowUp,
  KeyRound,
  Trash2,
  Clipboard,
  Eye,
  EyeOff,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AzureConfiguration } from "./AzureConfiguration";
import { VertexConfiguration } from "./VertexConfiguration";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { UserSettings } from "@/lib/schemas";
import { showError } from "@/lib/toast";

const maskUserApiKey = (key: string | undefined): string => {
  if (!key) return "Not Set";
  if (key.length < 12) return "••••••••";
  return key.slice(0, 4) + "••••••••" + key.slice(-4);
};

interface ApiKeyConfigurationProps {
  provider: string;
  providerDisplayName: string;
  settings: UserSettings | null | undefined;
  isSaving: boolean;
  isTesting: boolean;
  saveError: string | null;
  testSuccessMessage: string | null;
  apiKeyInput: string;
  onApiKeyInputChange: (value: string) => void;
  onSaveKey: (value: string) => Promise<void>;
  onTestKey?: (value: string) => Promise<void>;
  onDeleteKey: () => Promise<void>;
  updateSettings: (settings: Partial<UserSettings>) => Promise<UserSettings>;
  highlightPasteButton?: boolean;
  onDismissPasteHighlight?: () => void;
}

export function ApiKeyConfiguration({
  provider,
  providerDisplayName,
  settings,
  isSaving,
  isTesting,
  saveError,
  testSuccessMessage,
  apiKeyInput,
  onApiKeyInputChange,
  onSaveKey,
  onTestKey,
  onDeleteKey,
  updateSettings,
  highlightPasteButton = false,
  onDismissPasteHighlight,
}: ApiKeyConfigurationProps) {
  const [showUserApiKey, setShowUserApiKey] = useState(false);
  const [prevProvider, setPrevProvider] = useState(provider);

  // Render-phase state update: synchronously reset key visibility when switching providers.
  if (provider !== prevProvider) {
    setPrevProvider(provider);
    setShowUserApiKey(false);
  }

  const handleSave = async (value: string) => {
    await onSaveKey(value);
    setShowUserApiKey(false);
  };

  if (provider === "azure") {
    return (
      <AzureConfiguration settings={settings} updateSettings={updateSettings} />
    );
  }
  // Special handling for Google Vertex AI which uses service account credentials
  if (provider === "vertex") {
    return <VertexConfiguration />;
  }

  const userApiKey = settings?.providerSettings?.[provider]?.apiKey?.value;

  const isValidUserKey =
    !!userApiKey &&
    !userApiKey.startsWith("Invalid Key") &&
    userApiKey !== "Not Set";
  const isMutatingKey = isSaving || isTesting;

  return (
    <Accordion
      multiple
      className="w-full space-y-4"
      defaultValue={["settings-key"]}
    >
      <AccordionItem
        value="settings-key"
        className="border rounded-lg px-4 bg-(--background-lightest)"
      >
        <AccordionTrigger className="text-lg font-medium hover:no-underline cursor-pointer">
          API Key from Settings
        </AccordionTrigger>
        <AccordionContent className="pt-4 ">
          {isValidUserKey && (
            <Alert variant="default" className="mb-4">
              <KeyRound className="h-4 w-4" />
              <AlertTitle className="flex justify-between items-center">
                <span>Current Key (Settings)</span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={onDeleteKey}
                  disabled={isMutatingKey}
                  className="flex items-center gap-1 h-7 px-2"
                >
                  <Trash2 className="h-4 w-4" />
                  {isSaving ? "Deleting..." : "Delete"}
                </Button>
              </AlertTitle>
              <AlertDescription>
                <div className="flex items-center justify-between gap-2 w-full">
                  <p className="font-mono text-sm break-all mr-2">
                    {showUserApiKey ? userApiKey : maskUserApiKey(userApiKey)}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      showUserApiKey ? "Hide API key" : "Show API key"
                    }
                    onClick={() => setShowUserApiKey((prev) => !prev)}
                    className="text-muted-foreground hover:text-foreground shrink-0"
                  >
                    {showUserApiKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <label
              htmlFor="apiKeyInput"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              {isValidUserKey ? "Update" : "Set"} {providerDisplayName} API Key
            </label>
            <div className="flex items-start space-x-2">
              <Input
                id="apiKeyInput"
                value={apiKeyInput}
                onChange={(e) => onApiKeyInputChange(e.target.value)}
                placeholder={`Enter new ${providerDisplayName} API Key here`}
                className={`flex-grow ${saveError ? "border-red-500" : ""}`}
              />
              <Popover
                open={highlightPasteButton}
                onOpenChange={(open) => {
                  if (!open) {
                    onDismissPasteHighlight?.();
                  }
                }}
              >
                <PopoverTrigger
                  render={
                    <Button
                      onClick={async () => {
                        let text = "";
                        try {
                          text = await navigator.clipboard.readText();
                        } catch (error) {
                          showError("Failed to paste from clipboard");
                          console.error(
                            "Failed to paste from clipboard",
                            error,
                          );
                          return;
                        }

                        if (text) {
                          await handleSave(text);
                        }
                      }}
                      disabled={isMutatingKey}
                      variant={apiKeyInput ? "outline" : "default"}
                      className={
                        highlightPasteButton
                          ? "ring-4 ring-primary/60 shadow-lg shadow-primary/30"
                          : undefined
                      }
                      title="Paste from clipboard and save"
                    >
                      <Clipboard className="h-4 w-4" />
                      Paste & Save
                    </Button>
                  }
                />
                <PopoverContent
                  side="bottom"
                  align="center"
                  className="w-fit py-2 px-3 bg-background text-primary shadow-lg ring-1 ring-primary/40"
                >
                  <div className="text-sm font-semibold flex items-center gap-1">
                    <ArrowUp /> Copied your API key? Click to paste & save it
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                onClick={() => handleSave(apiKeyInput)}
                disabled={isMutatingKey || !apiKeyInput}
                variant={apiKeyInput ? "default" : "outline"}
              >
                {isSaving ? "Saving..." : "Save Key"}
              </Button>
              {onTestKey && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onTestKey(apiKeyInput || userApiKey || "")}
                  disabled={isMutatingKey || (!apiKeyInput && !userApiKey)}
                >
                  {isTesting ? "Testing..." : "Test Key"}
                </Button>
              )}
            </div>
            {saveError && <p className="text-xs text-red-600">{saveError}</p>}
            {testSuccessMessage && (
              <p className="text-xs text-green-600 dark:text-green-400">
                {testSuccessMessage}
              </p>
            )}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
