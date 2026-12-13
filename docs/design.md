# Sada Ayah design

Sada Ayah turns recorded tafsir lectures into verse-by-verse pages. A mosque media volunteer uploads a lecture (1 to 2 hours, in Hausa, Yoruba, Igbo or English, with the scholar reciting Arabic verses before explaining them). The app finds the recited verses, cuts the lecture into one section per verse range, and drafts a summary of each section with AI. A moderator approves each section before anyone can see it. A reader opens a verse and finds the Arabic, translations, and every approved local explanation of that verse with its audio clip.

This document is the contract for the code. Build against it. When the code needs to differ, change this document in the same commit and say why.

## Rules that are not negotiable

1. **Nothing unreviewed is public.** AI text is a draft until a moderator approves it. Public pages accept only `PublishedSection`, and only `publishedSections()` builds one. Uploaded audio is public only once its lecture has a published section; until then only staff can play it.
2. **Quran text comes from the Quran Foundation API** (`@quranjs/api`, server side only). Never hand-type, generate or paraphrase Quran text or translations.
3. **Secrets stay on the server.** `QF_CLIENT_ID`, `QF_CLIENT_SECRET`, `STAFF_PASSCODES`, `SESSION_SECRET`, `ANTHROPIC_API_KEY`, `QAF_API_KEY` and any speech-to-text keys are read from environment variables in server code only. Never log them and never send them to the browser.
4. **Sample data is labelled.** Seeded lectures have `sample: true` and the UI shows a "Sample" badge on them.
5. **When the matcher is unsure, it drops the match.** A wrong verse attached to a scholar's words is worse than a missed one. The moderator can add a verse by hand later.

## Stack

- Next.js 16 App Router, React 19, TypeScript strict. Next 16 differs from older versions; read `node_modules/next/dist/docs/` before writing route code (see `AGENTS.md`).
- Postgres. Replit's built-in database through `pg` when `DATABASE_URL` is set. PGlite (Postgres in WASM, on disk under `.data/`) when it is not, so local dev and tests need no database. Same SQL on both.
- vitest for tests.
- No CSS framework. Mobile first: readers are on phones. Arabic is right to left in an Arabic font (Amiri through `next/font`).

## Data model

One aggregate: a `Lecture` owns its transcription, the verse occurrences found in it and its sections. It is stored and loaded whole.

```ts
type VerseKey = Brand<string, "VerseKey">;       // "2:186", for URLs and the API
type VerseOrdinal = Brand<number, "VerseOrdinal">; // 1..6236 in mushaf order, for everything else
type VerseRange = { from: VerseOrdinal; to: VerseOrdinal }; // never crosses a surah

type Seconds = Brand<number, "Seconds">;
type TimeRange = { start: Seconds; end: Seconds };
type Language = "ha" | "yo" | "en" | "ig"; // LANGUAGES / LANGUAGE_LABELS in localized.ts is the one list
type ReaderLanguage = "ha" | "yo" | "en"; // READER_LANGUAGES: the switcher; no Igbo translation exists
type Localized = { [L in Language]?: string }; // parseLocalized() requires at least one non-empty entry
type StaffName = Brand<string, "StaffName">;  // minted from a verified staff session (or the seed)

type TranscriptWord = { text: string; time: TimeRange };
type Transcript = { languageCode: string; words: TranscriptWord[] };

type VerseOccurrence = {
  verses: VerseRange;
  time: TimeRange;
  wordSpan: { first: number; last: number }; // indexes into transcript.words
  coverage: number; // 0..1, below 1 means a partial recitation
  score: number;    // 0..1 alignment score
  alternatives?: VerseRange[]; // identical-text verses the matcher could not tell apart
};

type DraftSource = { kind: "transcript" } | { kind: "notes"; text: string; by: StaffName };
type Draft = { summary: Localized; model: string; createdAt: string; source: DraftSource };
type Approval = { summary: Localized; by: StaffName; at: string }; // may differ from the draft

// An AI draft request on an open section. Only open states carry one.
type DraftJob =
  | { kind: "running"; by: StaffName; at: string; source: DraftSource }
  | { kind: "failed"; by: StaffName; at: string; source: DraftSource; message: string };

type ReviewState =
  | { kind: "awaiting_draft"; job?: DraftJob }
  | { kind: "drafted"; draft: Draft; job?: DraftJob }
  | { kind: "approved"; draft: Draft | null; approval: Approval }
  | { kind: "unpublished"; draft: Draft | null; previous: Approval; job?: DraftJob } // reopened after approval
  | { kind: "rejected"; draft: Draft | null; reason: string; by: StaffName; at: string };

type SectionOrigin = { kind: "matcher" } | { kind: "moderator"; by: StaffName; at: string };

type Section = { id: SectionId; verses: VerseRange; time: TimeRange; origin: SectionOrigin; review: ReviewState };

type Transcription =
  | { kind: "pending" }
  | { kind: "failed"; message: string }
  | { kind: "done"; transcript: Transcript; occurrences: VerseOccurrence[]; explanation?: Transcript };

type LectureMedia =
  | { kind: "audio"; audioId: AudioId }   // uploaded, served by /api/audio/<audioId>
  | { kind: "youtube"; videoId: YouTubeVideoId; channel: { name: string; url: string } | null }
  | { kind: "none" };                      // a seeded sample with no recording

type Lecture = {
  id: LectureId; title: string; speaker: string; language: Language;
  recordedOn: string; media: LectureMedia; durationSec: Seconds; sample: boolean;
  transcription: Transcription;
  sections: Section[]; // sorted by start time
};

type PublishedSection = {
  lectureId: LectureId; lectureTitle: string; speaker: string; language: Language; recordedOn: string; sample: boolean;
  sectionId: SectionId; verses: VerseRange; media: LectureMedia; time: TimeRange;
  summary: Localized; approvedAt: string;
};
```

