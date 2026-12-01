import { createNimiLocalAppRuntimeScenarioJobClient } from "@nimiplatform/sdk/app";
import {
  observeRuntimeImageGenerate,
  observeRuntimeSpeechTranscribe,
} from "@nimiplatform/kit/features/generation/runtime";
import { requireDyadProAccount } from "@/ipc/services/user_budget_service";
import { captureNimiSession } from "./nimi-session";

export async function generateDyadImage(prompt: string, caller?: AbortSignal) {
  const { services, signal: lifetime } = captureNimiSession();
  const signal = caller ? AbortSignal.any([caller, lifetime]) : lifetime;
  await requireDyadProAccount(signal);
  const { job } = await services.ai.scenarioJobs.submit({
    type: "image-generate",
    prompt,
    negativePrompt: "",
    size: "",
    aspectRatio: "",
    quality: "",
    style: "",
    referenceImages: [],
    referenceImageArtifactId: "",
    mask: "",
    responseFormat: "",
  });
  const result = await observeRuntimeImageGenerate({
    runtime: { ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai) },
    jobId: job.jobId,
    signal,
    cancelSignal: signal,
    abortReason: "Dyad image generation cancelled",
  });
  if (!result.ok) throw result.error;
  const artifact = result.output.artifacts[0];
  if (!artifact?.artifactId)
    throw new Error("Nimi returned no image artifact.");
  const file = await services.ai.artifacts.read(artifact.artifactId);
  signal.throwIfAborted();
  const ext = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/webp", "webp"],
    ["image/gif", "gif"],
  ]).get(file.mimeType);
  if (!ext)
    throw new Error(`Dyad cannot save an image of type ${file.mimeType}.`);
  return { bytes: Buffer.from(file.bytes), ext, signal };
}

export async function transcribeDyadRecording(audio: Uint8Array) {
  const { services, signal } = captureNimiSession();
  await requireDyadProAccount(signal);
  const { job } = await services.ai.scenarioJobs.submit({
    type: "speech-transcribe",
    mimeType: "audio/wav",
    language: "",
    prompt: "",
    responseFormat: "",
    audioSource: { type: "bytes", bytes: audio },
  });
  const result = await observeRuntimeSpeechTranscribe({
    runtime: { ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai) },
    jobId: job.jobId,
    signal,
    cancelSignal: signal,
    abortReason: "Dyad recording cancelled",
  });
  if (!result.ok) throw result.error;
  signal.throwIfAborted();
  return result.output.text;
}
