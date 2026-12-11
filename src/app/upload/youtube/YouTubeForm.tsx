"use client";

import { useState, useTransition } from "react";
import { useYouTubePlayer } from "@/app/_components/useYouTubePlayer";
import { LANGUAGE_LABELS, LANGUAGES } from "@/domain/localized";
import { parseYouTubeUrl } from "@/domain/youtube";
import { addYouTubeLecture, lookUpYouTube, type YouTubeErrors } from "./actions";

type Field = keyof YouTubeErrors;

export function YouTubeForm({ today }: { readonly today: string }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [lookup, setLookup] = useState<{ url: string; channelName: string | null; note: string | null } | null>(null);
  const [errors, setErrors] = useState<YouTubeErrors>({});
  const [askMinutes, setAskMinutes] = useState(false);
  const [looking, startLookup] = useTransition();
  const [pending, startSubmit] = useTransition();
  const videoId = lookup?.url === url ? parseYouTubeUrl(url) : null;
  const { ref: previewRef, state: previewState } = useYouTubePlayer(videoId);
  const duration = previewState.status === "ready" ? previewState.duration : null;
  const needMinutes = askMinutes || previewState.status === "failed" || (previewState.status === "ready" && duration === null);

  function look(value: string) {
    if (!value.trim() || lookup?.url === value) return;
    startLookup(async () => {
      const found = await lookUpYouTube(value);
      if (!found.ok) {
        setLookup(null);
        setErrors({ url: found.message });
        return;
      }
      setErrors((current) => ({ ...current, url: undefined }));
      setLookup({ url: value, channelName: found.channelName, note: found.note });
      if (found.title) setTitle((current) => current || found.title);
    });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startSubmit(async () => {
      const minutes = Number(form.get("minutes"));
      if (duration === null && !needMinutes) {
        setAskMinutes(true);
        setErrors({ durationSec: "We could not read the video's length. Enter it in minutes." });
        return;
      }
      const result = await addYouTubeLecture({
        url,
        title,
        speaker: String(form.get("speaker") ?? ""),
        language: String(form.get("language") ?? ""),
        recordedOn: String(form.get("recordedOn") ?? ""),
        durationSec: duration ?? Math.round(minutes * 60),
      });
      setErrors(result.errors);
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

  return (
    <form onSubmit={onSubmit} className="form card" noValidate>
      <p role="alert" className={errorCount ? "notice notice-error" : "field-error"}>
        {errorCount ? `Please fix ${errorCount === 1 ? "1 field" : `${errorCount} fields`} below.` : ""}
      </p>

      <div className="field">
        <label htmlFor="url" className="field-label">YouTube link</label>
        <div className="button-row">
          <input
            id="url"
            name="url"
            type="url"
            inputMode="url"
            required
            className="input"
            placeholder="https://www.youtube.com/watch?v=…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={(e) => look(e.target.value)}
            disabled={pending}
            {...errorFor("url")}
          />
          <button type="button" className="button button-secondary" disabled={looking || pending} onClick={() => look(url)}>
            {looking ? "Looking up…" : "Look up"}
          </button>
        </div>
        <span className="field-hint">A public video: youtube.com/watch, youtu.be or youtube.com/live.</span>
        {errorText("url")}
      </div>

      {videoId && (
        <div className="field">
          <span className="field-label">Preview</span>
          <div ref={previewRef} className="yt-frame" />
          <p className="field-hint" aria-live="polite">
            {lookup?.channelName ? `Channel: ${lookup.channelName}. ` : ""}
            {lookup?.note ?? ""}
            {previewState.status === "loading" && "Loading the player…"}
            {previewState.status === "failed" && "The player did not load. Check the video plays on YouTube."}
          </p>
        </div>
      )}

      {needMinutes && (
        <div className="field">
          <label htmlFor="minutes" className="field-label">Length (minutes)</label>
          <input id="minutes" name="minutes" type="number" min="1" max="240" step="any" required disabled={pending} className="input" {...errorFor("durationSec")} />
        </div>
      )}
      {errorText("durationSec")}

      <div className="field">
        <label htmlFor="title" className="field-label">Title</label>
        <input id="title" name="title" required maxLength={200} disabled={pending} className="input" value={title} onChange={(e) => setTitle(e.target.value)} {...errorFor("title")} />
        <span className="field-hint">Filled from YouTube. Keep verse references such as Q2vs186-187: they suggest sections.</span>
        {errorText("title")}
      </div>

      <div className="field">
        <label htmlFor="speaker" className="field-label">Scholar</label>
        <input id="speaker" name="speaker" required maxLength={120} disabled={pending} className="input" {...errorFor("speaker")} />
        {errorText("speaker")}
      </div>

      <div className="field">
        <label htmlFor="language" className="field-label">Language</label>
        <select id="language" name="language" required defaultValue="ha" disabled={pending} className="input" {...errorFor("language")}>
          {LANGUAGES.map((lang) => (
            <option key={lang} value={lang}>{LANGUAGE_LABELS[lang]}</option>
          ))}
        </select>
        {errorText("language")}
      </div>

      <div className="field">
        <label htmlFor="recordedOn" className="field-label">Recorded on</label>
        <input id="recordedOn" name="recordedOn" type="date" required max={today} disabled={pending} className="input" {...errorFor("recordedOn")} />
        {errorText("recordedOn")}
      </div>

      <div className="button-row">
        <button type="submit" className="button" disabled={pending || looking}>
          {pending ? "Adding…" : "Add lecture"}
        </button>
      </div>
    </form>
  );
}
