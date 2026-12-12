import type { ModelSelection } from "@/lib/schemas";
import { nimiTextSelection } from "./execution_backend";

export const INFERENCE_SOURCES = [
  "nimi",
  "subscription",
  "pro",
  "api-key",
  "local",
] as const;
export type InferenceSource = (typeof INFERENCE_SOURCES)[number];

export function getInferenceSource(
  model: Pick<ModelSelection, "provider" | "connection">,
  isEngineEnabled: boolean,
): InferenceSource {
  if (model.provider === nimiTextSelection.provider) return "nimi";
  if (model.connection === "subscription") return "subscription";
  if (["ollama", "lmstudio"].includes(model.provider)) return "local";
  if (model.connection === "pro" || isEngineEnabled) return "pro";
  return "api-key";
}
