# Sada Ayah

Read `docs/design.md` before any change. It is the contract for this codebase. If a change has to differ from it, update the document in the same change and say why.

## Rules for the agent

- Keep the existing stack: Next.js 16 App Router with npm, a single app at the repo root. Do not convert it to a pnpm workspace or a multi-artifact layout.
- Next.js 16 differs from older versions. Read `node_modules/next/dist/docs/` before writing route code.
- Quran text and translations come only from the Quran Foundation API via `@quranjs/api`, on the server. Never type, generate or paraphrase Quran text.
- Secrets live in Replit Secrets and are read on the server only: `QF_CLIENT_ID`, `QF_CLIENT_SECRET`, `QF_ENV`, `STAFF_PASSCODES`, `SESSION_SECRET`, and optionally `ANTHROPIC_API_KEY` (see `.env.example`). Never log them or send them to the browser.
- Nothing unreviewed is public. Public pages render only `PublishedSection`, and uploaded audio is served to the public only once its lecture has a published section.
- Every staff page, server action and staff route handler checks the session itself (`requireStaff` / `currentStaff`).
- Write tests (vitest) with every logic change, and run `npm run lint`, `npx tsc --noEmit`, `npx vitest run` and `npm run build` before finishing a task.
- Small, focused changes. No unused code, no placeholder features, no comments that restate the code.
- Seeded sample data must be labelled "Sample" in the UI.
