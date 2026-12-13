"use client";

import Link from "next/link";
import { useActionState } from "react";
import { expandVerseRange, formatInstant, formatTime, formatTimeRange } from "@/app/_components/format";
import type { SectionStamp } from "@/domain/lecture-commands";
import { LANGUAGE_LABELS, languagesFor, requiredSummaryLanguage } from "@/domain/localized";
import { isOpen } from "@/domain/review";
import { type Draft, type DraftJob, type Language, type Section, TEMPLATE_MODEL } from "@/domain/types";
import { formatVerseRange } from "@/domain/verses";
import { draftWithAi, reviewLecture, type DraftActionState, type ReviewActionState } from "./actions";
import { AiDraftForm } from "./AiDraftForm";
import { summaryFields, textKey } from "./summary-fields";
import { usePlayer } from "./player";

const STATE_LABELS: Record<Section["review"]["kind"], { label: string; className: string }> = {
  awaiting_draft: { label: "Needs summary", className: "badge badge-open" },
  drafted: { label: "AI draft — not yet reviewed", className: "badge badge-open" },
  unpublished: { label: "Unpublished", className: "badge badge-open" },
  approved: { label: "Published", className: "badge badge-range" },
  rejected: { label: "Rejected", className: "badge badge-rejected" },
};

function draftOrigin(draft: Draft, transcriptName: string): string {
  const from = draft.source.kind === "notes" ? `notes from ${draft.source.by}` : transcriptName;
  return `${draft.model} from ${from} at ${formatInstant(draft.createdAt)}`;
}

