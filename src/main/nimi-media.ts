import {
  isNimiError,
  isNimiRuntimeScenarioJobTerminalStatus,
} from "@nimiplatform/sdk";
import { ScenarioJobSubmissionOutcome } from "@nimiplatform/sdk/runtime/wire-types";
import { DyadError, DyadErrorKind } from "@/errors/dyad_error";
import { createNimiLocalAppRuntimeScenarioJobClient } from "@nimiplatform/sdk/app";
import {
  observeRuntimeImageGenerate,
  observeRuntimeSpeechTranscribe,
} from "@nimiplatform/kit/features/generation/runtime";
import { requireDyadProAccount } from "@/ipc/services/user_budget_service";
import { captureNimiSession } from "./nimi-session";

const IMAGE_SLOT_ID = "image";
const TRANSCRIBE_SLOT_ID = "transcribe";

export class ImageGenerationInterruptedError extends DyadError {
  constructor(cause: unknown, stage: "generation" | "delivery") {
    const message =
      stage === "generation"
        ? "Dyad could not confirm whether the image was generated."
        : "The image was generated, but Dyad could not save it to the project.";
    super(
      `${message} Check the result and any charges before requesting another image.`,
      DyadErrorKind.External,
      { cause },
    );
  }
}

export async function generateDyadImage(
  prompt: string,
  caller?: AbortSignal,
  source: "user" | "agent-tool" = "user",
) {
  const { services, signal: lifetime } = captureNimiSession();
  const signal = caller ? AbortSignal.any([caller, lifetime]) : lifetime;
  await requireDyadProAccount(signal);
  signal.throwIfAborted();
  const slotSelection = { slotId: IMAGE_SLOT_ID } as const;
  let rejected = false;
  let completed = false;
  try {
    const { job } = await services.ai.scenarioJobs.submit(
      {
        type: "image-generate",
        prompt,
        negativePrompt: "",
        size: "",
        aspectRatio: "",
        quality: "",
        style: "",
      },
      { selection: slotSelection },
    );
    const result = await observeRuntimeImageGenerate({
      runtime: {
        ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai, {
          selection: slotSelection,
        }),
      },
      jobId: job.jobId,
      signal,
      cancelSignal: signal,
      abortReason: "Dyad image generation cancelled",
      onObservation: ({ job }) => {
        // A queued job can still dispatch. Only a terminal observation proves rejection.
        if (job && isNimiRuntimeScenarioJobTerminalStatus(job.status)) {
          rejected =
            job.submissionOutcome === ScenarioJobSubmissionOutcome.REJECTED ||
            job.submissionOutcome ===
              ScenarioJobSubmissionOutcome.NOT_DISPATCHED;
        }
      },
    });
    if (!result.ok) throw result.error;
    completed = true;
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
  } catch (error) {
    // The standalone image UI already waits for a new user action on failure.
    if (
      source === "user" ||
      caller?.aborted ||
      rejected ||
      (!completed &&
        isNimiError(error) &&
        error.interruption?.resubmitDisposition === "caller-may-resubmit")
    ) {
      throw error;
    }
    throw new ImageGenerationInterruptedError(
      error,
      completed ? "delivery" : "generation",
    );
  }
}

export async function transcribeDyadRecording(audio: Uint8Array) {
  const { services, signal } = captureNimiSession();
  await requireDyadProAccount(signal);
  const { artifactId } = await services.ai.artifacts.uploadStream({
    mimeType: "audio/wav",
    body: audio,
    signal,
  });
  signal.throwIfAborted();
  const slotSelection = { slotId: TRANSCRIBE_SLOT_ID } as const;
  const { job } = await services.ai.scenarioJobs.submit(
    {
      type: "speech-transcribe",
      mimeType: "audio/wav",
      language: "",
      prompt: "",
      responseFormat: "",
      inputs: [{ role: "source", ref: { artifactId }, mediaKind: "audio" }],
    },
    { selection: slotSelection },
  );
  const result = await observeRuntimeSpeechTranscribe({
    runtime: {
      ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai, {
        selection: slotSelection,
      }),
    },
    jobId: job.jobId,
    signal,
    cancelSignal: signal,
    abortReason: "Dyad recording cancelled",
  });
  if (!result.ok) throw result.error;
  signal.throwIfAborted();
  return result.output.text;
}
