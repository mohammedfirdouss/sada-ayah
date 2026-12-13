import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/auth/session";
import { can } from "@/auth/staff";
import { LANGUAGE_LABELS } from "@/domain/localized";
import { getDefaultStore, type ReviewQueueItem } from "@/store";

export const metadata: Metadata = { title: "Review queue · Sada Ayah" };

function status(item: ReviewQueueItem): string {
  const { open, approved, rejected } = item.counts;
  if (open + approved + rejected === 0) {
    return item.transcription === "failed" ? "Speech-to-text failed. Add sections by hand" : "Needs sections";
  }
  return `${open} to review · ${approved} published · ${rejected} rejected`;
}

async function Queue() {
  const staff = await requireStaff("review", "/review");
  const items = await (await getDefaultStore()).reviewQueue(50);
  return (
    <>
      <div className="toolbar">
        <span className="meta-row">Signed in as {staff.name}.</span>
        <div className="button-row">
          {can(staff, "upload") && (
            <Link href="/upload" className="button button-secondary">
              Upload a lecture
            </Link>
          )}
          <Link href="/review/import" className="button button-secondary">
            Import from YouTube
          </Link>
        </div>
      </div>
      <section className="section-block" aria-labelledby="queue-heading">
        <h2 id="queue-heading" className="section-heading">
          Needs review ({items.length})
        </h2>
        {items.length === 0 ? (
          <p className="empty-state">Nothing is waiting for review.</p>
        ) : (
          <div className="card-list">
            {items.map((item) => (
              <article key={item.id} className="card card-link">
                <div className="card-header">
                  <h3 className="card-title">
                    <Link href={`/review/${item.id}`} className="card-title-link">
                      {item.title}
                    </Link>
                  </h3>
                  {item.sample && <span className="badge badge-sample">Sample</span>}
                </div>
                <div className="meta-row">
                  <span>{item.speaker}</span>
                  <span>{LANGUAGE_LABELS[item.language]}</span>
                  <span>Recorded {item.recordedOn}</span>
                </div>
                <p className="meta-row">{status(item)}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default function ReviewQueuePage() {
  return (
    <>
      <header className="hero hero-roomy">
        <h1>Review queue</h1>
        <p>Lectures that still need sections or moderator decisions, oldest upload first.</p>
      </header>
      <Suspense fallback={<p className="loading-note">Loading the queue…</p>}>
        <Queue />
      </Suspense>
    </>
  );
}
