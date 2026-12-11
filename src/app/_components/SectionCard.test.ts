import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AudioId, LectureMedia, PublishedSection, YouTubeVideoId } from "@/domain/types";
import { lectureId, seconds, sectionId } from "@/domain/types";
import { keyToOrdinal, verseKey, verseRange } from "@/domain/verses";
import { SectionCard } from "./SectionCard";

const ID = "dQw4w9WgXcQ" as YouTubeVideoId;

function render(media: LectureMedia): string {
  const ordinal = keyToOrdinal(verseKey(2, 186));
  const section: PublishedSection = {
    lectureId: lectureId(`yt_${ID}`),
    lectureTitle: "Ep 02a {Q2vs186-187}",
    speaker: "Malam Sani",
    language: "ha",
    recordedOn: "2026-03-01",
    sample: false,
    sectionId: sectionId("sec-1"),
    verses: verseRange(ordinal, ordinal),
    media,
    time: { start: seconds(65), end: seconds(130) },
    summary: { en: "Allah is near." },
    approvedAt: "2026-12-11T10:00:00Z",
  };
  return renderToStaticMarkup(createElement(SectionCard, { section, n: 1 }));
}

describe("SectionCard media", () => {
  it("shows a YouTube clip as a thumbnail button, with no player until pressed, credited to the channel", () => {
    const html = render({
      kind: "youtube",
      videoId: ID,
      channel: { name: "Tafsir <b>Channel</b>", url: "https://www.youtube.com/@tafsir" },
    });
    expect(html).not.toContain("<iframe");
    expect(html).toContain(`src="https://i.ytimg.com/vi/${ID}/mqdefault.jpg"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(/Play from (<!-- -->)?1:05/);
    expect(html).toContain('href="https://www.youtube.com/@tafsir"');
    expect(html).toContain("Tafsir &lt;b&gt;Channel&lt;/b&gt;");
    expect(html).toContain(`href="https://www.youtube.com/watch?v=${ID}&amp;t=65s"`);
  });

  it("still links to the video when YouTube named no channel", () => {
    const html = render({ kind: "youtube", videoId: ID, channel: null });
    expect(html).not.toContain("Video by");
    expect(html).toContain(">Watch on YouTube</a>");
  });

  it("cuts uploaded audio by the section's times and shows no clip for a sample", () => {
    const audioId = "0b8f6a52-6f9e-4c1d-9a51-3f1f2a0c7e11" as AudioId;
    expect(render({ kind: "audio", audioId })).toContain(`src="/api/audio/${audioId}#t=65,130"`);
    const none = render({ kind: "none" });
    expect(none).not.toContain("<audio");
    expect(none).not.toContain("yt-");
  });
});
