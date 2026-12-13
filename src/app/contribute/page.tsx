import type { Metadata } from "next";
import Link from "next/link";
import { COPY, HOW_IT_WORKS } from "@/app/_components/copy";
import { Disclosure } from "@/app/_components/Disclosure";
import { arabicNumber } from "@/app/_components/format";

export const metadata: Metadata = { title: `${COPY.contribute.title} · Sada Ayah` };

const WAYS = [
  {
    title: COPY.contribute.uploadTitle,
    text: COPY.contribute.uploadText,
    link: { href: "/upload", label: COPY.actions.uploadAudio },
  },
  {
    title: COPY.contribute.youtubeTitle,
    text: COPY.contribute.youtubeText,
    link: { href: "/upload?from=youtube", label: COPY.actions.pasteYouTube },
  },
  { title: COPY.contribute.noRecordingTitle, text: COPY.contribute.noRecordingText, link: null },
] as const;

export default function ContributePage() {
  return (
    <>
      <header className="hero">
        <span className="rub">{COPY.contribute.forWho}</span>
        <h1>{COPY.contribute.title}</h1>
        <p>{COPY.contribute.lead}</p>
      </header>

      <section aria-labelledby="ways-heading" className="section-block">
        <h2 id="ways-heading" className="section-heading">
          {COPY.contribute.waysHeading}
        </h2>
        <ol className="jobs">
          {WAYS.map((way) => (
            <li key={way.title} className="job leaf">
              <h3>{way.title}</h3>
              <p>{way.text}</p>
              {way.link && (
                <Link className="btn" href={way.link.href}>
                  {way.link.label}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </section>
      <p className="meta-row">{COPY.contribute.access}</p>
      <p className="meta-row">
        {COPY.contribute.moderators} <Link href="/review">{COPY.actions.review}</Link>
      </p>

      <Disclosure title={COPY.contribute.howItWorks} level={2} meta="4 steps">
        <ol className="steps">
          {HOW_IT_WORKS.map((step, i) => (
            <li key={step.title}>
              <span className="num" lang="ar" aria-hidden="true">
                {arabicNumber(i + 1)}
              </span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </Disclosure>
    </>
  );
}
