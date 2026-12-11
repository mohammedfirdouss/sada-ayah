import { describe, expect, it } from "vitest";
import { seconds } from "./types";
import { parseYouTubeUrl, youtubeEmbedUrl, youtubeThumbnailUrl, youtubeWatchUrl } from "./youtube";

const ID = "dQw4w9WgXcQ";

describe("parseYouTubeUrl", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc&t=10`,
    `youtu.be/${ID}/`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/live/${ID}?si=xyz`,
    `  https://YOUTU.BE/${ID}  `,
  ])("reads the video id from %s", (url) => {
    expect(parseYouTubeUrl(url)).toBe(ID);
  });

  it.each([
    "",
    "not a url",
    `https://www.youtube.com/watch?v=${ID}x`,
    `https://www.youtube.com/watch?v=${ID.slice(1)}`,
    "https://www.youtube.com/watch?v=dQw4w9WgX$Q",
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}/extra`,
    `https://youtu.be/${ID}/extra`,
    `https://www.youtube.com/playlist?list=PL${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/watch?v=${ID}`,
    `https://user@www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com:8443/watch?v=${ID}`,
    `javascript:alert(1)//youtu.be/${ID}`,
    `ftp://youtu.be/${ID}`,
    `https://youtu.be/${ID}${"a".repeat(600)}`,
  ])("refuses %s", (url) => {
    expect(parseYouTubeUrl(url)).toBeNull();
  });
});

describe("YouTube URLs built from an id", () => {
  const id = parseYouTubeUrl(`https://youtu.be/${ID}`)!;

  it("embeds from the nocookie domain between the section's times", () => {
    const url = new URL(youtubeEmbedUrl(id, { start: seconds(65.7), end: seconds(130.2) }));
    expect(url.origin).toBe("https://www.youtube-nocookie.com");
    expect(url.pathname).toBe(`/embed/${ID}`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ start: "65", end: "131", autoplay: "1" });
  });

  it("links to the video at the section start", () => {
    expect(youtubeWatchUrl(id, 65.7)).toBe(`https://www.youtube.com/watch?v=${ID}&t=65s`);
    expect(youtubeWatchUrl(id)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it("serves the thumbnail from i.ytimg.com", () => {
    expect(youtubeThumbnailUrl(id)).toBe(`https://i.ytimg.com/vi/${ID}/mqdefault.jpg`);
  });
});
