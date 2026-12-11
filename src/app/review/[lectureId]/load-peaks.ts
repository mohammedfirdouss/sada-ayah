import { byteRanges, emptyPeaks, foldPeaks, rangeTotal } from "./peaks";

/** One stored audio part: about two minutes of 128 kbps MP3, a few MB once decoded at DECODE_RATE. */
const CHUNK_BYTES = 2 * 1024 * 1024;
/** Formats other than MP3 cannot be decoded in pieces, so above this they get the plain time bar. */
const WHOLE_FILE_MAX_BYTES = 40 * 1024 * 1024;
/** Plenty for a waveform, and a sixth of the memory of decoding at 48 kHz. */
const DECODE_RATE = 8000;

async function fetchRange(url: string, start: number, end: number, signal: AbortSignal) {
  const response = await fetch(url, { signal, headers: { Range: `bytes=${start}-${end}` } });
  if (response.status !== 206) throw new Error(`Audio range request failed: ${response.status}`);
  return {
    bytes: await response.arrayBuffer(),
    total: rangeTotal(response.headers.get("content-range")),
    mime: response.headers.get("content-type") ?? "",
  };
}

/**
 * Fetches the recording in byte ranges and folds it into peaks. MP3 (most uploads) is decoded one
 * range at a time, so a 200 MB file never sits in memory as PCM; `onProgress` gets the partial
 * peaks to draw. A range is placed at its byte offset's share of the duration, exact for constant bitrate.
 */
export async function loadPeaks(
  url: string,
  durationSec: number,
  signal: AbortSignal,
  onProgress: (peaks: Float32Array, fraction: number) => void
): Promise<Float32Array> {
  const first = await fetchRange(url, 0, CHUNK_BYTES - 1, signal);
  const total = first.total;
  if (!total) throw new Error("Audio size unknown");
  const ranges = byteRanges(total, CHUNK_BYTES);
  const context = new OfflineAudioContext(1, 1, DECODE_RATE);
  const peaks = emptyPeaks(durationSec);
  const fold = (buffer: AudioBuffer, offsetSec: number) => {
    for (let c = 0; c < buffer.numberOfChannels; c++) foldPeaks(peaks, buffer.getChannelData(c), buffer.sampleRate, offsetSec);
  };
  const bytesOf = (start: number, end: number) =>
    start === 0 ? Promise.resolve(first.bytes) : fetchRange(url, start, end, signal).then((r) => r.bytes);

  if (first.mime !== "audio/mpeg") {
    if (total > WHOLE_FILE_MAX_BYTES) throw new Error("Recording too large to decode whole");
    const whole = new Uint8Array(total);
    for (const { start, end } of ranges) whole.set(new Uint8Array(await bytesOf(start, end)), start);
    fold(await context.decodeAudioData(whole.buffer), 0);
    return peaks;
  }

  let decoded = 0;
  for (const { start, end } of ranges) {
    const bytes = await bytesOf(start, end);
    try {
      fold(await context.decodeAudioData(bytes), (start / total) * durationSec);
      decoded++;
    } catch (error) {
      if (start === 0) throw error;
    }
    onProgress(peaks, (end + 1) / total);
  }
  if (decoded === 0) throw new Error("No audio could be decoded");
  return peaks;
}
