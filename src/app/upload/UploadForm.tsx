"use client";

import { useRef, useState, useTransition } from "react";
import { LANGUAGE_LABELS, LANGUAGES } from "@/domain/localized";
import type { UploadPlan } from "@/audio/store";
import { MAX_TRANSCRIPT_BYTES } from "@/pipeline/scribe";
import { beginUpload, finishUpload, type UploadErrors, type UploadInput } from "./actions";
import { sendAudio, UploadError } from "./send-audio";

type Field = keyof UploadErrors;

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

export function UploadForm({ today }: { readonly today: string }) {
  const [errors, setErrors] = useState<UploadErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [durationUnknown, setDurationUnknown] = useState(false);
  const [started, setStarted] = useState(false);
  const [pending, startTransition] = useTransition();
  const upload = useRef<{
    file: File;
    input: UploadInput;
    transcript: string | null;
    plan: UploadPlan;
    acked: Set<number>;
  } | null>(null);

  async function sendAndFinish() {
    const current = upload.current!;
    setMessage(null);
    try {
      await sendAudio(current.file, current.plan, current.acked, (done, total) => setProgress({ done, total }));
    } catch (err) {
      setMessage(err instanceof UploadError ? err.message : "The upload stopped. Press Retry to continue.");
      return;
    }
    const failed = await finishUpload(current.plan.audioId, current.input, current.transcript);
    if (!failed) return;
    setMessage(failed.message);
    if (failed.restart) {
      upload.current = null;
      setStarted(false);
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    const transcriptFile = form.get("transcript");
    startTransition(async () => {
      setMessage(null);
      if (!(file instanceof File) || file.size === 0) {
        setErrors({ file: "Choose an audio file." });
        return;
      }
      const hasTranscript = transcriptFile instanceof File && transcriptFile.size > 0;
      if (hasTranscript && transcriptFile.size > MAX_TRANSCRIPT_BYTES) {
        setErrors({ transcript: `The transcript is larger than ${MAX_TRANSCRIPT_BYTES / 1024 / 1024} MB.` });
        return;
      }
      const minutes = Number(form.get("minutes"));
      // Measured on every attempt, so choosing a different file after a failed one is not stuck
      // on the minutes fallback.
      const measured = await readDuration(file);
      if (measured === null && !durationUnknown) {
        setDurationUnknown(true);
        setErrors({ durationSec: "We could not read the recording's length. Enter it in minutes." });
        return;
      }
      if (measured !== null) setDurationUnknown(false);
      const input: UploadInput = {
        title: String(form.get("title") ?? ""),
        speaker: String(form.get("speaker") ?? ""),
        language: String(form.get("language") ?? ""),
        recordedOn: String(form.get("recordedOn") ?? ""),
        durationSec: measured ?? Math.round(minutes * 60),
        byteLength: file.size,
      };
      const begun = await beginUpload(input);
      if (!begun.ok) {
        setErrors(begun.errors);
        return;
      }
      setErrors({});
      const transcript = hasTranscript ? await transcriptFile.text() : null;
      upload.current = { file, input, transcript, plan: begun.plan, acked: new Set() };
      setStarted(true);
      await sendAndFinish();
    });
  }

  const errorFor = (field: Field) =>
    errors[field] ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {};
  const errorText = (field: Field) => (
    <p id={`${field}-error`} className="field-error">
      {errors[field]}
    </p>
  );
  const errorCount = Object.values(errors).filter(Boolean).length;
  const locked = pending || started;

  return (
    <form onSubmit={onSubmit} className="form card" noValidate>
      <p role="alert" className={errorCount ? "notice notice-error" : "field-error"}>
        {errorCount ? `Please fix ${errorCount === 1 ? "1 field" : `${errorCount} fields`} below.` : ""}
      </p>

      <div className="field">
        <label htmlFor="file" className="field-label">Audio file</label>
        <input id="file" name="file" type="file" accept="audio/*" required disabled={locked} className="input" {...errorFor("file")} />
        <span className="field-hint">MP3, M4A, WAV, Ogg or WebM, up to 200 MB.</span>
        {errorText("file")}
      </div>

      <details className="also-in" open={Boolean(errors.transcript)}>
        <summary>I already have a transcript</summary>
        <div className="field">
          <label htmlFor="transcript" className="field-label">Transcript file (optional)</label>
          <input id="transcript" name="transcript" type="file" accept=".json,application/json" disabled={locked} className="input" {...errorFor("transcript")} />
          <span className="field-hint">The JSON from scripts/transcribe.py. It helps find the verses recited in the lecture.</span>
          {errorText("transcript")}
        </div>
      </details>

      {durationUnknown && (
        <div className="field">
          <label htmlFor="minutes" className="field-label">Length (minutes)</label>
          <input id="minutes" name="minutes" type="number" min="1" max="240" step="any" required disabled={locked} className="input" {...errorFor("durationSec")} />
          {errorText("durationSec")}
        </div>
      )}
      {!durationUnknown && errorText("durationSec")}

      <div className="field">
        <label htmlFor="title" className="field-label">Title</label>
        <input id="title" name="title" required maxLength={200} disabled={locked} className="input" {...errorFor("title")} />
        {errorText("title")}
      </div>

      <div className="field">
        <label htmlFor="speaker" className="field-label">Scholar</label>
        <input id="speaker" name="speaker" required maxLength={120} disabled={locked} className="input" {...errorFor("speaker")} />
        {errorText("speaker")}
      </div>

      <div className="field">
        <label htmlFor="language" className="field-label">Language</label>
        <select id="language" name="language" required defaultValue="ha" disabled={locked} className="input" {...errorFor("language")}>
          {LANGUAGES.map((lang) => (
            <option key={lang} value={lang}>{LANGUAGE_LABELS[lang]}</option>
          ))}
        </select>
        {errorText("language")}
      </div>

      <div className="field">
        <label htmlFor="recordedOn" className="field-label">Recorded on</label>
        <input id="recordedOn" name="recordedOn" type="date" required max={today} disabled={locked} className="input" {...errorFor("recordedOn")} />
        {errorText("recordedOn")}
      </div>

      {progress && (
        <div className="field">
          <label htmlFor="upload-progress" className="field-label">Upload progress</label>
          <progress id="upload-progress" max={progress.total} value={progress.done} />
          <p className="field-hint" aria-live="polite">
            {progress.done === progress.total ? "Uploaded. Saving the lecture…" : `Sent ${progress.done} of ${progress.total} parts`}
          </p>
        </div>
      )}

      <p role="status" className={message ? "notice notice-error" : "field-error"}>{message}</p>

      <div className="button-row">
        {started && message ? (
          <button type="button" className="button" disabled={pending} onClick={() => startTransition(sendAndFinish)}>
            Retry
          </button>
        ) : (
          <button type="submit" className="button" disabled={locked}>
            {pending ? "Uploading…" : "Upload lecture"}
          </button>
        )}
      </div>
    </form>
  );
}