A lecture's recording is either audio uploaded to the app or the scholar's own public YouTube video. YouTube media is only ever embedded: the app stores the video id and the channel credit, never the video. `SectionMedia` is the one place a public page turns media and a section's times into a clip: `<audio src="/api/audio/<id>#t=start,end">`, or a YouTube thumbnail button that becomes a `youtube-nocookie.com` embed with `start` and `end` when pressed, credited to the channel with a link to the video on YouTube. (`schema.sql` reshapes docs written before the union: `audioUrl` `/api/audio/<id>` becomes `{kind: audio}`, anything else becomes `{kind: none}`.)

Sections sit beside the transcription, not inside it, because a moderator adds sections by hand before speech-to-text runs, or after it fails. (Phase 1 nested them inside a `segmented` stage. `schema.sql` reshapes old docs once: their sections get `origin: matcher`.) A rejected section is a tombstone: when the matcher runs again it derives the same id and keeps the rejection. Verse ordinals make "does this section cover 2:186" an integer comparison. Converting between keys and ordinals uses a 114-entry table of surah lengths that sums to 6236.

### Review is a state machine

`review(state, event)` is a pure function. It returns `{ ok: true, state }` or `{ ok: false, reason }`, so a route answers 409 on an illegal move without try/catch. Anything not in this table is illegal:

| From | Event | To |
|---|---|---|
| any open state | draft_started | same state with a running job (refused while another job is running and under 5 minutes old) |
| any open state with a running job | draft_failed | same state with a failed job (the message the card shows) |
| awaiting_draft | draft_ready | drafted |
| awaiting_draft | approve | approved (draft null: the moderator wrote the summary) |
| awaiting_draft | reject | rejected (draft null: a wrong matcher verse or hand section, before any draft) |
| drafted | draft_ready | drafted (redraft replaces the draft) |
| drafted | approve | approved |
| drafted | reject | rejected |
| approved | reopen | unpublished (keeps the approved text, which editing starts from; the AI draft stays only as provenance) |
| unpublished | draft_ready | drafted (a requested redraft replaces the text) |
| unpublished | approve | approved (draft carried) |
| unpublished | reject | rejected (draft carried) |
| rejected | reopen | drafted if it had a draft, else awaiting_draft |
| approved | approve | approved, only with an identical summary (safe retry) |

Section ids are derived from (lecture id, verse range, start time), so running the matcher again produces the same ids.

### Moderator commands

`applyCommand(lecture, command, actor)` in `lecture-commands.ts` is pure and is the only code that changes `lecture.sections`. Commands are `add_section`, `approve`, `reject`, `reopen`, `edit_time`, `edit_details`, and the drafting commands `start_draft`, `draft` (applies `draft_ready`) and `draft_failed`, which only the AI drafting action sends. Open states are `awaiting_draft`, `drafted` and `unpublished`. Any transition out of an open state, or a landed draft, drops the job.

- **Edit** is `approve` on an approved section with different text. It folds `reopen` then `approve` through `review()` in one save, so the public text swaps without passing through "unpublished".
- **`edit_time`** moves an open section's start and end, with the same time checks as `add_section`, and re-sorts. The id stays, so a matcher re-run still recognises the section. It is refused (`invalid`, with the reason) on an approved section (unpublish first, so a public clip never moves unreviewed), on a rejected one, and while a draft is running (the draft summarises the old span).
- **No-ops return the same object.** A repeated `add_section` derives the same id, and approving again with identical text hits the safe-retry row. The store then skips the write.
- **`edit_details`** corrects the lecture's title, speaker and recording date, checked by `parseLectureDetails`, the same rules as the upload form. It records `detailsEdited` (who and when) on the lecture and carries a details stamp, a sha256 of the three fields the form showed, so a form rendered before another moderator's correction fails with `stale_details`. It leaves sections alone. A changed speaker moves the lecture to another `/scholar/[slug]`. The review page offers it in a closed **Edit details** disclosure under the lecture's title.
- **Each form carries a section stamp**, a sha256 of that section's canonical `{verses, time, review}`, not the lecture version. If the section changed since the form rendered, the command fails with `stale` and the current section, so the UI can say who changed it and when. A change to a different section does not block the save.
- `mergeTranscription(lecture, transcript, matched)` is the speech-to-text plug-in point. It sets `transcription: done` and adds matcher sections. It skips an id that already exists (its stored review wins, rejections included) and a section that overlaps a moderator section in time (hand placement wins). It never removes a section. Sample lectures are built through it.

## Persistence

One table:

```sql
create table if not exists lectures (
  id text primary key,
  version integer not null,
  doc jsonb not null,
  created_at timestamptz not null default now()
);
```

Every query awaits `io()` first. PGlite runs synchronously in WASM and reads the clock, so without it a page's query would run during prerendering, and regenerating `/` after a publish failed with a 500.

`schema.sql` is idempotent. It runs once per process when the shared client is created (`getDefaultClient()`, one client for lectures and audio, because PGlite allows one instance per data directory), inside a transaction holding an advisory lock so two instances booting together cannot race. There is no migration tool.

The lecture store exposes:

- `getLecture`, `isLecturePublished` and `isSectionPublished` (one `exists` query each, for the proxy), `publishedSection(id)` (the clip page), `publishedForVerse`, `publishedLectures` (every lecture with a published section as a `PublishedLecture`: metadata plus `publishedSections()`, read with `doc - 'transcription'` so no transcript is loaded), and `recentPublishedLectures` (only lectures with a published section, so unreviewed uploads never crowd the home page).
- `reviewQueue(limit)`: lectures with no sections yet or any open section (`awaiting_draft`, `drafted`, `unpublished`), oldest upload first. It is one SQL projection with per-state counts and loads no transcripts. The "needs review" predicate lives only there.
- `insertLecture(lecture)`: create only. An existing id returns `exists`, which makes seeding and a repeated upload finish safe.
- `mutateLecture(id, change)`: the only update path. `change` is a pure `Lecture -> Result<Lecture, E>`. The store loads the doc, runs `change`, and saves with a compare-and-swap on `version`. If the version moved, it reloads and runs `change` again on the new doc, up to 3 times, then returns `contended`. That is not a blind retry: the change re-checks its own precondition (the section stamp) on the fresh doc. If `change` returns the same object, nothing is written (`unchanged`). No caller handles a version number.

