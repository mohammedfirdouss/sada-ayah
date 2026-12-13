import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { can } from "@/auth/staff";
import { latestToday } from "./dates";
import { UploadForm } from "./UploadForm";
import { YouTubeForm } from "./youtube/YouTubeForm";

export const metadata: Metadata = { title: "Upload a lecture · Sada Ayah" };

/** One page, two sources: a recording file, or the scholar's own YouTube video. */
const SOURCES = [
  { key: "file", href: "/upload", label: "Upload a file" },
  { key: "youtube", href: "/upload?from=youtube", label: "Paste a YouTube link" },
] as const;

async function UploadPanel({ searchParams }: PageProps<"/upload">) {
  const params = await searchParams;
  const source = params.from === "youtube" ? "youtube" : "file";
  const staff = await requireStaff("upload", source === "youtube" ? "/upload?from=youtube" : "/upload");
  const uploaded = params.uploaded === "1";
  return (
    <>
      <p className="meta-row staff-meta">
        <span>Signed in as {staff.name}.</span>
        {can(staff, "review") && <Link href="/review">Review queue</Link>}
      </p>
      <nav className="lang-tabs source-tabs" aria-label="Where the lecture is">
        {SOURCES.map((s) => (
          <Link key={s.key} href={s.href} aria-current={s.key === source ? "page" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>
      {uploaded && (
        <p className="notice" role="status">
          Thank you. The lecture is uploaded and a moderator will review it before anything is public.
          {params.transcript === "failed" && " The transcript could not be read, so a moderator will place the verses by hand."}
        </p>
      )}
      {source === "youtube" ? <YouTubeForm today={latestToday()} /> : <UploadForm today={latestToday()} />}
    </>
  );
}

export default function UploadPage(props: PageProps<"/upload">) {
  return (
    <>
      <header className="hero">
        <span className="rub">Staff</span>
        <h1>Upload a lecture</h1>
        <p>
          Add tonight&apos;s lecture as a recording or a YouTube link. Nothing is public until a moderator
          approves each explanation.
        </p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading…</p>}>
        <UploadPanel {...props} />
      </Suspense>
    </>
  );
}
