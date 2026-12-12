# Handoff

Rewritten 2026-12-12, when the project moved from ChatGPT to Claude Code and onto the shared
handoff system. The previous handoff (Czech, written by ChatGPT, last updated 2026-09-07) is
archived verbatim at `docs/archive/handoffs/2026-09-07-chatgpt.md`. Everything in it that is
still true and not readable from the code has been carried over below.

**Convention.** The current handoff lives at this path and is rewritten in place. This repo
commits straight to `main`, so there is no merge step: the handoff is archived **at handover,
in the same commit as the rewrite**. It is copied to `docs/archive/handoffs/<ISO date>.md`,
with a topical suffix if that date is already taken (e.g. `-kos`, not a number), and this file
is started fresh. Never leave the live handoff under `docs/archive/handoffs/`; readers are told
to treat that directory as historical only.

This document records what is **not** obvious from the code or `git log`: decisions and the
reasoning behind them, findings that were expensive to learn, and the next action.

## The project in one paragraph

A personal semester planner for one student: Lukas, bachelor's programme *Lékařská
elektronika a bioinformatika* (BIO) at FEL ČVUT, started 2024. They are stretching the
three-year programme to four years so they can work at least 20 hours a week. Goal: finish in
summer 2028, with the last semester ideally only the bachelor's thesis and state exams. The
app joins their real study history (imported from KOS) with planning of the remaining
semesters. It is used mainly on a laptop. V2 lives in `frontend/` (React 19, TypeScript,
Vite). `legacy/v1/` is the archived V1: do not edit it. `Semester-planner-nano/` and the
root `.vite/` are leftovers that hold only Vite cache metadata.

## Working copy state

`main` carries the Bílá kniha catalogue, the Anketa links, the calendar feeds and the KOSapi
client (all from 2026-12-12) and is pushed to `origin/main`. No other local branches.
Two remote branches matter: `origin/gh-pages` is the built V1 served at
<https://luksanss.github.io/studyPlanner/>, and `origin/full-stack` is an abandoned April 2026
V1 experiment with an Express `backend/server.js`. That branch was never merged and V2 does
not depend on it.

The live V2 is still the ChatGPT **Sites** deployment from September 2026 (Sites version 6,
app commit `0b6b089`, owner-only), configured by `frontend/.openai/hosting.json`. Only ChatGPT
can deploy there, so it no longer tracks `main`.

Local development: `cd frontend && npm ci && npm run dev` serves <http://127.0.0.1:5173/>,
and the same Vite dev server also answers `/api/*` (a middleware in `vite.config.js` loads
`server/handlers.ts`). That needs internet access to bilakniha.cvut.cz. `npm run preview` does
**not** serve `/api`. In this app, `.claude/launch.json` starts the dev server for the browser
preview. There is no database and no Docker.

## Next action

1. **KOSapi access for FEL.** The user said on 2026-12-12 that they will arrange it. Because
   they are at FEL, their data is only in FEL's instance (`api-test.fel.cvut.cz/kosapi/v3`), and
   access there is requested from SVTI FEL. FIT's self-service registration would give only
   the catalogue. Once credentials are in `frontend/.env.local`, `GET /api/kos/status` must
   report `ok: true`. Then write the data endpoints in `server/kosapi.ts` against real
   responses (see "Ideas not built yet" in `docs/data-sources.md`).
2. **Check the iCal feeds against real links.** When the user pastes their HUB and Moodle URLs
   in settings, check what the This week card shows and adjust `server/ics.ts` if the real
   feeds differ from the synthetic samples.
