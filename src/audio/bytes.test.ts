import { describe, expect, it } from "vitest";
import { MAX_RESPONSE_BYTES, parseAudioId, parseRangeHeader, partsForRange, sniffAudioMime } from "./bytes";

describe("parseRangeHeader", () => {
  const total = 1000;
  it.each([
    [null, { kind: "full" }],
    ["items=0-1", { kind: "full" }],
    ["bytes=5-2", { kind: "full" }],
    ["bytes=0-99", { kind: "partial", range: { start: 0, end: 99 } }],
    ["bytes=900-", { kind: "partial", range: { start: 900, end: 999 } }],
    ["bytes=990-5000", { kind: "partial", range: { start: 990, end: 999 } }],
    ["bytes=-100", { kind: "partial", range: { start: 900, end: 999 } }],
    ["bytes=-5000", { kind: "partial", range: { start: 0, end: 999 } }],
    ["bytes=0-9, 20-29", { kind: "partial", range: { start: 0, end: 9 } }],
    ["bytes=1000-", { kind: "unsatisfiable" }],
    ["bytes=-0", { kind: "unsatisfiable" }],
  ])("%s", (header, decision) => {
    expect(parseRangeHeader(header, total)).toEqual(decision);
  });

  it("caps open-ended and long ranges at MAX_RESPONSE_BYTES", () => {
    const big = 100 * 1024 * 1024;
    expect(parseRangeHeader("bytes=0-", big)).toEqual({
      kind: "partial",
      range: { start: 0, end: MAX_RESPONSE_BYTES - 1 },
    });
    expect(parseRangeHeader(`bytes=10-${big - 1}`, big)).toEqual({
      kind: "partial",
      range: { start: 10, end: 10 + MAX_RESPONSE_BYTES - 1 },
    });
  });
});

describe("partsForRange", () => {
  it("maps a byte range onto part-relative slices", () => {
    expect(partsForRange({ start: 5, end: 25 }, 10)).toEqual([
      { seq: 0, from: 5, to: 9 },
      { seq: 1, from: 0, to: 9 },
      { seq: 2, from: 0, to: 5 },
    ]);
    expect(partsForRange({ start: 10, end: 10 }, 10)).toEqual([{ seq: 1, from: 0, to: 0 }]);
  });
});

describe("sniffAudioMime", () => {
  const head = (...bytes: number[]) => {
    const out = new Uint8Array(16);
    out.set(bytes);
    return out;
  };
  const text = (s: string, at = 0) => head(...new Array(at).fill(0), ...[...s].map((c) => c.charCodeAt(0)));

  it("recognises common lecture formats from magic bytes", () => {
    expect(sniffAudioMime(text("ID3"))).toBe("audio/mpeg");
    expect(sniffAudioMime(head(0xff, 0xfb, 0x90))).toBe("audio/mpeg");
    expect(sniffAudioMime(head(0xff, 0xf1, 0x50))).toBe("audio/aac");
    expect(sniffAudioMime(text("ftypM4A ", 4))).toBe("audio/mp4");
    expect(sniffAudioMime(text("OggS"))).toBe("audio/ogg");
    expect(sniffAudioMime(text("RIFF\0\0\0\0WAVE"))).toBe("audio/wav");
    expect(sniffAudioMime(head(0x1a, 0x45, 0xdf, 0xa3))).toBe("audio/webm");
  });

  it("refuses anything else, including HTML", () => {
    expect(sniffAudioMime(text("<!doctype html>"))).toBeNull();
    expect(sniffAudioMime(new Uint8Array(4))).toBeNull();
  });
});

it("accepts only UUID audio ids", () => {
  expect(parseAudioId("0d6f3c1e-8a7b-4c1d-9e2f-3a4b5c6d7e8f")).not.toBeNull();
  expect(parseAudioId("../etc/passwd")).toBeNull();
});
