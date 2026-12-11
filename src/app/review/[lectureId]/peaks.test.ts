import { describe, expect, it } from "vitest";
import { PEAKS_PER_SECOND, barHeights, byteRanges, emptyPeaks, foldPeaks, rangeTotal } from "./peaks";

describe("foldPeaks", () => {
  it("stores each bin's RMS, placed by the chunk's offset", () => {
    const peaks = emptyPeaks(1);
    expect(peaks.length).toBe(PEAKS_PER_SECOND);
    const rate = 100;
    const samples = new Float32Array(rate / 2).fill(0.1);
    samples.fill(-0.5, 0, 5);
    foldPeaks(peaks, samples, rate, 0.5);
    expect(peaks[PEAKS_PER_SECOND / 2 - 1]).toBe(0);
    expect(peaks[PEAKS_PER_SECOND / 2]).toBeCloseTo(0.5);
    expect(peaks[PEAKS_PER_SECOND / 2 + 1]).toBeCloseTo(0.1);
    expect(peaks[PEAKS_PER_SECOND - 1]).toBeCloseTo(0.1);
  });

  it("keeps the louder value when two chunks share a bin", () => {
    const peaks = emptyPeaks(1);
    foldPeaks(peaks, new Float32Array(5).fill(0.2), 100, 0);
    foldPeaks(peaks, new Float32Array(5).fill(0.1), 100, 0);
    expect(peaks[0]).toBeCloseTo(0.2);
  });

  it("drops samples past the end of the recording", () => {
    const peaks = emptyPeaks(1);
    foldPeaks(peaks, new Float32Array(1000).fill(1), 100, 0.9);
    expect(Array.from(peaks.slice(0, 18)).every((p) => p === 0)).toBe(true);
    expect(peaks[19]).toBe(1);
  });
});

describe("barHeights", () => {
  const peaks = emptyPeaks(10);
  peaks[0] = 0.5;
  peaks[100] = 1;
  peaks[150] = 0.25;

  it("downsamples many bins to few bars by their maximum, scaled to the loudest bin", () => {
    expect(Array.from(barHeights(peaks, 0, 10, 2))).toEqual([0.5, 1]);
  });

  it("repeats a bin when the view is narrower than the bins", () => {
    expect(Array.from(barHeights(peaks, 5, 5.1, 4))).toEqual([1, 1, 0, 0]);
  });

  it("is flat for silence or an empty view", () => {
    expect(Array.from(barHeights(emptyPeaks(10), 0, 10, 3))).toEqual([0, 0, 0]);
    expect(barHeights(peaks, 4, 4, 3).every((h) => h === 0)).toBe(true);
  });
});

describe("byteRanges", () => {
  it("covers the file in fixed ranges, the last one short", () => {
    expect(byteRanges(10, 4)).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
      { start: 8, end: 9 },
    ]);
    expect(byteRanges(0, 4)).toEqual([]);
  });
});

it("rangeTotal reads the size from Content-Range", () => {
  expect(rangeTotal("bytes 0-2097151/105184905")).toBe(105184905);
  expect(rangeTotal("bytes */99")).toBe(99);
  expect(rangeTotal(null)).toBeNull();
});
