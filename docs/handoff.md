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

`main` is pushed to `origin/main`; there are no other local branches. As of 2026-12-12 it carries:
- **the Claude Design redesign**: every screen rebuilt, see "Code map";
- **the Poradce** study advisor on the Claude API;
- **the Bílá kniha catalogue**, the Anketa links, the calendar feeds and the KOSapi client;
- **the credit-rule checks** from the study regulations.

Two remote branches matter: `origin/gh-pages` is the built V1 served at
<https://luksanss.github.io/studyPlanner/>, and `origin/full-stack` is an abandoned April 2026
V1 experiment with an Express `backend/server.js`. That branch was never merged and V2 does
not depend on it.

**Live on Vercel since 2026-12-12:** <https://semester-planner-eta.vercel.app>.
- Project `luksanss/semester-planner`, linked from `frontend/` with the Vercel CLI. `.vercel/`
  is git-ignored.
- Build settings are pinned in `frontend/vercel.json`.
- Deploy with `cd frontend && npx vercel@69 deploy --prod`; a plain `deploy` gives a preview URL.
- The CLI login belongs to the user. It expired once and was renewed with
  `npx vercel@69 login`, a device flow the user approves.
- The GitHub repo is **not connected**: `vercel link` could not reach it, because the Vercel
  GitHub app has no access. Pushes therefore don't deploy until the user connects it in the
  Vercel dashboard (Project → Settings → Git).
- At the first deploy, `/`, `/api/plan`, `/api/search`, `/api/course`, `/api/kos/status`,
  `/api/feed` validation and `/api/advisor` (503 without a key) all answered correctly.
- The first index lookup after a cold start takes about 8 s, because it fetches the 3.9 MB FEL
  page; later lookups hit the cache.

The old ChatGPT **Sites** deployment from September 2026 (version 6, commit `0b6b089`,
`frontend/.openai/hosting.json`) still exists and only ChatGPT can change it. The user's real
data lives in *that* origin's localStorage. The Vercel origin starts empty, so they move by
uploading the KOS PDF again, or by exporting a JSON backup on Sites and restoring it on Vercel.
Remove `hosting.json` once the user retires Sites.

Local development: `cd frontend && npm ci && npm run dev` serves <http://127.0.0.1:5173/>.
- The same Vite dev server answers `/api/*` through a middleware in `vite.config.js` that loads
  `server/handlers.ts`. The middleware streams response bodies, which the advisor needs.
- `/api/*` needs internet access to bilakniha.cvut.cz.
- `npm run preview` does **not** serve `/api`.
- Secrets go in `frontend/.env.local` (git-ignored). Only the `KOSAPI_`, `ANTHROPIC_` and
  `ADVISOR_` variables are loaded, into the server process only. `frontend/.env.example`
  documents them.
- `.claude/launch.json` starts the dev server for this app's browser preview.
- There is no database and no Docker.

**Code map:**
- `src/App.tsx`: the shell and the only write path, `commit` (validate, cross-tab guard, one undo
  step). It also runs the daily catalogue refresh, the move warnings, reset, and recovery mode.
- Screens in `src/components/`:
  - `Overview`, `PlanView`, `ResultsView`, `SettingsView`;
  - `CoursePanel`, the side panel, which also handles adding a course;
  - `AdvisorView`;
  - `Onboarding`, plus `ImportDialog` and `ImportSteps`, shared by onboarding and the import
    dialog;
  - `Header`, `Modal` and `ui.tsx` (chips, bars, formatting).
- Screen-specific CSS lives in `src/styles/*.css`. The design system is `src/index.css`, which
  `main.tsx` loads before `App` so that component CSS wins.
- Pure logic in `src/lib/`:
  - `insights.ts`: timeline, progress, issues, credit rules, requisites, `zPrep`;
  - `plan.ts`, `course.ts`, `results.ts`, `settings.ts`: helpers for each screen;
  - `sources.ts`: Bílá kniha;
  - `feeds.ts`: calendars;
  - `advisor.ts`: the advisor context.
- Server in `server/`:
  - `handlers.ts` routes `/api/plan`, `/api/course`, `/api/search`, `/api/feed`,
    `/api/kos/status` and `/api/advisor`;
  - `bilakniha.ts`, `ics.ts`, `feeds.ts`, `kosapi.ts` and `advisor.ts`;
  - `knowledge/rules.ts` holds the rules digest.
- Each route also has a thin Vercel function in `api/`.
- Tests: `npm test` runs 97+ Node tests over `src/lib` and `server/`.

## Next action

1. **Finish the Vercel setup** (deployed 2026-12-12; see Working copy state).
   - The user sets the secrets themselves, then redeploys with `--prod`.
   - Connecting the GitHub repo is optional; without it, deploys go through the CLI.
   - `frontend/vercel.json` gives `api/advisor.ts` up to 300 s. The deploy accepted it.
   - Environment variables:
     - `ANTHROPIC_API_KEY`, and **`ADVISOR_ACCESS_TOKEN`**, otherwise anyone with the URL spends
       the user's API credit;
     - `KOSAPI_*`, once FEL access exists.
   - Verified: Vercel's builder rewrites the `.ts` import extensions to `.js` and the functions
     run.
   - Not verified yet: whether a streamed `Response` body works from a Vercel Node function. It
     can be checked once the advisor has a key.
