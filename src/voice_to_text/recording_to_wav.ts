// Decode Chromium's WebM/Opus microphone capture at 16 kHz. Five minutes
// of mono PCM fits the transcription request's existing ten-MiB limit.
export async function recordingToWav(blob: Blob): Promise<ArrayBuffer> {
  const context = new OfflineAudioContext(1, 1, 16_000);
  const audio = await context.decodeAudioData(await blob.arrayBuffer());
  const wav = new ArrayBuffer(44 + audio.length * 2);
  const view = new DataView(wav);
  const bytes = new Uint8Array(wav);
  const tag = (offset: number, text: string) =>
    bytes.set(new TextEncoder().encode(text), offset);
  tag(0, "RIFF");
  view.setUint32(4, wav.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, audio.length * 2, true);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i),
  );
  for (let i = 0; i < audio.length; ++i) {
    const sample = Math.max(
      -1,
      Math.min(
        1,
        channels.reduce((sum, data) => sum + data[i], 0) / channels.length,
      ),
    );
    view.setInt16(
      44 + 2 * i,
      Math.round(sample * (sample < 0 ? 32768 : 32767)),
      true,
    );
  }
  return wav;
}