3. **UI redesign from Claude Design.** The user finds the current UI generic and
   "AI-generated". A first version (artifact `59c560df-24ad-438f-98f5-2b1f826f2473`, five
   boards: Přehled, Plán, Detail předmětu, Výsledky, Poradce) was reviewed on 2026-12-12. The
   user is revising it and will send a new version; do not implement or restyle before then.
   - **Feedback for the user's revision:**
     - The 60 h weekly limit appears everywhere as a hard cap, but it was never confirmed
       (see Decisions).
     - The "Poradce" chat needs an LLM backend (Claude API key on Vercel, paid per use,
       grades sent to the API) and real SZŘ ČVUT and FEL rule texts; the rules it quotes are
       unverified placeholders.
     - Settings and first-run screens are missing.
     - Optional: a KOSapi offering status on plan cards and prerequisite warnings.
   - **Fixes to make when implementing, whatever the revision says:**
     - "Aktualizovat / Import z KOSu" can only mean a PDF upload; no available API returns
       grades.
     - Most "missing data" items are filled by Bílá kniha now.
     - Teaching hours must be read-only "from KOS", or the daily refresh overwrites them.
     - Add requisites, recommended semester, last offering and links to the course detail.
     - The design dropped the HUB/Moodle feeds; put them next to "Tento semestr".

4. **Deploy to Vercel, after the redesign** (decided 2026-12-12: hosting on Vercel, but the
   user wants to deploy only once the Claude Design redesign is in). This needs the user's own account. In Vercel,
   import the GitHub repo with **Root Directory `frontend`** and the Vite preset. The `api/`
   functions are picked up automatically. Bílá kniha and the feeds need no environment
   variables; KOSapi needs the `KOSAPI_*` variables from `frontend/.env.example`. Not verified yet: whether Vercel's function build accepts the `.ts`
   extension in `api/*.ts` → `../server/handlers.ts` imports, which the Node test runner
   requires. Check this on the first deploy. Then retire the ChatGPT Sites deployment and
   `frontend/.openai/hosting.json`.

## Decisions already settled

