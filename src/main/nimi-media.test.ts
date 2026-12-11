import { beforeEach, expect, it, vi } from "vitest";
import { generateDyadImage, transcribeDyadRecording } from "./nimi-media";

const { capture, requirePro, observeImage, observeSpeech } = vi.hoisted(() => ({
  capture: vi.fn(),
  requirePro: vi.fn(),
  observeImage: vi.fn(),
  observeSpeech: vi.fn(),
}));

vi.mock("./nimi-session", () => ({ captureNimiSession: capture }));
vi.mock("@/ipc/services/user_budget_service", () => ({
  requireDyadProAccount: requirePro,
}));
vi.mock("@nimiplatform/kit/features/generation/runtime", () => ({
  observeRuntimeImageGenerate: observeImage,
  observeRuntimeSpeechTranscribe: observeSpeech,
}));

let lifetime: AbortController;
let submit: ReturnType<typeof vi.fn>;
let upload: ReturnType<typeof vi.fn>;
let read: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  lifetime = new AbortController();
  requirePro.mockResolvedValue(undefined);
  submit = vi.fn().mockResolvedValue({ job: { jobId: "job-1" } });
  upload = vi.fn().mockResolvedValue({ artifactId: "audio-art-1" });
  read = vi.fn().mockResolvedValue({
    mimeType: "image/png",
    bytes: new Uint8Array([1, 2, 3]),
  });
  capture.mockReturnValue({
    signal: lifetime.signal,
    services: {
      ai: {
        scenarioJobs: {
          submit,
          get: vi.fn(),
          subscribe: vi.fn(),
          cancel: vi.fn(),
        },
        artifacts: { uploadStream: upload, read },
      },
    },
  });
});

it("submits image generation to the image slot and reads the produced artifact", async () => {
  observeImage.mockResolvedValue({
    ok: true,
    output: { artifacts: [{ artifactId: "img-art-1" }] },
  });
  const result = await generateDyadImage("a blue teacup");
  expect(submit).toHaveBeenCalledWith(
    {
      type: "image-generate",
      prompt: "a blue teacup",
      negativePrompt: "",
      size: "",
      aspectRatio: "",
      quality: "",
      style: "",
    },
    { selection: { slotId: "image" } },
  );
  expect(read).toHaveBeenCalledWith("img-art-1");
  expect(result.ext).toBe("png");
  expect(Array.from(result.bytes)).toEqual([1, 2, 3]);
});

it("uploads audio bytes as an artifact and submits speech transcription to the transcribe slot", async () => {
  observeSpeech.mockResolvedValue({
    ok: true,
    output: { text: "build a counter app" },
  });
  const wav = new Uint8Array([82, 73, 70, 70]);
  const text = await transcribeDyadRecording(wav);
  expect(upload).toHaveBeenCalledWith({ mimeType: "audio/wav", body: wav, signal: lifetime.signal });
  expect(submit).toHaveBeenCalledWith(
    {
      type: "speech-transcribe",
      mimeType: "audio/wav",
      language: "",
      prompt: "",
      responseFormat: "",
      inputs: [
        {
          role: "source",
          ref: { artifactId: "audio-art-1" },
          mediaKind: "audio",
        },
      ],
    },
    { selection: { slotId: "transcribe" } },
  );
  expect(text).toBe("build a counter app");
});
