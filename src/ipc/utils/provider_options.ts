import type { ModelSelection, SmartContextMode } from "../../lib/schemas";
import type { CodebaseFile } from "../../utils/codebase";
import type { VersionedFiles } from "./versioned_codebase_context";
export interface MentionedAppCodebase {
  appName: string;
  files: CodebaseFile[];
}

export interface GetProviderOptionsParams {
  dyadAppId: number;
  dyadRequestId?: string;
  dyadDisableFiles?: boolean;
  smartContextMode?: SmartContextMode;
  files: CodebaseFile[];
  versionedFiles?: VersionedFiles;
  mentionedAppsCodebases: MentionedAppCodebase[];
  builtinProviderId: string | undefined;
  reasoningEffortProviderId?: string;
  modelSelection: ModelSelection;
}

// Execution controls and credentials are captured by Nimi AIConfig.
export function getProviderOptions(
  _params: GetProviderOptionsParams,
): Record<string, never> {
  return {};
}

export const DYAD_INTERNAL_REQUEST_ID_HEADER =
  "x-dyad-internal-request-id" as const;

export interface GetAiHeadersParams {
  builtinProviderId: string | undefined;
  dyadRequestId?: string;
}

/**
 * Returns request-scoped AI headers used by provider wrappers and diagnostics.
 * Provider-specific headers (e.g. beta flags) can also be added here.
 */
export function getAiHeaders(
  _params: GetAiHeadersParams,
): Record<string, string> | undefined {
  return undefined;
}
