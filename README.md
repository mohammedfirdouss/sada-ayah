# Sada Ayah

Recorded tafsir lectures, turned into verse-by-verse pages. A mosque volunteer uploads a lecture, a moderator approves each verse section, and readers find every approved explanation on the verse's page with its audio clip. `docs/design.md` is the design contract.

## Run it

```bash
npm install
cp .env.example .env.local   # then fill in real values
npm run seed                 # sample lectures, labelled "Sample"; safe to run again
npm run dev                  # http://localhost:3000
```

Without `DATABASE_URL` the app keeps its data in PGlite under `.data/`. Checks: `npm run lint`, `npx tsc --noEmit`, `npx vitest run`, `npm run build`.

## Try the moderator flow

1. Open `/signin` and enter the staff passcode you were given.
2. Open `/upload`, choose an audio file and, optionally, its transcript (see below), and fill in title, speaker, language and recorded date. You land on the lecture's review page.
3. With a transcript, the verses the matcher found are already listed as sections to review. Add any it missed by hand: play the recording, press **Mark start**, type a verse such as `2:255`, press **Mark end**, then **Add section**. A lecture without one has **Attach transcript** on its review page.
4. Write the summary in the lecture's language and press **Approve and publish**. The verse page (`/verse/2/255`) and the lecture page now show it with its clip. **Save changes** edits it, **Unpublish** takes it down, **Reject** records why.
5. `/review` lists every lecture still waiting for a moderator.

## Transcribe a lecture

Speech-to-text runs offline on a Mac with Apple silicon, because the host cannot run it. It writes the JSON the upload page takes (about 10 minutes for an hour of audio on an M4 Pro):

```bash
uv run --with mlx-whisper python scripts/transcribe.py lecture.mp3 lecture.ar.json
```

The language is forced to Arabic, because the verse matcher only reads the recited verses. For a Hausa lecture, add a second pass so AI drafts read the explanation in readable Hausa (about 30 minutes for an hour of audio):

```bash
uv run --with mlx-whisper --with transformers --with torch python scripts/transcribe.py \
  lecture.mp3 lecture.json --hausa-model path/to/hausa-asr
```

The Hausa pass uses N-ATLaS Hausa-ASR. Its licence requires the attribution "Powered by Awarri", which the review page shows wherever the Hausa transcript is used.

