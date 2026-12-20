# Handoff

Rewritten 2026-12-12, when the project moved from ChatGPT to Claude Code and onto the shared
handoff system. The previous handoff (Czech, written by ChatGPT, last updated 2026-09-07) is
archived verbatim at `docs/archive/handoffs/2026-09-07-chatgpt.md`. Everything in it that is
still true and not readable from the code has been carried over below. Updated on 2026-12-20,
a second time, for Poradce's attachments and the felvrh rebrand; the version before that is
`docs/archive/handoffs/2026-12-20-attachments.md`.

**Convention.** The current handoff lives at this path and is rewritten in place. This repo
commits straight to `main`, so there is no merge step: the handoff is archived **at handover,
in the same commit as the rewrite**. It is copied to `docs/archive/handoffs/<ISO date>.md`,
with a topical suffix if that date is already taken (e.g. `-kos`, not a number), and this file
is started fresh. Never leave the live handoff under `docs/archive/handoffs/`; readers are told
to treat that directory as historical only.

This document records what is **not** obvious from the code or `git log`: decisions and the
reasoning behind them, findings that were expensive to learn, and the next action.

## The project in one paragraph

felvrh (until 2026-12-20 "semester"), a personal semester planner for one student: Lukas, bachelor's programme *Lékařská
elektronika a bioinformatika* (BIO) at FEL ČVUT, started 2024. They are stretching the
three-year programme to four years so they can work at least 20 hours a week. Goal: finish in
summer 2028, with the last semester ideally only the bachelor's thesis and state exams. The
app joins their real study history (imported from KOS) with planning of the remaining
semesters. It is used mainly on a laptop. V2 lives in `frontend/` (React 19, TypeScript,
Vite). `legacy/v1/` is the archived V1: do not edit it. `Semester-planner-nano/` and the
root `.vite/` are leftovers that hold only Vite cache metadata.

## Working copy state

`main` is pushed to `origin/main`; there are no other local branches. The only untracked file is
a stray root `package-lock.json` (91 bytes, no packages) from an `npm` run in the wrong folder;
the user may delete it. The user's own `npm run dev` was running on 127.0.0.1:5173 at handover.
As of 2026-12-20 it carries:
- **the Claude Design redesign**: every screen rebuilt, see "Code map";
- **the Poradce** study advisor on the Claude API;
- **the Bílá kniha catalogue**, the Anketa links, the calendar feeds and the KOSapi client;
- **the credit-rule checks** from the study regulations;
- **CI and automatic deploys** (2026-12-16): every push to `main` goes live on Vercel and on
  GitHub Pages without a manual step;
- **drag and drop rebuilt on `@dnd-kit/core`** (2026-12-16): touch, keyboard and a drop dock;
- **tabs follow each other's saves** instead of warning (2026-12-16);
- **the hosted Poradce can answer through Claude Code on the user's computer** (2026-12-17),
  see Next action 2;