2. **The advisor runs locally through the user's Claude Code** (decided 2026-12-12: the user
   doesn't want to pay for the API now).
   - With no `ANTHROPIC_API_KEY`, `npm run dev` answers Poradce through `claude -p` on the user's
     Claude subscription (team plan); see `server/advisor-claude-code.ts` and
     `server/advisor-mcp.ts`.
   - **Verified live 2026-12-12.** "Splňuju 40 kreditů za rok?" streamed back in 12 s. It
     called `get_rules`, cited SZŘ čl. 14 odst. 4, 5 and 7, and correctly said the odst. 5
     exception did not apply.
   - An isolation check found none of the user's `~/.claude/CLAUDE.md` instructions in the
     model's context, only the CLI's own environment notes. That is the model's own report.
   - If the CLI login expires, it needs `claude auth login` in a terminal, a browser flow that
     ends with pasting a code. The desktop app's sign-in is separate.
   - On Vercel the advisor still needs an API key (point 3).
3. **API key, when the user wants the advisor on the website.**
   - The user puts `ANTHROPIC_API_KEY` in `frontend/.env.local` and restarts the dev server.
   - Nothing has called Claude live yet: no real answers have been seen, the cache hit rate is
     unknown, and the stop button has not been tried against a real stream. Neither has the
     refusal fallback, which uses beta `server-side-fallback-2026-07-01` in `server/advisor.ts`;
     drop it if the API rejects the beta.
   - Unmeasured cost estimate: a few cents for a rules question, about 10–40 cents for a course
     recommendation.
