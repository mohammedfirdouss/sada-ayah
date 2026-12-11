import type { Metadata } from "next";
import Link from "next/link";
import { COPY, HOW_IT_WORKS } from "@/app/_components/copy";
import { Disclosure } from "@/app/_components/Disclosure";
import { arabicNumber } from "@/app/_components/format";

export const metadata: Metadata = { title: `${COPY.mosques.title} · Sada Ayah` };

const JOBS = [
  { href: "/upload", action: COPY.actions.upload, text: COPY.mosques.uploadText },
  { href: "/review", action: COPY.actions.review, text: COPY.mosques.reviewText },
] as const;

export default function MosquesPage() {
  return (
    <>
      <header className="hero">
        <span className="rub">Staff</span>
        <h1>{COPY.mosques.title}</h1>
        <p>{COPY.mosques.lead}</p>
      </header>

      <div className="jobs">
        {JOBS.map((job) => (
          <section key={job.href} className="job leaf">
            <p>{job.text}</p>
            <Link className="btn" href={job.href}>
              {job.action}
            </Link>
          </section>
        ))}
      </div>
      <p className="meta-row">{COPY.mosques.staffOnly}</p>

      <Disclosure title={COPY.mosques.howItWorks} level={2} meta="4 steps">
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
