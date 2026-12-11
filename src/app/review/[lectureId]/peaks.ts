/** Loudness (RMS) per 1/PEAKS_PER_SECOND of audio. Four hours is 288k floats, about 1 MB. */
export const PEAKS_PER_SECOND = 20;

export function emptyPeaks(durationSec: number): Float32Array {
  return new Float32Array(Math.max(1, Math.ceil(durationSec * PEAKS_PER_SECOND)));
}

/**
 * Folds decoded samples that start `offsetSec` into the recording, one RMS per bin. A bin split
 * across two chunks keeps the louder half. Samples past the last bin are dropped.
 */
export function foldPeaks(peaks: Float32Array, samples: Float32Array, sampleRate: number, offsetSec: number): void {
  const binsPerSample = PEAKS_PER_SECOND / sampleRate;
  const first = offsetSec * PEAKS_PER_SECOND;
  let bin = Math.floor(first);
  let sum = 0;
  let count = 0;
  const flush = () => {
    if (count > 0 && bin < peaks.length) peaks[bin] = Math.max(peaks[bin], Math.sqrt(sum / count));
  };
  for (let i = 0; i < samples.length; i++) {
    const at = Math.floor(first + i * binsPerSample);
    if (at !== bin) {
      flush();
      if (at >= peaks.length) return;
      bin = at;
      sum = 0;
      count = 0;
    }
    sum += samples[i] * samples[i];
    count++;
  }
  flush();
}

/** The loudest bin in each of `bars` equal slices of [from, to) seconds, scaled so the loudest bin overall is 1. */
export function barHeights(peaks: Float32Array, from: number, to: number, bars: number): Float32Array {
  const out = new Float32Array(Math.max(0, bars));
  let loudest = 0;
  for (const p of peaks) if (p > loudest) loudest = p;
  if (loudest === 0 || bars <= 0 || to <= from) return out;
  const span = (to - from) / bars;
  for (let b = 0; b < bars; b++) {
    const lo = Math.max(0, Math.floor((from + b * span) * PEAKS_PER_SECOND));
    const hi = Math.min(peaks.length, Math.max(lo + 1, Math.floor((from + (b + 1) * span) * PEAKS_PER_SECOND)));
    let max = 0;
    for (let i = lo; i < hi; i++) if (peaks[i] > max) max = peaks[i];
    out[b] = max / loudest;
  }
  return out;
}

/**
 * Cuts a byte stream into fixed-size chunks, each tagged with its offset, so a long MP3 can be
 * decoded a few megabytes at a time instead of all at once.
 */
export function chunker(chunkBytes: number) {
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let offset = 0;
  const take = (size: number) => {
    const chunk = new Uint8Array(size);
    let filled = 0;
    while (filled < size) {
      const head = pending[0];
      const n = Math.min(head.length, size - filled);
      chunk.set(head.subarray(0, n), filled);
      filled += n;
      if (n === head.length) pending.shift();
      else pending[0] = head.subarray(n);
    }
    pendingBytes -= size;
    const out = { offset, bytes: chunk };
    offset += size;
    return out;
  };
  return {
    push(piece: Uint8Array): { offset: number; bytes: Uint8Array }[] {
      pending.push(piece);
      pendingBytes += piece.length;
      const out = [];
      while (pendingBytes >= chunkBytes) out.push(take(chunkBytes));
      return out;
    },
    flush(): { offset: number; bytes: Uint8Array } | null {
      if (pendingBytes === 0) return null;
      const last = take(pendingBytes);
      pending = [];
      return last;
    },
  };
}