`publishedForVerse` filters rows in SQL and then projects through `publishedSections()`, so "what is public" lives in one function.

## Audio

Uploaded audio lives in the same Postgres database as lectures: `audio_objects` (size, part layout, sniffed MIME type, who uploaded it, when it completed) and `audio_parts(audio_id, seq, data bytea)` in 2 MiB parts. Dev (PGlite on disk), tests (PGlite in memory) and Replit autoscale (`DATABASE_URL`) run the same code, and nothing is written to autoscale's ephemeral disk. `AudioStore` (`src/audio/store.ts`) is the seam for moving to object storage later.

- **Upload is part by part.** The browser PUTs each 2 MiB part to a route handler, which sidesteps the 1 MB server-action body limit and platform request caps. A part's primary key is `(audio_id, seq)`, so a retried PUT is harmless, and a retry resends only the parts not yet acknowledged. Every part but the last must be exactly 2 MiB. The cap is 200 MB per file. Incomplete uploads older than 24 hours are deleted when the next upload begins.
- **Completing** checks every part is present, then sniffs the first bytes of part 0 (MP3, AAC, M4A/MP4, Ogg, WAV, WebM). Bytes that are not audio are deleted. The client's Content-Type is never trusted. Completing twice returns the same result.
- **The lecture id is derived from the audio id** (`lec_<audioId>`), so finishing an upload twice inserts the same lecture, and the audio route finds the lecture without a lookup table.
- **Reads are ranged.** `read(range)` streams only the parts the range covers, with `substring(data from x for n)` so a seek loads only the bytes it needs.

Two route handlers serve it:

- `PUT /api/audio/[audioId]/parts/[seq]` stores one part. It needs a staff session that can upload (else 401), refuses a body over 2 MiB (413), and answers 204, 400 (wrong size or position), 404 (unknown upload) or 409 (already complete).
- `GET /api/audio/[audioId]` streams audio with Range support, which `#t=start,end` seeking needs. It answers 404 unless the lecture has a published section or the caller is staff, so an unreviewed upload's existence is not confirmed. A Range request gets 206 with `Content-Range`, capped at 8 MiB per response (the browser asks again for the rest). A range past the end gets 416. No Range header gets 200 with the whole file streamed. It always sends `Content-Type` from the sniffed bytes and `X-Content-Type-Options: nosniff`.

## Staff sign-in

There are no user accounts. `STAFF_PASSCODES` is a JSON list of `{ name, can: ["upload" | "review"], passcode }`, and `SESSION_SECRET` signs the cookie. Both are server-only secrets; `.env.example` shows the shape with placeholders.

- `/signin` compares the passcode against every entry in constant time. On a match it sets an HMAC-signed, HttpOnly, SameSite=Lax cookie (Secure in production, 7 days) that holds only the name. A wrong passcode waits 400 ms and gets one generic message.
- Capabilities are looked up from `STAFF_PASSCODES` on every request, so removing an entry ends that person's session.
- `requireStaff(capability, path)` runs inside every staff page and server action, because render-time gating is not a security boundary. Without the capability it redirects to `/signin`, which says who is signed in and what they lack. Route handlers use `currentStaff()` and answer 401 or 404.
- `Approval.by`, rejection `by` and moderator `origin.by` are the signed-in `StaffName`.
- Missing or invalid configuration fails closed: staff pages say sign-in is not configured, and public pages are unaffected. There is no built-in development passcode, because a Replit dev URL is reachable from the internet.
- Hackathon judges get one entry with both capabilities.

## Quran content

`src/quran/content.ts` is the only door to Quran Foundation content, and SDK types stay inside it. `verseContent(key)` returns the Arabic (Uthmani), translations, a classical tafsir and the verse's words for one verse, in one QF call. Each word carries QF's transliteration and English word-by-word gloss (`parseVerseWords` drops the verse-end marker); QF has no Hausa or Yoruba word glosses. The verse page shows them in a "Word by word" disclosure, right to left in reading order. `verseRecitations(key)` returns the verse's audio from each reciter in `RECITERS` (Mishary Alafasy by default, Mahmoud Khalil Al-Husary, AbdulBaset AbdulSamad Murattal; QF has no Warsh recitation). It asks QF once per reciter and surah (`audio.findVerseRecitationsByChapter`, 300 per page) and keeps the result for the life of the process, so only the first visit to a surah calls QF. The absolute URL is built from QF's `url` field by `recitationAudioUrl`, because the SDK's `audioUrl` prefixes protocol-relative mirror URLs (Husary) with verses.quran.com, which 404s. The verse page plays it only on a click (`preload="none"`, no autoplay).

- `createServerClient({ clientId, clientSecret, contentScopeMode: "granular" })`.
- `QF_ENV=production` (default) uses the SDK defaults. `QF_ENV=prelive` sets `authBaseUrl: "https://prelive-oauth2.quran.foundation"` and `contentBaseUrl: "https://apis-prelive.quran.foundation/content"`. Pre-live only has surahs 1 and 2.
- Missing or half-set credentials is a startup error with a clear message.
- The loader awaits `io()` before calling the SDK. The SDK reads `Date.now()` synchronously to check its access token, and without it every verse render logged "Next.js encountered the unstable value `Date.now()` while prerendering".
- Translation ids: 115 Hausa (Abubakar Mahmood Jummi / Gumi — verified on the live API; id 32 is not present), 20 English (Saheeh International), 125 Yoruba (Shaykh Abu Rahimah Mikael Aykyuni). Tafsir 169 (Ibn Kathir, abridged English) confirmed on the live API.

Verified on 10 Dec: the production credentials return all 114 chapters through the SDK in granular mode.

### Classical books via Qaf

`classicalPassagesForVerse(key)` in `src/quran/qaf.ts` returns up to 3 excerpts of classical commentary on a verse from the Qaf library (`POST https://api.qaf.ai/v1/search`, docs at docs.qaf.ai/api). Qaf has no lookup by verse, so it searches the verse's simple Arabic text from the corpus, filtered to the `quran-commentary` genre and authors who died before 1400 AH, and keeps one passage per book.