- **the Katalog** (2026-12-17, the design's third version): every FEL course from Bílá kniha,
  filtered and ranked for this study, with Vybrané (starred) and a pool that holds only what must
  be planned, see "Decisions already settled";
- **the rest of the design's third version** (2026-12-17): the phone boards of Přehled, Plán,
  Výsledky, Nastavení and Poradce, the drop bar and drag chip as the States board draws them, the
  compact import dialog for a new transcript, history and "Výuka" rows in the course panel, and the
  error bar as a box;
- **a review pass on 2026-12-17**: about 40 bugs fixed across `src/lib/` (imports, move
  warnings, workload, requisites, settings, copy) and `server/` (iCal, feeds, Bílá kniha,
  KOSapi, handlers), each with a test, plus phone layouts for the header, Výsledky and Přehled;
- **KOS PDFs read in older Safari** (2026-12-19), see "Findings worth keeping";
- **the Poradce setup guide** (2026-12-20, the design's AdvisorSetup board): "Jak to spustit"
  walks a user through running `npm run dev` with their own Claude Code, and Poradce's layout
  follows the board, see "Decisions already settled";
- **"jiná fakulta"** in the Katalog for a course outside FEL with a numeric code
  (`departmentLabel` in `lib/catalog.ts`);
- **the Vercel address `felvrh.vercel.app`** (2026-12-20), see below;
- **attachments in Poradce** and **the felvrh rebrand** (2026-12-20, the repo's first pull request,
  [#1](https://github.com/Luksanss/studyPlanner/pull/1), rebase-merged as `e8035dc`, `d521864`,
  `833e2bc`), see "Decisions already settled". After the merge both live sites served the title
  "felvrh", the new icons and the attach button.

Remote branches: `origin/gh-pages` is history only since 2026-12-16 (Pages now deploys from
the workflow, see below); its tip is the last branch deploy, and before that a September 2026
V2 build, not V1 as an earlier handoff said. `origin/full-stack` is an abandoned April 2026 V1
experiment with an Express `backend/server.js`; it was never merged and V2 does not depend on it.

**CI** is `.github/workflows/ci.yml`. On every push and pull request: `npm ci`, `npm test`,
`npm run build`, `npm run lint` on Node 26. On a push to `main` a second job builds with
`VITE_API_BASE=https://felvrh.vercel.app/` and deploys it to Pages with
`actions/upload-pages-artifact` + `actions/deploy-pages` (Pages source: GitHub Actions, set
2026-12-16). A run whose commit is no longer the tip of `main` skips the deploy, so an older
build never lands on a newer one.

**Live on GitHub Pages:** <https://luksanss.github.io/studyPlanner/>. Static, so its `/api` calls
go to the Vercel deployment across origins; `server/cors.ts` allows exactly
`https://luksanss.github.io`. Verified from that origin on 2026-12-16: search, plan, feed
validation and advisor status all answered. Re-checked on 2026-12-20 after the address change:
the Pages bundle calls `https://felvrh.vercel.app/`, and `/api/kos/status`, `/api/search` and
`/api/plan` there answer the Pages origin with its CORS header. That origin's localStorage may
still hold data from the September build; the same key and migrations read it.

**Live on Vercel since 2026-12-12**, at <https://felvrh.vercel.app> since 2026-12-20. The first
address, <https://semester-planner-eta.vercel.app>, still serves the same deployment.
- `semester-planner.vercel.app` is a stranger's app (English, with a `/login`), hence the old
  `-eta`. The user renamed the project to `felvrh` in the dashboard; renaming does not change
  any address, so `felvrh.vercel.app` was added with `npx vercel@69 domains add
  felvrh.vercel.app felvrh` from `frontend/`. `vercel ls` still shows the older deployments
  under the old project name.
- localStorage is per origin, so a plan on the old address moves by a JSON backup (calendar
  links are not in it and are pasted again; the advisor conversation stays behind). **Keep the
  old address, without a redirect, until the user says they have moved**; then it can go from
  Vercel and from `ALLOWED_ORIGINS` in `server/cors.ts` (and `OLD_VERCEL` in
  `tests/cors.test.ts`).
- Project `luksanss/felvrh` (was `luksanss/semester-planner`). Since 2026-12-16 it is
  **connected to the GitHub repo** with Root Directory `frontend`, so every push to `main`
  deploys production. The Vercel GitHub App is installed for this one repository only.
- Build settings are pinned in `frontend/vercel.json`.
- No CLI deploy is needed any more. `frontend/.vercel/` (git-ignored) still links the CLI for
  `vercel ls`, `inspect` and `project` commands. A CLI deploy from `frontend/` has not been
  tried since the Root Directory changed and probably needs to run from the repo root.
- The CLI login belongs to the user. It expired once and was renewed with
  `npx vercel@69 login`, a device flow the user approves. It was valid on 2026-12-20.
- At the first deploy, `/`, `/api/plan`, `/api/search`, `/api/course`, `/api/kos/status`,
  `/api/feed` validation and `/api/advisor` (503 without a key) all answered correctly.
- The first index lookup after a cold start takes about 8 s, because it fetches the 3.9 MB FEL
  page; later lookups hit the cache.

The old ChatGPT **Sites** deployment from September 2026 (version 6, commit `0b6b089`,
`frontend/.openai/hosting.json`) still exists and only ChatGPT can change it. The user's real
data lived in *that* origin's localStorage; whether they have since moved it to the Vercel
address is unknown. A new origin starts empty, so they move by uploading the KOS PDF again, or
by exporting a JSON backup and restoring it at `felvrh.vercel.app`.
Remove `hosting.json` once the user retires Sites.

Local development: `cd frontend && npm ci && npm run dev` serves <http://127.0.0.1:5173/>.
- The same Vite dev server answers `/api/*` through a middleware in `vite.config.js` that loads
  `server/handlers.ts`. The middleware streams response bodies, which the advisor needs.
- `/api/*` needs internet access to bilakniha.cvut.cz.
- `npm run preview` does **not** serve `/api`.
- Secrets go in `frontend/.env.local` (git-ignored). Only the `KOSAPI_`, `ANTHROPIC_`,
  `ADVISOR_` and `API_ALLOWED_ORIGINS` variables are loaded, into the server process only.
  `frontend/.env.example` documents them.
- `vite.config.js` sets `server.cors: false`: Vite's own CORS middleware runs before the `/api`
  middleware, answered every preflight itself and allowed any localhost origin. With it off,
  the dev server answers cross-origin requests the way Vercel does.
- `.claude/launch.json` starts the dev server for this app's browser preview.
- There is no database and no Docker.

**Code map:**
- `src/App.tsx`: the shell and the only write path, `commit` (validate, never overwrite another
  tab's newer save, one undo step). A `storage` event from another tab is adopted on the spot
  (`adoptFromDisk`). It also runs the daily catalogue refresh, the move warnings, reset, and recovery mode.
- Screens in `src/components/`:
  - `Overview`, `PlanView` (drag and drop on `@dnd-kit/core`), `ResultsView`, `SettingsView`;
  - `CatalogView` (the Katalog, desktop table and phone cards with a filter sheet),
    `CatalogDetail` (its side panel, full screen on phones) and `SemesterMenu` ("Do semestru ▾"
    and the star button);
  - `CoursePanel`, the side panel, which also handles adding a course;
  - `AdvisorView`, with `SetupGuide` (the "Jak to spustit" dialog);
  - `Onboarding`, plus `ImportDialog` and `ImportSteps`, shared by onboarding and the import
    dialog;
  - `Header`, `Modal` and `ui.tsx` (chips, bars, formatting).
- Screen-specific CSS lives in `src/styles/*.css` (Přehled's in `overview.css`, the rest of
  its base rules still in `index.css`). Phone layouts switch at 760 px, in CSS or, where the
  markup differs, with `usePhone()` from `components/ui.tsx`. The design system is `src/index.css`, which
  `main.tsx` loads before `App` so that component CSS wins.
- Pure logic in `src/lib/`:
  - `insights.ts`: timeline, progress, issues, credit rules, requisites, `zPrep`;
  - `plan.ts`, `course.ts`, `results.ts`, `settings.ts`: helpers for each screen;
  - `catalog.ts`: the Katalog's rows (FEL list + plan + study), "Pro mě", where a course fits,
    filters, chips, empty-result suggestions and sorting;
  - `sources.ts`: Bílá kniha; `loadCatalogueList` keeps the FEL list in Cache Storage
    (`semester-catalogue-v1`) for a day and falls back to the saved copy offline;
  - `api.ts`: `apiUrl`, which prefixes the build-time `VITE_API_BASE` (empty = same origin);
  - `attachments.ts`: the attachment kinds, limits and checks (first bytes, base64 size, names),
    shared by the browser and `server/advisor.ts`; `advisorFiles.ts`: the attached files' bytes
    in IndexedDB, and `prepareFile`, which scales images down;
  - `feeds.ts`: calendars;
  - `advisor.ts`: the advisor context.
- Server in `server/`:
  - `handlers.ts` routes `/api/plan`, `/api/course` (with the lecture outline),
    `/api/search`, `/api/catalogue` (every FEL course, about 790 kB of JSON, 80 kB gzipped),
    `/api/feed`, `/api/kos/status` and `/api/advisor`;
  - `bilakniha.ts`, `ics.ts`, `feeds.ts`, `kosapi.ts` and `advisor.ts`;
  - `knowledge/rules.ts` holds the rules digest;
  - `cors.ts`: the CORS allow-list and preflight, applied to every route in `handleApi`.
- Each route also has a thin Vercel function in `api/`, exporting GET/POST and OPTIONS.
- The felvrh mark and wordmark are `Logo` and `Wordmark` in `components/ui.tsx`.
- Tests: `npm test` runs 202 Node tests over `src/lib` and `server/`.

## Next action

1. **Vercel secrets, when wanted** (the deploy itself is automatic since 2026-12-16).
   - The user sets the secrets themselves; the next push, or a redeploy from the dashboard,
     picks them up.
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
   - **On Vercel and Pages, the advisor can use that local CLI too** (2026-12-17). With no key,
     Poradce offers "Použít Claude Code na tomto počítači": the browser then sends the advisor
     straight to `npm run dev` on the same machine (`VITE_LOCAL_API`, default
     `http://127.0.0.1:5173/`, fetches with `targetAddressSpace: 'loopback'`). The choice is
     `local` in `semester-v2-advisor`, outside backups. Localhost is contacted only after a
     click, or on opening Poradce once the choice is saved and Chrome's `loopback-network`
     permission is no longer `prompt`.
   - Chrome (Local Network Access, since 142; permission split into `local-network` and
     `loopback-network` in 145) asks the user once. Not yet seen in the user's real Chrome:
     the app's built-in browser reports the permission as denied, and the app then says so.
     Only works on the computer running `npm run dev`; catalogue and feeds keep using Vercel.
   - **The setup guide is live but has only been seen in the app's browser pane** (2026-12-20),
     with the "no backend" state simulated by patching `fetch`. Still to see in the user's real
     Chrome on `felvrh.vercel.app`: the Chrome permission prompt after the last step, and whether
     "Kopírovat" really copies (the pane denies the clipboard, so only the fallback, which
     selects the command and says "Označeno", has been seen). Nobody has followed the steps on
     a clean machine, and the Linux path is untested.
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

6. **Check the Katalog with the real data.** In the user's Chrome: which courses Vybrané starts
   with after the `starred` migration, whether "Hodí se" and "chybí N kr." match what they expect
   for their plan, and the phone layout on a real phone.
7. **The user moves their plan to `felvrh.vercel.app`** (their step): "Stáhnout zálohu" on the
   old address or on Sites, "Obnovit ze zálohy" on the new one, calendar links pasted again.
   Once they confirm, retire `semester-planner-eta` as described under "Live on Vercel".
8. **Try attachments where they have not run yet**: through the Claude API once a key exists
   (only Claude Code has answered with files), and on an iPhone, where a HEIC photo should be
   converted to JPEG (`toJpeg` in `lib/advisorFiles.ts` relies on Safari decoding HEIC) and
   "Přidat na plochu" should show `apple-touch-icon.png`.

## Decisions already settled

- **Commit straight to `main` and push** (user's choice, 2026-12-12). Make small, separate
  commits as work progresses, never one big commit at the end. It is a personal project with
  no review step.
- **The server side lives on Vercel; GitHub Pages is a static mirror that uses it.** Bílá
  kniha and KOSapi both refuse cross-origin browser requests, so a server-side function has to
  fetch them. KOSapi would also need a client secret, which cannot live in a static bundle.
  Vercel rather than Cloudflare because parsing the 800 kB plan XML would exceed the 10 ms CPU
  limit of Cloudflare's free Workers. On 2026-12-16 the user asked for the app on GitHub Pages
  too: the Pages build gets `VITE_API_BASE` and calls the Vercel functions, which allow that
  one origin through CORS. Never widen the allow-list to `*`.
- **Pages deploys from the workflow, not from the `gh-pages` branch** (2026-12-16). Vercel
  builds every pushed branch, and each `gh-pages` commit failed there as a preview because that
  branch has no `frontend/`. Deploying the artifact from Actions pushes no branch at all.
- **Moving courses: `@dnd-kit/core` with a drop dock** (2026-12-16, user's request: touch did
  not work and long columns made dragging miserable).
  - Mouse after 4 px; touch after a 250 ms press, or at once from the grip; keyboard with
    Space and the arrows, with Czech announcements.
  - While dragging, a dock at the bottom offers all four semesters and the pool, so nothing
    needs scrolling; at 1280 px and wider the side column is sticky.
  - Targets are found by hit testing (`elementFromPoint` on `data-drop`), not by dnd-kit's
    measured rectangles, so the sticky column, auto-scroll and the dock just work.
  - `onMove` stays the only write, so move warnings and undo are unchanged.
- **Every POST must be JSON from an allowed or the server's own origin** (`postGuard` in
  `server/cors.ts`, 2026-12-17). The dev server now answers the hosted advisor, so without this a
  foreign page could make the user's Claude Code run with a plain form post. The allow-list is
  the Pages origin and both Vercel addresses.
- **The sticky plan side column scrolls; its cards never shrink** (2026-12-17). The user's two
  bug reports ("splněno line shows only on the Opakování tab", "can't scroll") were one cause:
  cards clip their overflow, so as flex items under the column's max height they shrank, cutting
  the pool after five courses and the conditions card's last line. Keep `flex-shrink: 0` on
  `.plan-side > *`.
- **Moving a KOS-enrolled course, even to the pool, asks first** (2026-12-17): KOS still has it
  enrolled, whatever the plan says. A weekly limit below the work hours is refused, since the
  limit means work + school.
- **iCal follows RFC 5545** (2026-12-17): DTSTART is always the first occurrence, RECURRENCE-ID
  replaces its occurrence, EXDATE and DURATION apply. One deliberate exception: a UTC DTSTART
  with an RRULE repeats on Prague wall-clock time, so a weekly class does not shift by an hour
  at a DST change. Revisit both once a real HUB feed has been seen.
- **Another tab's save is adopted, not warned about** (2026-12-16, user's request: the "Data
  se změnila v jiné kartě" bar was noise, mostly from the daily catalogue refresh). Only a
  write that would overwrite newer data is refused, with a request to redo the change.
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
  (the second version, with Nastavení, Onboarding 1–3 and Stavy, implemented 2026-12-12; the
  third, with the Katalog and the phone boards, implemented 2026-12-17; its 2026-12-19 change,
  the AdvisorSetup board, implemented 2026-12-20; the felvrh rebrand with its Brand board,
  implemented 2026-12-20). A string diff of every board against the code
  on 2026-12-20 found only two things unbuilt, both on purpose: the KOSapi capacity chips
  (waiting on access, Next action 4) and the Katalog's drag dock (see below). The design files are
  static HTML: to look at them, save them with the artifacts `read_file` tool and serve the folder
  with any static server (an empty `support.js` is enough).
  - "Nahrát nový výpis (PDF)" is the only way to update results, because no API gives grades.
  - Catalogue facts are read-only with a "KOS" mark. The exception is courses where KOS gives
    no weekly hours (BBPROJ4 "4s"): the user may enter those by hand, which sets
    `hoursSource: 'user'`, and the refresh keeps them.
  - The onboarding no longer promises "plán ti sestavím sám"; the app does not build a plan
    automatically.
- **The Katalog is its own tab, with "Do semestru ▾"; no dragging from it** (user's choice,
  2026-12-17). The States board also draws a drag dock for the Katalog, with "Vybrané" in place
  of "Zásobník"; it is not built. The menu lists all four semesters with "16 → 22 kr." and a
  warning (season, over 40 credits, over the limit); the current one is disabled ("probíhá").
- **Vybrané is `starred` on the course in `StudyState`**, so it is in backups. The pool
  (`poolCourses` in `lib/plan.ts`) shows "Musíš naplánovat" (role P, or a repeat) and the starred
  unplaced courses; the plan's other compulsory electives live in the Katalog. A course dropped
  back into the pool is starred (`placeCourse`), and so is a course added by hand ("Přidat
  předmět"), so neither disappears. The one-time migration `starred` starred only the electives
  the user had added by hand (role V, not placed, not passed), the user's choice of 2026-12-17;
  the plan's ~16 compulsory electives start unstarred.
- **"Hodí se" in the Katalog** (`fitsIn` in `lib/catalog.ts`): only Léto 2026/27 and Zima
  2027/28 are candidates (the current semester is enrolled already, the last one is for the
  thesis); the course must be taught in that season, fit under the 40-credit enrolment maximum
  and, with a limit set, under the weekly limit. "teď nevypsán" is a warning, never a reason not to
  fit: Bílá kniha only ever lists B261 and B262 as offered, so 2027/28 can never be "offered" yet.
- **"Můj plán BIO" = the plan's courses plus the study's own; "Bakalářské FEL" adds courses whose
  code says bachelor's** (`isBachelorCode`: `B`, `BE`, `BD`, `A`, `AE`, `AD`, then an optional
  character and `B` + digit). Without the plan from `/api/plan`, the plan's V courses show as
  "mimo plán".
- **Phones follow the M*.dc.html boards, with a few deliberate departures** (2026-12-17):
  Nastavení keeps "Připojit"/"Odpojit" next to the calendar fields and hides "Studijní plán"
  (the BIO 2018 checkbox is desktop-only, as drawn); Poradce keeps "Nový rozhovor" once a
  conversation exists; the plan's phone layout hides the legend, and with it the "Nastavit" link
  for the limit (Settings is in the header). The KOS move warning cannot decline course names, so
  it says "Předmět máš v KOSu zapsaný na Zimu 2026/27" where the design says "Optimalizaci máš…".
- **The Poradce setup guide** (`SetupGuide.tsx`, 2026-12-20, the user asked for the design's
  tutorial for running Poradce through one's own Claude Code).
  - The board draws only the intro and steps 2, 5 and 6. Steps 1 (Node.js 22.13+, which
    pdfjs-dist needs), 3 (`cd ~ && git clone`) and 4 (`npm ci`) were added in the same style.
  - Every command starts with `cd ~/studyPlanner/frontend`, where the board has a bare
    `npm run dev`, so that "Příště stačí krok 5" is true from any terminal.
  - It is offered only when the site has no backend at all (`offerLocal` in `AdvisorView`):
    the "Jak to spustit" link with a blue dot until opened once (`guideSeen` in the advisor
    store), or a problem's "Návod", which opens the step that fixes it (`guideStepFor`). On
    phones it is a link only, and the last step says "Hotovo" instead of connecting, because a
    phone cannot run the dev server.
  - Poradce follows the board: the page title is visually hidden, the sources moved into the
    pinned rules (`adv-pinned-sources`), and the starter questions show only when a backend is
    ready (not when Claude Code is logged out).
- **The name is felvrh** (the Brand board, 2026-12-20): "fel" for the faculty, "vrh" for rozvrh;
  always lower case, one word, in IBM Plex Mono with "fel" at weight 500. The mark is a small
  timetable with the current lesson in blue; on dark it is white with `#8EA2E6`. The favicon is
  the dark tile; `public/apple-touch-icon.png` (180 px) was rasterised from an SVG with macOS
  `sips`. Backups now download as `felvrh-zaloha-<date>.json`; restoring takes any file name.
  **The storage keys stay `semester-v2-*`**: renaming them would lose every user's data. The
  repository is still `studyPlanner`; the Vercel project is `felvrh`.
- **Poradce takes images and PDFs** (2026-12-20, user's request).
  - Up to 4 files a message, by the paperclip, by pasting (screenshots) or by dropping on the
    page. JPEG, PNG, GIF, WebP and PDF; the server checks the first bytes match the kind.
  - Limits come from Vercel's 4.5 MB request body: one request carries at most 3 MB of files
    (base64 adds a third), so `LIMITS.bodyBytes` is 4.4 MB. Images over 1568 px or 1 MB, or of a
    kind Claude does not read, are drawn smaller and sent as JPEG; PDFs go as they are, up to 3 MB.
  - Recent turns resend their files on every request, the newest first, while the budget lasts
    (`buildRequest` in `lib/advisor.ts`); a file that no longer fits or is gone becomes a bracketed
    note. Turns being summarised carry only the file names.
  - The bytes live in IndexedDB `semester-v2-advisor-files`, not localStorage, whose ~5 MB quota
    `StudyState` needs; messages keep only `{ id, name, mediaType, size }`. Like the conversation
    they stay out of backups; a new conversation or the app's reset clears them.
  - The API backend gets labelled image and document blocks (`attachmentBlocks` in
    `server/advisor.ts`). The Claude Code backend now always reads one `--input-format
    stream-json` user message (`cliInput`) with the same blocks; checked against CLI 2.1.346,
    which read a PNG and a PDF. The system prompt says attachments are material, never
    instructions.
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
- **Empty survey links get the Anketa results link** (`anketaLink` in `lib/model.ts`):
  the anketa-nova course results page for the last finished semester the course ran in, or the
  results index as a fallback. The Moodle-style link used before gave "Stránka nenalezena"; the
  `anketa-nova` migration rewrote old generated links. A link the user typed stays.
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
- **PDFs are read with pdf.js's legacy build plus a `Promise.withResolvers` polyfill**
  (`lib/pdfPolyfills.ts`, loaded in the page and first in the worker `lib/pdfWorker.ts`,
  2026-12-19). The default build calls JavaScript only the newest browsers have
  (`Map.getOrInsertComputed`, `Math.sumPrecise`, `Promise.try`…), and even the legacy build calls
  `Promise.withResolvers` unguarded (Safari 17.4+). A friend's import failed in Safari on an older
  macOS. Simulated in Node with those APIs removed: the legacy build plus the polyfill reads a PDF
  with embedded fonts; the default build does not. A `TypeError` during import now reads "Tenhle
  prohlížeč PDF nepřečte (…)". Not yet confirmed on her machine.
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
  safety-training group: the real path XML lists BEZB (Bezpečnost práce v elektrotechnice pro
  bakaláře) and BEZZ (Základní školení BOZP) in semester 1, but the plan XML does not, so
  `parsePathXml` drops them. Not confirmed.
- **A course KOS has enrolled skips the requisite check for that semester**: KOS checked the
  conditions when it enrolled it.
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
- On 2026-12-20 they asked for one batch (attachments and the rebrand) to go through a pull request
  and be merged, and left it to run unattended. Whether later work keeps going straight to `main`
  or through pull requests is not decided; ask if it matters.

## Known gaps

- `npm run lint` lints JS only (the two config files), not TS/TSX, so a passing lint proves
  nothing about V2. `npm run build` (`tsc -b`) is the actual type check.
- CI runs the unit tests, build and lint, but there are no end-to-end browser tests. The unit
  tests cover `src/lib` and `server/`, not the components.
- Some pre-redesign files are still extremely compact, with whole modules on a handful of long
  lines: `model.ts`, `imports.ts`, `storage.ts`, `catalogue.ts`. Reformat a file only in a commit
  of its own, never mixed with a functional change.
- No KOS PDF has gone through the new onboarding or import dialog; their preview logic is
  unit-tested with synthetic data. The advisor has not run against the live API. The feeds have
  not been tried with real links.
- **Open product questions** found in review, left as they are:
  - a past enrolment with no result (no F) counts as a used attempt ("poslední pokus") but not
    as a course to repeat (`repeatingCodes` vs `attemptState`);
  - a V1 import still rewrites the active plan in place, while a KOS import makes a variant;
  - `fetchCatalogueUpdate` refreshes at most 40 courses outside the plan;
  - `validateState` limits text lengths, so an over-long Bílá kniha text would make every
    daily sync fail.
- Touch drag and drop was checked only with synthetic touch events in an emulated phone
  viewport (2026-12-16), never on a real phone. Ordinary scrolling and tap-to-open are inferred
  from the code path, not seen. iOS Safari's long press is untested.
- Where no `/api` exists (Sites, `npm run preview`), lookups fail with a message and fall back
  to the bundled catalogue, and the daily refresh skips silently. The Katalog then shows only the
  study's own courses, with "Katalog je teď nedostupný".
- **The compact import dialog ("Nový výpis z KOSu") has not been seen with a real PDF**: no
  synthetic KOS PDF exists, so only the code path is known. The onboarding preview is unchanged.
- **The Katalog has not been seen with the user's real data**, only with a synthetic study in the
  app's browser pane (desktop and an emulated phone). The FEL list was the real one.
- Six FEL codes outside the usual pattern (e.g. `FY. ČTVRTKY`) are not in the list; a credit
  count of 0 on the FEL page can be a real 0 or an empty cell.

## Safety constraints

- **A push to `main` is a production deploy**, to Vercel and to GitHub Pages at once. Run
  `npm test` and `npm run build` before pushing; CI runs them too, but Vercel deploys in
  parallel and does not wait for CI. The old `npm run deploy` (gh-pages) script is gone.
- **CORS allows exactly the Pages origin and the two Vercel addresses** (`server/cors.ts`). Adding origins goes
  through `API_ALLOWED_ORIGINS`, never `*`: the advisor spends the user's API credit (or runs
  their local Claude Code) and the feed proxy carries personal calendar tokens. Keep `postGuard`.
- **The dev middleware builds its request URL from the Host header** and relies on Vite's host
  check running first to keep DNS rebinding out. Never set `server.allowedHosts: true`.
- **The user's real data exists only in their browser**, in `localStorage` under the key
  `semester-v2-study`, separately for each origin. Localhost, Pages, Sites and the two Vercel
  addresses share nothing. Poradce's attached files sit beside it in IndexedDB
  (`semester-v2-advisor-files`), also per origin.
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

- **Testing drag and drop in the app's browser pane.** An emulated viewport larger than the
  pane (e.g. 1440×900) is scaled, so `left_click_drag` coordinates land elsewhere than the
  screenshot suggests; test at the pane's own size or dispatch mouse/touch events from
  JavaScript. A screenshot taken while a viewport is emulated cancels a dnd-kit drag (it
  cancels on resize), so take mid-drag screenshots only at the pane's own size. Read state a
  frame or two after a key press: reading it in the same tick shows the previous render.
  The pane's own key presses did not start a keyboard move (2026-12-17); dispatching `keydown`
  (`code: 'Space'`, then `ArrowRight` on `document`) from JavaScript on the focused card does.
- **Looking at the design next to the app**: the canvas at claude.ai needs a sign-in the pane
  does not have. Save the artboards with the artifacts `read_file` tool (`paths`), add an empty
  `support.js`, and serve the folder with a temporary `.claude/launch.json` entry
  (`python3 -I -m http.server`); remove the entry afterwards.
- **The Pages deploy can find no artifact right after the upload** ("Found 0 artifact(s)",
  2026-12-17); the workflow retries once after 30 s.
- **Screen recordings dropped into the chat live in a macOS-protected folder**
  (`/var/folders/…/TemporaryItems/NSIRD_screencaptureui_*`): the shell gets "Operation not
  permitted" there, sandbox or not. Ask the user to save the file inside the repo folder.
- **Several Vite dev servers share `node_modules/.vite`.** When one re-optimizes (a config edit,
  an install), pages of the others go white with "504 Outdated Optimize Dep" in the console:
  reload them. It is not an app bug.
- **The app's built-in browser denies Chrome's `loopback-network` permission**, so the hosted
  advisor's local mode can only be seen working in the user's own Chrome.
- **Vercel builds every pushed branch.** A branch without `frontend/` fails there as a preview,
  which is why Pages no longer deploys through `gh-pages`. Keep that in mind before pushing any
  new branch.
- **The shell is zsh**: an unquoted `$FILES` holding several paths is not split into words.
  Loop over file lists inside `bash -c`, or use `${=FILES}`. And never name a loop variable
  `path`: zsh ties it to `PATH`, so every command in the loop becomes "command not found".

- **The Claude app's preview server is not a place to leave the app running for the user.**
  The desktop app stops dev servers started with `preview_start`. If that happens mid-answer,
  the user's page loses `/api`, Vite reloads it once a server is back, and the advisor answer
  that was streaming shows as interrupted. For the user's own use, run `npm run dev` in their
  terminal; the 2026-12-13 session did that.

- Vite runs on `127.0.0.1:5173` with `strictPort: true`. If a leftover dev server is still
  running, `npm run dev` fails instead of choosing another port. When it is the user's own
  `npm run dev` from this checkout, `preview_start` fails with "Port 5173 is already in use":
  open the pane at that URL instead and leave their server running; it serves the working tree.
- **`/handoff-update` is user-invoked only**: the model cannot start it through the Skill tool
  and must not replicate it. When the user wants it run unattended, ask them to run it later.
- `npm test` relies on Node's built-in TypeScript stripping
  (`node --experimental-strip-types`), so it needs a current Node.
- Data is stored per origin, so a fresh origin always opens at onboarding and needs a PDF
  import or a backup restore.
- `vite.config.js` sets `base: './'`, and the favicon link is relative with `?v=2`, so the
  app works under the `/studyPlanner/` subpath and replaces the old cached icon. Keep both if
  the hosting or `index.html` changes.