4. **KOSapi access for FEL.** The user is sending the request to Jakub Jirůtka (SVTI FEL,
   jirutjak@cvut.cz, the contact on the KOSapi wiki's "KOSapi FEL" section). The email was
   drafted in the 2026-12-12 session; it asks for read-only course instances and the user's
   own enrollments.
   - FIT's self-service registration would give only the catalogue, so it is no substitute.
   - When credentials are in `.env.local`, `GET /api/kos/status` must report `ok: true`.
   - Then write the data endpoints in `server/kosapi.ts` against real responses, behind an
     access check (see Safety constraints).
   - The redesign's "vypsáno · 112/150 / zatím nevypsáno / plno" chips on plan cards are the
     first consumer.
5. **Check the iCal feeds against real links.** When the user pastes their HUB and Moodle URLs
   in Nastavení → Kalendáře, compare what Přehled → Tento semestr (Dnes, Termíny) and the
   course panel show with the real calendars. Adjust `server/ics.ts` if the real feeds differ
   from the synthetic samples.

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
  and never reach backups. `POST /api/feed` fetches only the two allowed endpoints.
  `components/useFeeds.ts` loads them once per page. The overview's Dnes and Termíny cards
  and the course panel show them.
- **The redesign is the Claude Design artifact `59c560df-24ad-438f-98f5-2b1f826f2473`**
  (the second version, with Nastavení, Onboarding 1–3 and Stavy; implemented 2026-12-12).
  - "Nahrát nový výpis (PDF)" is the only way to update results, because no API gives grades.
  - Catalogue facts are read-only with a "KOS" mark. The exception is courses where KOS gives
    no weekly hours (BBPROJ4 "4s"): the user may enter those by hand, which sets
    `hoursSource: 'user'`, and the refresh keeps them.
  - The onboarding no longer promises "plán ti sestavím sám"; the app does not build a plan
    automatically.
- **The weekly limit is optional** (`settings.weekBudget: number | null`, starts unset).
  `migrate` in `model.ts` turns a stored 60, the ChatGPT default, into "not set" exactly once,
  recorded in `StudyState.migrations`. A 60 the user types later stays.
- **Poradce runs on the Claude API**, server-side only (`server/advisor.ts`, `claude-opus-5-5`
  by default, overridable with `ADVISOR_MODEL`).
  - The browser builds a compact context (`lib/advisor.ts`): grades per semester, credits per
    year, the plan, groups, the limit and stated interests. It leaves out the name, teachers and
    dates. **Grades do go to Anthropic.** On 2026-12-13 the user asked to remove the disclaimer and privacy lines under the chat input; only the login hint and the remembered preferences remain there.
  - Tools: catalogue search, a course's syllabus from Bílá kniha, `get_rules`, and suggestion
    cards whose facts come from Bílá kniha, not from the model.
  - Conversations live under `semester-v2-advisor` and never reach backups; a reset clears them.
- **Study rules come only from the regulation texts.** `server/knowledge/rules.ts` is a digest in
  our own words, with every rule cited by article; the full texts are not in the repo. Sources
  and gaps are in `docs/data-sources.md`. When a document changes, update the digest and its
  citations together; a test enforces that every rule is cited.
- **Empty survey links get the Anketa results link** (`anketaLink` in `lib/sources.ts`), in the
  form Moodle FEL's course pages use. A link the user typed stays.
- **New fields are optional, so `schemaVersion` stays 2.**
  - On Course: `completion`, `range`, `nameEn`, `webLink`, `bkLink`, `requisites`,
    `recommendedSemester`, `offered`, `syncedAt` and `hoursSource`.
  - On StudyState: `catalogue` and `migrations`.
  - Old data and backups validate unchanged.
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
- **KOS enrolments go into the plan on import** (`importPlanEffect` in `lib/imports.ts`,
  user's request, 2026-12-12). Every enrolment without a result in a planning semester
  (B261–B272), including pre-enrolled future ones, is placed in its semester.
  - An empty plan (first import) is filled in place.
  - A plan the user has already shaped is never overwritten. A new variant "Podle KOSu {date}"
    gets the enrolments and becomes active; the old plans stay as they were.
  - A transcript that changes nothing adds no variant. The import preview says which case
    applies.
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
- **The 40-credit rule, as the regulations really say it.**
  - SZŘ ČVUT čl. 14 odst. 4 requires 40 credits in every academic year after the first;
    missing it ends the study.
  - Odst. 5 lets the dean *set another number* when fewer than 40 credits are missing to 180.
    It is discretionary, not automatic. The user remembered it as "20 compulsory credits", which
    is wrong.
  - FEL notice 4/2016 bod 2: with only the thesis and at most 30 more credits left, two thirds
    of the enrolled credits are enough.
  - FEL SD_2026_04 čl. 2.1.2 and 2.1.4: every semester needs 20–40 enrolled credits.
  - `yearChecks` and `issues` in `insights.ts` implement all of this.
  - With the September plan (20 / 20 / 17 / 20), the final year 2027/28 falls under the 2/3
    rule and is not flagged.
- **A course can be enrolled at most twice** (SZŘ čl. 6 odst. 5). Failing a compulsory or
  compulsory-elective course on the second enrolment ends the study (čl. 9 odst. 3, čl. 10
  odst. 5). That is the course panel's "poslední pokus".
- **Requisite groups such as "BEZBM" can't be resolved.** `checkRequisites` reports them as
  "unknown", and the panel says "nelze ověřit" rather than "splněno". It looks like the
  safety-training group, but that is not confirmed.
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
- There is no CI (`.github/workflows/` does not exist) and no end-to-end browser tests. The unit
  tests cover `src/lib` and `server/`, not the components.
- Some pre-redesign files are still extremely compact, with whole modules on a handful of long
  lines: `model.ts`, `imports.ts`, `storage.ts`, `catalogue.ts`. Reformat a file only in a commit
  of its own, never mixed with a functional change.
- No KOS PDF has gone through the new onboarding or import dialog; their preview logic is
  unit-tested with synthetic data. The advisor has not run against the live API. The feeds have
  not been tried with real links.
- Drag and drop does not work on touch screens. In the course panel, the semester select is the
  keyboard and touch path.
- With two tabs of the app open, a write in one shows "Data se změnila v jiné kartě" in the
  other. That is the intended guard, but it is noisy, because the daily catalogue refresh on
  load also writes.
- The live deployment is stale (see Working copy state). Where no `/api` exists (Sites, Pages,
  `npm run preview`), lookups fail with a message and fall back to the bundled catalogue, and
  the daily refresh skips silently.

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
- **The advisor spends the user's Anthropic credit and receives their grades.** On any public
  deployment, set `ADVISOR_ACCESS_TOKEN` and a spend limit in the Claude Console.
  `ANTHROPIC_API_KEY` lives only in `.env.local` or the platform's environment, never in the
  bundle or the repo.
- **In recovery mode** (stored data unreadable), the in-memory state is a blank placeholder.
  "Stáhnout zálohu" then downloads the raw stored record (`exportRaw`), and no undo leads back
  to the placeholder.

## Environment traps that have cost time

- **The Claude app's preview server is not a place to leave the app running for the user.**
  The desktop app stops dev servers started with `preview_start`. If that happens mid-answer,
  the user's page loses `/api`, Vite reloads it once a server is back, and the advisor answer
  that was streaming shows as interrupted. For the user's own use, run `npm run dev` in their
  terminal; the 2026-12-13 session did that.

- Vite runs on `127.0.0.1:5173` with `strictPort: true`. If a leftover dev server is still
  running, `npm run dev` fails instead of choosing another port.
- `npm test` relies on Node's built-in TypeScript stripping
  (`node --experimental-strip-types`), so it needs a current Node.
- Data is stored per origin, so a fresh origin always opens at onboarding and needs a PDF
  import or a backup restore.
- `vite.config.js` sets `base: './'`, and the favicon link is relative with `?v=2`, so the
  app works under the `/studyPlanner/` subpath and replaces the old cached icon. Keep both if
  the hosting or `index.html` changes.
