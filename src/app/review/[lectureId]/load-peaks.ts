import { chunker, emptyPeaks, foldPeaks } from "./peaks";

/** About two minutes of 128 kbps MP3; each decoded chunk is a few MB at DECODE_RATE. */
const CHUNK_BYTES = 2 * 1024 * 1024;
/** Formats other than MP3 cannot be decoded in pieces, so above this they get the plain time bar. */
const WHOLE_FILE_MAX_BYTES = 40 * 1024 * 1024;
/** Plenty for a waveform, and a sixth of the memory of decoding at 48 kHz. */
const DECODE_RATE = 8000;

/**
 * Fetches the recording and folds it into peaks. MP3 (most uploads) is decoded chunk by chunk as it
 * streams in, so a 200 MB file never sits in memory as PCM; `onProgress` gets the partial peaks to draw.
 * A chunk is placed at its byte offset's share of the duration, which is exact for constant bitrate.
 */
export async function loadPeaks(
  url: string,
  durationSec: number,
  signal: AbortSignal,
  onProgress: (peaks: Float32Array, fraction: number) => void
): Promise<Float32Array> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Audio fetch failed: ${response.status}`);
  const total = Number(response.headers.get("content-length"));
  const mime = response.headers.get("content-type") ?? "";
  const context = new OfflineAudioContext(1, 1, DECODE_RATE);
  const peaks = emptyPeaks(durationSec);
  const fold = (buffer: AudioBuffer, offsetSec: number) => {
    for (let c = 0; c < buffer.numberOfChannels; c++) foldPeaks(peaks, buffer.getChannelData(c), buffer.sampleRate, offsetSec);
  };

  if (mime !== "audio/mpeg" || !Number.isFinite(total) || total <= 0) {
    if (!(total <= WHOLE_FILE_MAX_BYTES)) {
      await response.body.cancel();
      throw new Error("Recording too large to decode whole");
    }
    fold(await context.decodeAudioData(await response.arrayBuffer()), 0);
    return peaks;
  }

  const reader = response.body.getReader();
  const cut = chunker(CHUNK_BYTES);
  let decoded = 0;
  const decode = async ({ offset, bytes }: { offset: number; bytes: Uint8Array }) => {
    try {
      fold(await context.decodeAudioData(bytes.buffer as ArrayBuffer), (offset / total) * durationSec);
      decoded++;
    } catch (error) {
      if (offset === 0) throw error;
    }
    onProgress(peaks, Math.min(1, (offset + bytes.length) / total));
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const chunk of cut.push(value)) await decode(chunk);
  }
  const last = cut.flush();
  if (last) await decode(last);
  if (decoded === 0) throw new Error("No audio could be decoded");
  return peaks;
}