export function SectionReviewCard({
  lectureId,
  lectureLanguage,
  section,
  stamp,
  job,
  aiConfigured,
  transcriptWords,
  transcriptName,
}: {
  readonly lectureId: string;
  readonly lectureLanguage: Language;
  readonly section: Section;
  readonly stamp: SectionStamp;
  readonly job: DraftJob | null;
  readonly aiConfigured: boolean;
  readonly transcriptWords: number;
  readonly transcriptName: string;
}) {
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(reviewLecture, { kind: "idle" });
  // Owned here, not by AiDraftForm: a draft refused because someone approved the section meanwhile
  // unmounts that form, and its message and the pasted notes must still show.
  const [draftState, draftAction, drafting] = useActionState<DraftActionState, FormData>(draftWithAi, { kind: "idle" });
  const player = usePlayer();
  const range = formatVerseRange(section.verses);
  const kind = section.review.kind;
  const open = isOpen(section.review);
  const { values: summary, theirs } = summaryFields(state, section);
  const headingId = `section-${section.id}`;
  const messageId = `${headingId}-message`;
  const failed = state.kind === "error" || state.kind === "conflict";
  const imported = section.review.kind === "drafted" && section.review.draft.model === TEMPLATE_MODEL;
  const badge = imported ? { label: "Imported — not yet reviewed", className: "badge badge-open" } : STATE_LABELS[kind];

  return (
    <article className="card" aria-labelledby={headingId}>
      <div className="card-header">
        <h3 id={headingId} className="card-title">
          Verses {range}
        </h3>
        <span className={badge.className}>{badge.label}</span>
      </div>
      <div className="meta-row">
        <span>{formatTimeRange(section.time)}</span>
        <span>
          {section.origin.kind === "moderator" ? `Added by ${section.origin.by}` : "Found by the verse matcher"}
        </span>
        {player.hasAudio && (
          <button type="button" className="link-button" onClick={() => player.playFrom(section.time.start)}>
            Play from {formatTime(section.time.start)}
          </button>
        )}
      </div>
      <nav className="pill-grid" aria-label={`Check the text of ${range}`}>
        {expandVerseRange(section.verses).map((v) => (
          <Link key={v.label} href={v.href} className="verse-pill" target="_blank">
            {v.label}
          </Link>
        ))}
      </nav>
      {section.review.kind === "rejected" && (
        <p className="notice notice-error">
          Rejected by {section.review.by}: {section.review.reason}
        </p>
      )}

      {open ? (
        <AiDraftForm
          lectureId={lectureId}
          section={section}
          stamp={stamp}
          job={job}
          aiConfigured={aiConfigured}
          transcriptWords={transcriptWords}
          transcriptName={transcriptName}
          state={draftState}
          action={draftAction}
          pending={drafting}
        />
      ) : (
        (draftState.kind === "error" || draftState.kind === "conflict") && (
          <div role="alert" className="notice notice-error">
            <p>{draftState.message}</p>
            {draftState.notes && (
              <details>
                <summary>Your notes</summary>
                <p className="preserve-lines">{draftState.notes}</p>
              </details>
            )}
          </div>
        )
      )}
      {section.review.kind === "drafted" && imported && (
        <p className="notice">
          <strong>Imported — not yet reviewed.</strong> {section.review.draft.source.kind === "notes" && section.review.draft.source.text}{" "}
          The summary is a fixed template filled in by {section.review.draft.source.kind === "notes" && section.review.draft.source.by} at{" "}
          {formatInstant(section.review.draft.createdAt)}. It stays private until you approve it. Check the verses against the recording first.
        </p>
      )}
      {section.review.kind === "drafted" && !imported && (
        <p className="notice">
          <strong>AI draft — not yet reviewed.</strong> Written by {draftOrigin(section.review.draft, transcriptName)}. It stays private until you
          approve it. Check it against the recording and correct it first.
        </p>
      )}

      {section.review.kind === "unpublished" && (
        <p className="notice">
          <strong>Unpublished.</strong> The text below is what {section.review.previous.by} approved at{" "}
          {formatInstant(section.review.previous.at)}. Edit it and publish again, or reject the section.
          {section.review.draft && ` The original AI draft was written by ${draftOrigin(section.review.draft, transcriptName)}.`}
        </p>
      )}

      <form action={action} className="form" aria-describedby={messageId}>
        <input type="hidden" name="lectureId" value={lectureId} />
        <input type="hidden" name="sectionId" value={section.id} />
        <input type="hidden" name="seen" value={stamp} />
        {kind !== "rejected" &&
          languagesFor(requiredSummaryLanguage(lectureLanguage)).map((lang) => (
            <div key={lang} className="field">
              <label htmlFor={`${section.id}-${lang}`} className="field-label">
                Summary in {LANGUAGE_LABELS[lang]}
                {lang !== requiredSummaryLanguage(lectureLanguage) && " (optional)"}
              </label>
              <textarea
                key={`${textKey(section)}-${lang}`}
                id={`${section.id}-${lang}`}
                name={`summary_${lang}`}
                lang={lang}
                className="input"
                defaultValue={summary[lang] ?? ""}
              />
            </div>
          ))}

        {theirs && (
          <details className="reject-details" open>
            <summary>Their saved version, for reference</summary>
            {languagesFor(lectureLanguage)
              .filter((lang) => theirs[lang])
              .map((lang) => (
                <p key={lang} lang={lang} className="preserve-lines">
                  <strong>{LANGUAGE_LABELS[lang]}:</strong> {theirs[lang]}
                </p>
              ))}
          </details>
        )}

        <p id={messageId} role={failed ? "alert" : "status"} className={state.kind === "idle" ? "field-error" : failed ? "notice notice-error" : "notice"}>
          {state.kind === "idle" ? null : state.message}
        </p>

        <div className="button-row">
          {open && (
            <button type="submit" name="intent" value="approve" className="button" disabled={pending}>
              Approve and publish
            </button>
          )}
          {kind === "approved" && (
            <>
              <button type="submit" name="intent" value="approve" className="button" disabled={pending}>
                Save changes
              </button>
              <button type="submit" name="intent" value="reopen" className="button button-secondary" disabled={pending}>
                Unpublish
              </button>
            </>
          )}
          {kind === "rejected" && (
            <button type="submit" name="intent" value="reopen" className="button button-secondary" disabled={pending}>
              Reopen
            </button>
          )}
        </div>

        {open && (
          <details className="reject-details">
            <summary>Reject this section</summary>
            <div className="field">
              <label htmlFor={`${section.id}-reason`} className="field-label">
                Why is it wrong?
              </label>
              <textarea id={`${section.id}-reason`} name="reason" className="input" maxLength={500} />
            </div>
            <button type="submit" name="intent" value="reject" className="button button-danger" disabled={pending}>
              Reject
            </button>
          </details>
        )}
      </form>
    </article>
  );
}