- **Commit straight to `main` and push** (user's choice, 2026-12-12). Make small, separate
  commits as work progresses, never one big commit at the end. It is a personal project with
  no review step.
- **Hosting goes to Vercel, not GitHub Pages.** Bílá kniha and KOSapi both refuse
  cross-origin browser requests, so a server-side function has to fetch them. KOSapi would
  also need a client secret, which cannot live in a static bundle. Pages would have allowed
  only build-time snapshots. Vercel rather than Cloudflare because parsing the 800 kB plan
  XML would exceed the 10 ms CPU limit of Cloudflare's free Workers.
- **Course data comes from Bílá kniha, not KOSapi** (2026-12-12). Bílá kniha's XML export is
  public and regenerated nightly from KOS. It has everything the catalogue needs, including
  P/PV/V roles, group limits and enrolment conditions, which KOSapi lacks. KOSapi needs a
  registered OAuth app and returns only Atom XML. It stays an option for semester-specific
  data and the student's own enrollments. Full comparison: `docs/data-sources.md`.
- **The catalogue refreshes itself once a day, after load** (`syncCatalogueNow` in `App.tsx`,
  `syncCatalogue` in `lib/sources.ts`), with undo. The source owns the catalogue fields: name,
  credits, role, group, season, extent, completion and links. The user owns self-study, notes,
  survey links and placements, and those are never touched. Compulsory and compulsory-elective
  plan courses that are missing get added unplaced. Electives (V) come in only through lookup
  by code. The bundled `CATALOGUE` in `catalogue.ts` remains the offline fallback and the
  seed for PDF imports.
- **Personal calendar feeds stay out of `StudyState`.** The HUB timetable and Moodle
  deadline links carry personal tokens, so they live under `semester-v2-feeds` (`lib/feeds.ts`)
  and never reach backups. `POST /api/feed` fetches only the two allowed endpoints. The
  This week card on the overview (`components/ThisWeek.tsx`) shows them.
- **Empty survey links get the Anketa results link** (`anketaLink` in `lib/sources.ts`), in the
  form Moodle FEL's course pages use. A link the user typed stays.
- **New Course fields are optional, so `schemaVersion` stays 2.** That covers `completion`,
  `range`, `nameEn`, `webLink`, `bkLink`, `requisites`, `recommendedSemester`, `offered` and
  `syncedAt`, plus `StudyState.catalogue`. Old data and backups validate unchanged.
- **Do not rebuild V2 from scratch.** The redesign changes the look. The data model, import
  and planning logic stay.
- **Details on demand, but the key numbers stay visible.** The user asked for much less on
  screen at once. In September 2026 they also said that hiding too much (weekly teaching
  hours in particular) under "Podrobnosti" went too far. Credits, weekly hours and the
  P/PV/V role stay on the semester cards. Do not add statistic cards or explanatory text
  without a reason.
- **Catalogue data and personal results are separate problems.** Do not assume that one API
  provides both. Today personal results come only from the KOS PDF transcript.
- **History and plans are separate.** Moving a course in a plan never changes a real KOS
  enrollment or grade. A plan (`placements: code → semester | null`) is one variant of the
  future, and all variants share the same history.
- **A new PDF import replaces the history snapshot** rather than appending to it. Plans and
  personal notes are kept.
- **`weekBudget: 60` is a number ChatGPT invented**, not the user's real capacity. Only "at
  least 20 hours of work a week" is confirmed. Never present 60 as their free time. A change to
  an explicit or "not set" value has been proposed but not ordered. It would touch the model,
  validation, migration and warnings, not just a label.
- **The study plan is BIO 2018** ([pl30018325](https://intranet.fel.cvut.cz/cz/education/bk/plany/pl30018325.html)),
  confirmed by the user on 2026-12-12. BIO has no 2024 plan; the only other one is 2026. The
  `confirmedProgramme` checkbox in settings is the user's own local setting. Do not flip it in their
  data.
- **Single student on purpose.** The programme, the start year and the four future semesters
  (`B261`, `B262`, `B271`, `B272`) are hard-coded. Generalising waits until there is a
  decision to serve other students.

## Findings worth keeping

- **Pass and fail rules.** Grades A–E pass. With Z/KZ completion, a Z with no grade can also
  mean a pass. F and N fail. A completed course's credits count once per code, from the
  successful enrollment. History keeps failed attempts as well as the later pass, and a
  course passed later must not still show as needing a repeat (e.g. `B2B31ZEOA`: F in 2025,
  E in 2026).
- **0-credit courses are real obligations**, e.g. the two English courses.
- **The PDF transcript has no P/PV/V role.** The role comes from the catalogue. Courses the
  catalogue does not know are marked unverified and can be edited.
- **The PDF parser reads text by column position**, not as one flat string. The grade column
  must be told apart from the "Uzav." column, which also holds an "A". Wrapped course names
  are supported. If the transcript has a credit total, the imported credits must match it or
  the import stops. Scanned/OCR PDFs are not supported. The PDF is parsed only in the
  browser, and the birth number (rodné číslo) in its header is never stored.
- **Unknown is not zero.** `selfStudy: null` means the workload is unknown and must never be
  shown as 0. `hoursKnown: false` marks unverified teaching hours. Teaching hours are
  converted with `lessonMinutes` (default 45): 16 × 45 min = 12 h. Self-study and work are in
  ordinary hours.
- **Group minimums implemented:** compulsory 126 cr / 25 courses; specialist compulsory
  electives (PV) 14 cr / 3; programming 6 cr / 1; introduction to engineering 4 cr / 1;
  English 2 courses at 0 cr; thesis 20 cr / 1; 180 cr in total. The programming and
  introduction PVs do **not** count towards the 14 PV credits. The app does not check full
  countability, elective maximums or prerequisites, so meeting the minimums is not official
  confirmation that the programme is complete.
- **Writes are guarded across tabs.** Before saving, state is validated and compared with the
  last storage snapshot seen, so a second tab cannot overwrite newer changes. Reset removes
  only the app's own storage key and has no undo.
- **Onboarding has no skip.** A name and then a successful PDF import (or a restore of a
  backup that contains results) are mandatory. Any study with `enrollments.length > 0` skips
  onboarding. There is no `onboardingComplete` flag.
- **V1 migration** maps V1 planning semesters 1–4 to `B261`, `B262`, `B271` and `B272`,
  normalises course codes (including codes taken from KOS URLs) and merges duplicates.
- **What Bílá kniha corrected in the hand-made catalogue:** the 18 compulsory electives had
  no extent at all, and `B4B36ZUI` has been a winter course since B261 (it was summer until
  B252). The thesis `BBAP20` has the extent `12S`, so it now shows 12 seminar hours a week.
  That is KOS's figure, not real contact teaching. More in `docs/data-sources.md`.
- **Planning context, September 2026 import** (a snapshot, not seed data): three courses were
  still to be repeated: Fyzika 2 `B3B02FY2`, Elektrická měření `B2B38EMBA` and Statistika a
  pravděpodobnost `B0B01STP`. The carried-over future plan was 20 / 20 / 17 / 20 credits,
  with the last semester only the thesis.

## Working with the user

- Talk to them in Czech, informally, briefly and concretely. Repository docs, including this
  file, are in English to match the shared handoff skills.
- They want real behaviour checked in a browser, not only the build.
- Make ordinary implementation choices yourself. Ask only about real product ambiguities.

## Known gaps

- `npm run lint` lints JS/JSX only, not TS/TSX, so a passing lint proves nothing about V2.
  `npm run build` (`tsc -b`) is the actual type check.
- There is no CI (`.github/workflows/` does not exist) and no end-to-end browser tests. The
  only automated tests are 10 unit tests on synthetic data in `frontend/tests/study.test.ts`.
- Several source files are extremely compact, with whole components on a handful of long
  lines (e.g. `CourseDialog.tsx`). Reformat a file only in a commit of its own, never mixed
  with a functional change.
- No accessibility audit has been done, and drag-and-drop does not work on touch screens.
  `TODO.md` is an old V1 mobile backlog, not the current plan.
- The live deployment is stale (see Working copy state) until hosting moves. Where no `/api`
  exists (Sites, Pages, `npm run preview`), lookups fail with a message and fall back to the
  bundled catalogue, and the daily refresh skips silently.

## Safety constraints

- **`npm run deploy` overwrites the public V1 site.** It runs `gh-pages -d dist` against
  `origin/gh-pages`. It is not how V2 is deployed, and nobody should run it casually.
- **The user's real data exists only in their browser**, in `localStorage` under the key
  `semester-v2-study`, separately for each origin. Localhost, Pages and Sites share nothing.
  Any change to `StudyState` (`schemaVersion: 2`) must migrate that data and never drop it.
  Test resets on a separate origin, never against their real plan.
- **Nothing personal goes into the repo, and the repo is public.** That rules out PDF
  transcripts, JSON backups, birth numbers, tokens and the KOSapi client secret. Tests use
  synthetic data. The KOSapi secret belongs only in the server environment (an env var or
  platform secret), never in the bundle or in a committed `.env`.
- **`/api` must stay a narrow read-only proxy.** It only fetches fixed paths on
  `bilakniha.cvut.cz` built from validated ids and codes (`PLAN_ID`, `COURSE_CODE` in
  `server/bilakniha.ts`), the two allowed feed endpoints (`checkFeedUrl` in
  `server/feeds.ts`), and KOSapi on `cvut.cz` (`kosConfig`). Never let a request choose the
  host or path, and never pass on the teachers' e-mails and staff numbers that the Bílá kniha
  XML contains.
- **KOSapi app credentials can read any FEL student's enrollments.** Any endpoint that
  returns personal KOS data must be gated. It must never take an arbitrary username from the
  request, because the Vercel URL is public.

## Environment traps that have cost time

- Vite runs on `127.0.0.1:5173` with `strictPort: true`. If a leftover dev server is still
  running, `npm run dev` fails instead of choosing another port.
- `npm test` relies on Node's built-in TypeScript stripping
  (`node --experimental-strip-types`), so it needs a current Node.
- Data is stored per origin, so a fresh origin always opens at onboarding and needs a PDF
  import or a backup restore.
- `vite.config.js` sets `base: './'`, and the favicon link is relative with `?v=2`, so the
  app works under the `/studyPlanner/` subpath and replaces the old cached icon. Keep both if
  the hosting or `index.html` changes.
