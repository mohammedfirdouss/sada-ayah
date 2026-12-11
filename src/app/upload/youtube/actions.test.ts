import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { lectureId } from "@/domain/types";
import { getDefaultStore } from "@/store";
import { RedirectSignal, revalidated, signInAs, staffEnv } from "@/test/next-mocks";
import { addYouTubeLecture, lookUpYouTube, type YouTubeLectureInput } from "./actions";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).cacheMock);
vi.mock("@/store/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/db")>()),
  getDefaultClient: async () => (await import("@/test/next-mocks")).testClient(),
}));

const ID = "dQw4w9WgXcQ";
const input: YouTubeLectureInput = {
  url: `https://youtu.be/${ID}`,
  title: "Ep 02a {Q2vs186-187}",
  speaker: "Malam Sani",
  language: "ha",
  recordedOn: "2026-03-02",
  durationSec: 3600,
};

const fetchMock = vi.fn<typeof fetch>();
const answer = (status: number, body: unknown = {}) =>
  fetchMock.mockResolvedValue(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

async function redirectOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("expected a redirect");
}

beforeAll(() => {
  for (const [k, v] of Object.entries(staffEnv)) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", fetchMock);
});
beforeEach(() => {
  signInAs(null);
  fetchMock.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("lookUpYouTube", () => {
  it("prefills a cleaned, capped title and the channel from oEmbed, asking YouTube only by video id", async () => {
    signInAs("Musa");
    answer(200, {
      title: `  Ep 02a‮ {Q2vs186-187}\n<script>alert(1)</script>${"x".repeat(400)}`,
      author_name: "Tafsir\u0000 Channel",
      author_url: "https://www.youtube.com/@tafsir",
    });
    const res = await lookUpYouTube(`https://www.youtube.com/watch?v=${ID}&list=PL1&evil=1`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.title.startsWith("Ep 02a {Q2vs186-187} <script>alert(1)</script>")).toBe(true);
    expect(Array.from(res.title).length).toBeLessThanOrEqual(200);
    expect(res.channelName).toBe("Tafsir Channel");
    const requested = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requested.origin + requested.pathname).toBe("https://www.youtube.com/oembed");
    expect(requested.searchParams.get("url")).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it("refuses links that are not YouTube videos without calling YouTube", async () => {
    signInAs("Musa");
    for (const url of ["https://vimeo.com/123", `https://www.youtube.com/shorts/${ID}`, "hello"]) {
      expect(await lookUpYouTube(url)).toMatchObject({ ok: false, message: expect.stringMatching(/Paste a YouTube link/) });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says why YouTube refused, and lets staff type the title when YouTube does not answer", async () => {
    signInAs("Musa");
    answer(404);
    expect(await lookUpYouTube(input.url)).toMatchObject({ ok: false, message: expect.stringMatching(/no public video/) });
    answer(401);
    expect(await lookUpYouTube(input.url)).toMatchObject({ ok: false, message: expect.stringMatching(/private/) });
    answer(200, "not json");
    expect(await lookUpYouTube(input.url)).toMatchObject({ ok: true, title: "", channelName: null });
    fetchMock.mockRejectedValue(new TypeError("network down"));
    expect(await lookUpYouTube(input.url)).toMatchObject({ ok: true, title: "", note: expect.stringMatching(/did not answer/) });
  });

  it("sends signed-out and review-only staff to sign in", async () => {
    expect(await redirectOf(lookUpYouTube(input.url))).toBe("/signin?next=%2Fupload%3Ffrom%3Dyoutube&need=upload");
    signInAs("Amina");
    expect(await redirectOf(addYouTubeLecture(input))).toBe("/signin?next=%2Fupload%3Ffrom%3Dyoutube&need=upload");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("addYouTubeLecture", () => {
  it("creates one unreviewed lecture per video, crediting the channel YouTube names", async () => {
    signInAs("Judge");
    answer(200, { title: "T", author_name: "Tafsir Channel", author_url: "https://www.youtube.com/@tafsir" });
    const id = lectureId(`yt_${ID}`);
    expect(await redirectOf(addYouTubeLecture(input))).toBe(`/review/${id}`);
    expect(await redirectOf(addYouTubeLecture({ ...input, url: `https://www.youtube.com/live/${ID}` }))).toBe(`/review/${id}`);
    expect((await addYouTubeLecture({ ...input, title: "Changed" })).errors).toEqual({
      url: `That video was already added as “${input.title}”.`,
    });
    expect(revalidated).toContain("/review");

    const stored = await (await getDefaultStore()).getLecture(id);
    expect(stored?.version).toBe(1);
    expect(stored?.lecture).toMatchObject({
      title: input.title,
      media: { kind: "youtube", videoId: ID, channel: { name: "Tafsir Channel", url: "https://www.youtube.com/@tafsir" } },
      durationSec: 3600,
      sample: false,
      sections: [],
    });
    expect(await (await getDefaultStore()).isLecturePublished(id)).toBe(false);
  });

  it("caps a prefilled emoji title so the form accepts it", async () => {
    signInAs("Musa");
    answer(200, { title: "Tafsir 🌙".repeat(40), author_name: "C", author_url: "https://www.youtube.com/@c" });
    const res = await lookUpYouTube(input.url);
    if (!res.ok) throw new Error(res.message);
    expect(res.title.length).toBeLessThanOrEqual(200);
    expect(res.title.endsWith("\ud83c")).toBe(false);
    const other = "emojiTitle1";
    expect(await redirectOf(addYouTubeLecture({ ...input, url: `https://youtu.be/${other}`, title: res.title }))).toBe(
      "/upload?uploaded=1"
    );
  });

  it("keeps a channel link only when it is a YouTube channel page", async () => {
    signInAs("Judge");
    answer(200, { title: "T", author_name: "Bad", author_url: "javascript:alert(1)" });
    const other = "abcdefghijk";
    await redirectOf(addYouTubeLecture({ ...input, url: `https://youtu.be/${other}` }));
    const stored = await (await getDefaultStore()).getLecture(lectureId(`yt_${other}`));
    expect(stored?.lecture.media).toEqual({ kind: "youtube", videoId: other, channel: null });
  });

  it("returns field errors for a bad link, a refused video and missing details", async () => {
    signInAs("Musa");
    const bad = await addYouTubeLecture({ ...input, url: "https://example.com", title: " ", language: "fr", durationSec: 0 });
    expect(Object.keys(bad.errors).sort()).toEqual(["durationSec", "language", "title", "url"]);
    answer(401);
    expect((await addYouTubeLecture(input)).errors).toEqual({ url: expect.stringMatching(/private/) });
  });
});