- A passage counts only if it quotes the verse's opening words (up to 8, letters normalized, spaces ignored) and quotes no other whole verse that contains them (27:30 contains all of 1:1). Verses under 3 words or repeated word for word elsewhere (2:1, 55:13) are not searched at all: 420 of 6,236 verses get no panel. This is rule 5: a passage on the wrong verse is worse than none.

- `QAF_API_KEY` is server only, sent as a bearer token. Unset, blank, any HTTP error, a bad body or a 5 second timeout returns `null`, and the verse page hides the panel. Errors log the verse and the status or error name only.
- The verse page renders the panel in its own `<Suspense>` inside the verse leaf, apart from the margin, under the heading "From the classical books, via Qaf", so classical words are never shown as a local scholar's. Results are cached per verse with `"use cache"` (weeks when found, minutes after a failure).
- Qaf's citation guide: show the passage text as returned in Arabic, right to left, mark any shortening, name the book, author, volume and page, and link the passage's `url` on qaf.ai. Never alter or complete Qur'an verses inside a passage. Limits: 60 requests a minute and 2,500 searches a week per account.

## Verse matcher

The matcher is pure: `segment(lectureId, transcript, durationSec, corpus) -> { occurrences, sections }`. It never reads the speech-to-text language label, because that label is unreliable when a scholar switches between Arabic and Hausa.

### Corpus

`data/quran-imlaei-simple.json` holds all 6,236 verses in `text_imlaei_simple` (modern spelling, no diacritics), committed to the repo. Imlaei-simple, not Uthmani, because it matches how speech-to-text writes Arabic: Uthmani writes `ٱلصَّلَوٰةَ` where speech-to-text writes `الصلاة`. `scripts/build-corpus.ts` regenerates the file from the official API; the diff must be empty.

Facts measured on the corpus:
- 98 groups of identical verse text cover 280 verses (55:13 appears 31 times).
- Median verse length is 10 words, p95 is 30, maximum 129. 600 verses have 3 words or fewer.
- 153 verses have no rare word and no rare word pair (for example 1:2), so seeding cannot rely on rare words alone.

### Algorithm

1. **Normalise** every word with one set of rules used on both sides: strip diacritics and tatweel, unify alef and hamza forms, ta marbuta to ha, alef maqsura to ya, drop verse-end markers. Latin-script words normalise to nothing and break runs. Runs also split on pauses longer than 4 seconds.
2. **Mask formulae** that are not part of the recitation: the ta'awwudh (both short `أعوذ بالله من الشيطان الرجيم` and long `أعوذ بالله السميع العليم من الشيطان الرجيم`), standalone basmala unless followed by 1:2 or part of 27:30, and closing formulae (`صدق الله العظيم` / `صدق الله العلي العظيم`). Lecture openers (`1:1-2` or `1:2` without a following `1:3` within the section gap) are dropped during candidate gating so hamdala/basmala introductions never attach Surah 1 to unrelated lectures while full Al-Fatihah recitations still match.
3. **Treat the whole Quran as one word stream** (77,797 words) with a table of where each verse starts.
4. **Seed** from exact short-run verse lookups (1 to 5 words), rare single words, rare bigrams, and rare trigrams weighted by IDF. Group seeds that sit on the same diagonal (same offset between transcript position and Quran position) and cap each run to the top 14 clusters.
5. **Align** around each group with banded word-level Smith-Waterman. Rare words count more. Fuzzy word equality absorbs one-letter speech-to-text errors, and merge/split transitions absorb joined or split words.
6. **Accept** a candidate above a normalised score and a minimum length. A short verse (for example الم, or any verse of 1 to 3 words) is accepted only when a neighbouring verse (or repeat of itself, distance 0) was accepted close by in time.
7. **Resolve ambiguity.** Identical-text single verses and identical multi-verse spans (for example 26:67-68) enter disambiguation. A neighbouring accepted verse decides between them (with distance 0 — a repeat of an already-accepted verse — preferred over adjacent verses); tied neighbours record `alternatives`. With no neighbour, drop the match.
8. **Keep non-overlapping candidates**, best alignment score and coverage first, then map stream spans back to verse ranges. Trim edge verses that were barely touched. Never cross a surah boundary.

Because the stream runs across verse boundaries, reciting 2:183 to 2:185 aligns as one span, and a partial recitation is a span with coverage below 1. No separate merge step is needed.

### Sections

Walk the occurrences in time order:
- Re-reciting part of the current range stays in the current section.
- The next verse recited within a short gap (start with 20 s) extends the range.
- Anything else starts a new section.

A section runs from its first recitation to the start of the next section, because explanation follows recitation. The last section ends at the lecture's duration.

All thresholds live in one `MatcherConfig` object. Tests pin the behaviour, and tuning changes only that object.

### Tests

The matcher is tested against the real committed corpus with a seeded `synth()` helper. `synth()` builds transcripts in the speech-to-text shape from real verse text plus noise: lost diacritics, one-letter errors, merged and split words, and Hausa and English filler between recitations. Cover at least:

- single verses, long and short
- consecutive verses as one section
- partial recitations
- repeats
- formulae (ta'awwudh, basmala, 1:1 versus 1:2)
- identical-text verses with and without neighbours
- cross-surah recitation
- no false positives on Hausa or English speech, or on Arabic-letter gibberish
- deterministic output
- a 2 hour transcript in under 2 seconds

`src/matcher/qul-similar.test.ts` checks every word-identical and near-identical pair from the Similar Ayah dataset of Tarteel's Quranic Universal Library (qul.tarteel.ai). `npm run qul-fixture -- <matching-ayah.json>` regenerates `data/qul-full-match-pairs.json`, which holds verse keys only.

## Speech-to-text and AI drafting

These are the two network seams. Each is one function type, and each has a pure half that is tested on its own.

- `parseScribe(raw)` turns an ElevenLabs Scribe response (`{ language_code, words: [{ text, start, end, type }] }`) into a `Transcript`, dropping spacing tokens. Sample lectures are stored in raw Scribe format, so samples and real uploads share one parser.
- `DraftSectionFn = (request: DraftRequest) => Promise<DraftOutcome>` is the drafting seam (`src/pipeline/draft-prompt.ts`). It never throws. `DraftOutcome` is `drafted` (summary and the model that wrote it), `too_thin` (the model's reason), `refused`, or `failed` with `timeout | api | rejected | too_long | invalid_reply | quoted_arabic`. `api` (5xx, 408, 409, 429, network) may pass on a retry; `rejected` (any other 4xx, such as a bad key) will not, and the message says so. `describeDraftOutcome` turns each into one sentence for the moderator.
- **Source text is one shape.** `sourceTextFor(lecture, section, notes)` returns `{ kind: "notes" | "transcript"; text }`: the moderator's pasted notes when given, else the transcript words in the section's time span once transcription is `done`, else null. Before speech-to-text exists, notes are the only source; after, notes still win, because a moderator who pastes text means it. The saved `Draft.source` records which one was used (and the notes, so a redraft starts from them), so the notes live on the section inside its draft rather than in a second field that would have to stay in sync with it.
- `buildDraftPrompt(request)` is pure. It sends the lecture, speaker, verse keys, clip times, the target languages and the source text. It does not send verse text. The system prompt says: summarise only what this scholar said; never add classical tafsir, hadith or rulings that are not in the source; never quote, translate or paraphrase the verses (refer to them by number); no Arabic script; and when the source is too thin, say so instead of guessing.
- **Languages** come from `DRAFT_LANGUAGES`: Hausa and English for every lecture, plus Yoruba for a Yoruba lecture, the lecture's language first. An Igbo lecture gets English only, and English is its required summary language.
- **Claude call** (`src/pipeline/claude-drafter.ts`, server only). `client.beta.messages.create` with `model: "claude-opus-5-5"`, `max_tokens: 16000`, `output_config: { effort: "medium", format: { type: "json_schema", schema } }`, and server-side fallbacks (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`). No `thinking`, `temperature` or `tool_choice`: thinking cannot be disabled on this model and forced tool use returns 400, so the JSON comes from structured outputs. One `AbortSignal.timeout(120 s)` caps the whole call, SDK retries included. `readDraftMessage` checks `stop_reason` before reading content (`refusal`, `max_tokens`, anything but `end_turn` are outcomes), reads only text after the last `fallback` block, and records the model that answered. `parseDraftReply` validates the JSON at this boundary: at least one non-empty summary, each at most 4000 characters, and no Arabic script (a summary with Arabic script almost certainly quotes the Quran, so it is refused).
- `ANTHROPIC_API_KEY` is read only by `drafterFromEnv` and `aiDraftingConfigured`. Unset or blank means drafting is off. Errors are logged as status code and class name only.

**Open risk to test first.** Scribe may write recited Arabic in Latin letters when the lecture is mostly Hausa. If it does, the matcher finds nothing. Test it on one real recording before building the upload flow. If it fails, run a second pass with the language forced to Arabic and merge the occurrences from both passes before building sections.

## Pages

All pages are server components that read the store at request time inside `<Suspense>`. Staff pages call `requireStaff` themselves. `next.config.ts` sends a Content-Security-Policy whose only job so far is embedding: frames only from `www.youtube-nocookie.com`, images only from the app and `i.ytimg.com`. Scripts are not restricted, because Next's inline bootstrap would need nonces.

| Route | Who | Shows |
|---|---|---|
| `/` | public | recent lectures and recently explained verses, and the Ask box |
| `/ask` | public | Ask Sada Ayah: a question box, the AI answer and the cited clip cards |
| `/verse/[chapter]/[verse]` | public | Arabic, Hausa, English and Yoruba translations, tafsir, and every published section for that verse with its clip (see `SectionMedia`) |
| `/quran` | public | all 114 surahs, each with how many of its verses have an approved explanation (`explainedVersesBySurah` over `publishedLectures()`); surahs nobody has explained are quieter. Linked from the nav as "Verses". Surah names come from one QF `chapters.findAll` per process; if QF fails the grid still shows numbers and counts |
| `/surah/[chapter]` | public | the surah's name, a short English introduction (first paragraph of QF chapter info), and every verse with Hausa and English translations. Explained verses are marked with their speakers, clip count and a Sample badge when any clip is a sample (`surahExplanations`), with jump links at the top; the rest are quieter. One QF `verses.findByChapter` (300 per page) per surah per process |
| `/lecture/[id]` | public | the lecture's published sections in order; 404 until it has one, so an unreviewed upload's title and speaker stay private. `src/proxy.ts` checks `isLecturePublished` before rendering and rewrites hidden and unknown ids to the 404 page, because with Cache Components a `notFound()` during rendering streams after a 200 shell. The page keeps its own `notFound()` as the second check. |
| `/c/[sectionId]` | public | one published section as a shareable clip: verse key and surah, speaker, lecture title and date, the summary in every language it has, a player that starts at the section start and pauses at its end, share buttons, and links to the verse and the full lecture. The proxy answers 404 for any section that is not published, including an unpublished section of a published lecture. |
| `/scholar/[slug]` | public | every published lecture by one speaker with its approved sections, and totals (lectures, sections, distinct verses). There is no scholar table: the slug is derived from `Lecture.speaker` by `speakerSlug` (accents folded, case and punctuation ignored, Hausa letters and Arabic script kept), so two spellings that differ only in case, spacing or accents share a page. Speaker names on verse glosses, lecture pages, the home page and surah pages link here |
| `/signin` | anyone | passcode form; who is signed in and what they can do; sign out |
| `/upload` | upload | audio file, optional transcript, title, speaker, language, recorded date |
| `/upload/youtube` | upload | YouTube link (prefills title and channel), title, speaker, language, recorded date |
| `/review` | review | the review queue (`reviewQueue`): title, speaker, language, date, Sample badge, and "Needs sections" or open / published / rejected counts |
| `/review/[lectureId]` | review | the recording, Attach transcript (until one is attached), a form to add a section by hand, and one card per section in time order |

Route handlers: `PUT /api/audio/[audioId]/parts/[seq]` and `GET /api/audio/[audioId]` (see Audio).

### Sharing

Readers share on WhatsApp, so every published section has a link and a preview.

- **Share buttons** sit on each margin gloss and on the clip page: "Share on WhatsApp" (a `wa.me/?text=` link), "Copy link", and the Web Share API sheet on touch devices that have it. `shareMessage(section)` builds the text in the lecture's language when the approved summary has it, else the first language it has: a short lead naming the speaker and verses, the first line of the summary, then the clip URL. A sample section's message starts with "Sample".
- **Open Graph cards** (`opengraph-image.tsx` with `next/og`) for `/verse/[chapter]/[verse]` and `/c/[sectionId]`: a cream leaf with the verse key, the first line of the newest approved summary (Hausa, then English, then Yoruba), the speaker, a Sample badge when it applies, and the logo mark. The clip card answers 404 for a section that is not published. Arabic is left out: Satori's text shaping throws on Amiri and Noto Naskh Arabic (`lookupType: 5 - substFormat: 3 is not yet supported`), so no Quran text is drawn. The logo mark is a PNG rendered once from the SVG in a browser, which shapes its Arabic correctly. Fonts are static EB Garamond and Inter TTFs under `assets/og/` (OFL).
- **Metadata.** Verse and clip pages set `og:title`, `og:description` and absolute URLs from the request's forwarded host (`requestOrigin`), because the public host is not known at build time. A clip also sets `og:audio` to the lecture audio with a `#t=start,end` fragment.
- **Install.** `app/manifest.ts` and `public/icons/` (192, 512 and a maskable 512) let a reader add the app to the home screen. There is no service worker.

### Upload flow

1. The browser reads the recording's length from the file's metadata (if it cannot, the form asks for minutes).
2. `beginUpload` checks the staff session and the fields with `parseUploadMeta`, so errors appear before any bytes move, and returns the part plan.
3. The browser PUTs the parts three at a time with a progress bar. A network error or 5xx retries that part with backoff. After a failure, Retry resends only the parts the server has not acknowledged.
4. `finishUpload` checks the session and fields again, completes the audio, and inserts the lecture (`transcription: pending`, no sections). If the volunteer also chose a transcript (optional, the JSON from `scripts/transcribe.py`), it is run through `importTranscript` first, so the lecture arrives with `transcription: done` and unreviewed matcher sections. A bad transcript never blocks the upload: the lecture is saved with `transcription: failed` and the reason, which the review page shows. Both steps are idempotent. A moderator-capable uploader lands on `/review/<lectureId>`; an upload-only volunteer sees a thank-you notice.

### Adding a YouTube lecture

1. Staff paste a link. `parseYouTubeUrl` accepts `youtube.com/watch?v=`, `youtu.be/` and `youtube.com/live/` with an 11-character id, and nothing else (no shorts, embeds, playlists or look-alike hosts).
2. `lookUpYouTube` (upload capability) asks YouTube's keyless oEmbed endpoint about the video, rebuilt from the id rather than the pasted link, with a 5 second timeout and a 64 KB cap. The answer is untrusted: `cleanText` drops control and bidi-override characters and caps the title at 200 and the channel name at 120 characters, and the channel link is kept only if it is an https channel page on youtube.com. React escapes both on render. A 404 says there is no public video, a 401/403 says it is private or not embeddable; if YouTube does not answer, staff type the title themselves.
3. The form shows the video through the IFrame API on `youtube-nocookie.com`, which also gives the length. If it cannot (a stream still live, a player that fails to load) the form asks for minutes, as the audio form does.
4. `addYouTubeLecture` checks the session and fields again, asks oEmbed again for the channel credit (never trusting the form for it), and inserts `yt_<videoId>` with `media: {kind: youtube}`. The id is derived, so adding the same video twice lands on the same lecture. Nothing is downloaded or stored but the id and the credit.
5. **Bulk import** (`/review/import`, review capability). A moderator posts a JSON array of up to 50 videos. `parseImport` checks each item with the same `parseUploadMeta`, `parseYouTubeVideoId` and `parseVerseRangeInput` and skips bad ones with a reason; an id already in the store is skipped and left untouched. Each new `yt_<videoId>` lecture gets one section over the whole recording, drafted from a fixed Hausa and English template (`templateSummary`, model `import-template`, notes "From the video title: …"), so it shows as **Imported** and stays private until approved.

### Review flow

The review page keeps one `<audio>` for the whole lecture, with a timeline under it, then two columns: the ledger (one row per section with its state seal, and the add-by-hand form) and the editor (the selected section's card). Every card stays mounted, hidden unless selected, so switching sections never loses typed text or a refused save's message. For a YouTube lecture it keeps one IFrame API player on `youtube-nocookie.com` instead (`useYouTubePlayer`), behind the same `Player` context, so **Mark start**, **Mark end** and **Play from** work unchanged. Speech-to-text never runs on YouTube media: nothing is downloaded, so moderators add sections by hand and draft from pasted notes. Its timeline is a plain time bar with no waveform; clicking it, J and K, and [ and ] go through the same `Player`, while Space and the moving playhead need the `<audio>` element.

- **Timeline.** A thin overview bar shows the whole lecture, its sections coloured by state, and the stretch the lane below shows. The lane shows the selected section with room either side (`viewAround`): a waveform, the section blocks, and the playhead. Clicking seeks; clicking a block selects it. The selected open section has handles on its edges; dragging one saves `edit_time` through `reviewLecture`, and the new times show until the page re-renders. The waveform is drawn in the browser from the staff-gated audio route: MP3 is fetched in 2 MB Range requests (one stored part each; the response total comes from `Content-Range`, because the route's full response carries no length) and each is decoded at 8 kHz (`loadPeaks`), folding each chunk into one RMS value per 50 ms (`foldPeaks`, about 1 MB for four hours) and discarding the PCM, so a 200 MB upload never sits in memory decoded. A chunk is placed at its byte offset's share of the duration, exact for constant bitrate. Other formats are fetched the same way and decoded whole up to 40 MB. Anything else, or a decode failure, gets a plain time bar.
- **Keys.** A help line under the timeline lists them. Space plays or pauses, J and K select the previous or next section and move the recording to its start, A approves the selected open section (only when its summary would pass `parseLocalized`; it submits the card's own form, so the same server checks run), and [ and ] save `edit_time` with that edge at the playhead (`edgeAtPlayhead`). `shortcutFor` ignores every key while typing in a field and with Ctrl, Cmd or Alt held, and leaves Space to a focused button, link or the native player.
- **Transcript.** Once speech-to-text is done, the editor shows the selected section's transcript words above its card, sliced on the server with `sliceTranscriptForSection`. The word being spoken is highlighted as the recording plays (`wordAt`) and the panel scrolls to keep it in view. Consecutive Arabic words form one right-to-left run (`wordRuns`), so recited verses read in order. Clicking a word moves the recording to it.

- **Suggestions from the title.** `parseVerseRefs(title)` (`src/domain/verse-refs.ts`, pure) reads references such as `Q2vs186-187`, `Q2 v186`, `2:183-186`, `Surah Al-Baqarah 183-186`, `Suratul Baqara aya 183 zuwa 186` and `Ayah 186 to 200` (its surah named elsewhere in the title). It splits a range that runs into the next surah, and drops anything out of bounds, backwards, over 50 verses, a clock time or a bare given name such as "Yusuf 4". Each range not already a section shows as a chip above the composer; pressing one fills the verses and, if empty, the whole recording as start and end. Nothing is added until the moderator presses **Add section**.

- **Add a section by hand.** Type the verses (`2:255` or `2:183-185`), press **Mark start** and **Mark end** while the recording plays (they copy the player's current time into the fields; times can also be typed as `m:ss`), then **Add section**. The new section starts in `awaiting_draft` with `origin: moderator`.
- **Each section card** shows its verses (each links to its verse page, in a new tab, to check the Arabic), its time range with "Play from", who added it and its state. It has one summary box per language, the lecture's own language first, filled from the approval or the draft. The buttons depend on the state:
  - `awaiting_draft`, `drafted` or `unpublished` (the open states, `isOpen()`): **Approve and publish**, or **Reject** with a reason. An `unpublished` card starts from the text that was public, and names who approved it and the original AI draft.
  - `approved`: **Save changes** (an edit; it stays public) and **Unpublish** (reopen).
  - `rejected`: **Reopen**.
- **Draft with AI** sits above the summary boxes of an open section. It is a separate form with one textarea, "What the scholar said in this section": leave it empty to use the transcript (the hint says how many transcript words the section has), or paste notes or a rough transcript. Drafting is asynchronous, because a Claude call can take up to 2 minutes and a held request hits hosting timeouts. The `draftWithAi` server action calls `requireStaff("review")`, parses the form, finds the source text, and saves `start_draft` through `mutateLecture` (a running job with who, when and the source, checked against the form's section stamp). It returns at once. The Claude call runs in `after()` (`next/server`), and its outcome is saved against the stamp `start_draft` produced: `draft` on success, `draft_failed` with `describeDraftOutcome`'s sentence otherwise. If anyone approved, rejected, reopened or redrafted the section meanwhile, the stamp no longer matches and the outcome is dropped, so a late draft never overwrites an approval. `after()` is best effort: a running job older than `DRAFT_JOB_STALE_MS` (5 minutes, longer than one call can take) reads as failed through `currentDraftJob`, so the button works again after a restart. While any section has a running job, the review page calls `router.refresh()` every 3 seconds and stops when none is running. The card shows who asked and from what while it runs, and a failed job's message and notes after. Only `/review` is revalidated: a draft is never public. A drafted section shows the badge and notice "AI draft — not yet reviewed", who and what it was drafted from, and the summary boxes filled with the draft for the moderator to edit and approve. Without `ANTHROPIC_API_KEY` the button is disabled with a note saying so.
- **One server action**, `reviewLecture`, handles every command. It calls `requireStaff("review")`, parses the form at the boundary (`parseReviewForm`), and runs `store.mutateLecture(id, l => applyCommand(l, command, actor))`.
- **After a save**, `publicationDiff(before, after)` says which published sections changed. `pathsToRevalidate` turns that into `revalidatePath` calls for `/`, `/lecture/<id>` and each affected `/verse/<c>/<v>`; above 20 verses it revalidates the verse route pattern once instead. `/review` is always revalidated, and `refresh()` re-renders the review page. Public pages are request-time reads, so this mainly clears client-side copies, and stays correct if someone later adds `use cache`.
- **On a stale stamp** the card says who changed the section and when ("Amina approved this section at 2026-12-11 14:02 UTC while you were editing"), keeps exactly what the moderator submitted (a box they cleared stays empty), shows the other moderator's saved text separately for reference, and shows the section's current state. Submitting again is a deliberate second decision, not an automatic retry.
- Errors and confirmations are announced (`role="alert"` / `role="status"`), and every field has a label.

## Ask Sada Ayah

A listener asks a question in Hausa, Yoruba or English. The answer comes only from published sections, and each one it uses is shown as a `SectionCard` (verse keys, speaker, clip from its start time).

- **Question.** `parseQuestion` trims it and refuses empty or over 500 characters. `searchQuery` turns it into full-text terms (letters only, question framing such as "what did our scholars say" / "me malamai suka ce" dropped) and verse ranges: verse keys (`2:255`, `2:183-185`) and surah names in common spellings (`Al-Baqarah`, `Suratul Bakara`, `Fatiha`). Short names and prophets' names (`Hud`, `Muhammad`) count only after "surah".
- **Retrieval.** `store.searchPublished(query, 12)` is one SQL query over approved sections, the same on `pg` and PGlite (PGlite has `to_tsvector`, checked): `ts_rank` with the English configuration over the summaries in every language plus the lecture title and speaker, against the terms OR-ed with prefix matching (so Hausa `azumi` finds `azumin`), plus 1 when the section covers a named verse. Ties and non-matches order by most recent approval, so the top 12 always fills. It projects through `publishedSections()`. No vector index: on 11 Dec the six sample sections with the system prompt measured 2,028 input tokens (about 290 per section), so the model reading every candidate is cheap and catches cross-language matches that word search misses.
- **Answer.** `AskFn` (`src/ask/answer.ts`) is the seam, and never throws. `claudeAnswerer` makes one `client.beta.messages.create` call like the drafter (`claude-opus-5-5`, structured outputs, server-side fallbacks, no `thinking`), at `effort: "low"` with a 45 s deadline because a listener is waiting. Sources are labelled `S1`..`S12`; the schema is `{ covered, language, answer, cited }` with `cited` an enum of those labels. `parseAskReply` validates at the boundary: every cited label must be one that was sent (else `invalid_reply`), a covered answer needs at least one citation, no Arabic script, at most 4000 characters. The system prompt says: only the given explanations; say plainly when they do not cover the question; never quote or paraphrase verses; no fatwas or rulings beyond what the scholar said; attribute claims to "the scholar in <lecture>"; answer in the question's language.
- **Action.** `ask` (`src/app/ask/actions.ts`) parses the question, says so when `ANTHROPIC_API_KEY` is unset, limits each client IP (first `x-forwarded-for` entry) to 10 questions a minute and the whole process to 60 a minute, in memory (the header can be forged, so only the site cap bounds spend), says so when nothing is published, and turns refusals and failures into one sentence each (`describeAskFailure`). Nothing is written.
- **Page.** The answer shows under "AI summary of approved explanations. Listen to the scholar.", then the cited cards ("Related explanations" when the answer says the scholars do not cover it). `/ask` and the home page share `AskForm`.

`src/pipeline/claude-reply.ts` holds what the drafter and the answerer share: reading the final text after a fallback, and classifying an SDK error as `timeout`, `api` or `rejected`.

## Phase 2: speech-to-text and batch drafting

### Offline transcripts (built)

Speech-to-text cannot run on the host, so it runs on a staff laptop. `scripts/transcribe.py` runs Whisper large-v3 turbo through `mlx-whisper` with the language forced to Arabic (the matcher only reads the recited Arabic, and forcing it also settles the "open risk" above) and `condition_on_previous_text=False` (with it on, Whisper loops on long recordings and drops verses). It writes the Scribe shape with `type: "word"` tokens, so `parseScribe` reads it unchanged. Forced Arabic turns the Hausa explanation into gibberish, so `--hausa-model <path>` adds a second pass with N-ATLaS Hausa-ASR (Whisper Small, transformers), stored in the same file as an `explanation` field of the same shape. Word timestamps when the model gives them, chunk timestamps when it does not.

- `transcription: done` keeps it as an optional `explanation` transcript, so older records load unchanged. The matcher reads only `transcript`. `draftTranscript(lecture)` returns the explanation when there is one, else the Arabic pass, and both `sourceTextFor` and the review page's word count use it.
- The N-ATLaS licence requires "Powered by Awarri" (`HAUSA_ASR_ATTRIBUTION`) wherever its transcript is used. The review page names the source as "the Hausa transcript (Powered by Awarri)" in the draft hint, the running-draft notice and the draft's origin line, and its header says AI drafts read the Hausa transcript.

- `parseTranscriptFile(text, durationSec)` (`src/pipeline/transcript-import.ts`) is the boundary: at most `MAX_TRANSCRIPT_BYTES` (4 MB), valid JSON, and for each pass `parseScribe`, at least one word, and no word ending more than 2 seconds after the recording (a transcript of a different file). Each failure is one readable reason.
- `importTranscript(lecture, text)` parses, runs `segment`, and returns `mergeTranscription(lecture, transcript, matched, explanation)`. It returns the same lecture when the same passes are already attached, so `mutateLecture` skips the write.
- On upload, see Upload flow step 4. On the review page, **Attach transcript** shows while transcription is not `done`. Its server action, `attachTranscript`, calls `requireStaff("review")` and runs `importTranscript` inside `mutateLecture`. A bad file returns the reason and changes nothing. A different transcript on a lecture that already has one is refused (from a stale tab it would otherwise add a second copy of every matcher section), and the form checks the 4 MB cap before sending, because a body over the server action limit fails with no reason shown. Matcher sections start in `awaiting_draft`, so nothing becomes public.
- Server actions accept bodies up to 5 MB (`experimental.serverActions.bodySizeLimit`) to fit a transcript.

### Hosted speech-to-text (not built)

Upload and review do not change when it arrives:

1. A job reads lectures with `transcription: pending`, fetches the audio (a short-lived signed URL or a direct read through `AudioStore`), and calls the `TranscribeAudioFn` seam (`src/pipeline/scribe.ts`).
2. `parseScribe`, then `segment(...)`, then `store.mutateLecture(id, l => ({ ok: true, value: mergeTranscription(l, transcript, matched) }))`. Moderator sections and rejections survive the merge. A failure writes `transcription: failed` with a message, and the review page tells the moderator to work by hand.
3. Drafting runs on demand from the review page (built), one section at a time or with **Draft all with AI** (built). That button covers every `awaiting_draft` section with transcript words and no running job (`draftAllCandidates`). It calls `draftWithAi` for each, three at a time (`inPool`), and starts the next only once an earlier one has landed or failed in the refreshed page (`draftProgress`), so at most three Claude calls run per moderator. It runs in the moderator's browser, so closing the page stops the sections not yet started; the started ones still finish on the server. A server-side batch job could later call the same `DraftSectionFn` and `draft` command once a transcript lands. Because forms carry section stamps rather than the lecture version, a moderator working on one section is not blocked while drafts land on others.

## Build order

Each step ends with passing tests and a commit:

1. vitest, verse ids and surah-length table, corpus file.
2. Arabic normalisation and the matcher, test first.
3. Review state machine and `publishedSections`.
4. Store (PGlite and `pg`).
5. `verseContent`.
6. `parseScribe` and `buildDraftPrompt`.
7. Sample lectures and seed script.
8. Pages.
9. Upload, staff sign-in, review screen (done).
10. AI drafts on the review page, from the transcript or moderator notes (done).
11. Offline transcripts: `scripts/transcribe.py`, and a transcript on upload or attached on the review page (done). Ask Sada Ayah (done). Speech-to-text is next.
