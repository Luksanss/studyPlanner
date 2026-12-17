# Course data sources at ČVUT / FEL

Surveyed 2026-12-12. This records what each source can supply, how it is accessed and whether
the app uses it, so nobody has to repeat the research. "Verified" means checked against the live
service that day. Everything else is marked as inferred.

## Summary

| Source | What it has | Access | In the app |
|---|---|---|---|
| **Bílá kniha** XML | Study plans with groups, P/PV/V roles, credit limits and the recommended path; per course: code, cs/en name, credits, completion, extent, winter/summer, semesters offered, annotation, syllabus, enrolment conditions, website link | Public, no login. No CORS, so it is fetched server-side | **Yes**: `server/bilakniha.ts`, `/api/plan`, `/api/course`, `/api/search`, `/api/catalogue` |
| **KOSapi v3** | Course catalogue, study plans with group roles and limits, course instances (capacity, occupancy), parallels with timetable slots, exams, a student's enrolled courses | OAuth 2.0 with a registered app; Atom XML only; no CORS | Client and credentials check only (`server/kosapi.ts`, `/api/kos/status`); data endpoints wait for FEL access. The design's "vypsáno · 112/150 / zatím nevypsáno / plno" chips on plan cards need it |
| FEL intranet study plans | The same plans as HTML, plus numeric group min/max credits, department codes, recommended semester per course | Public HTML, CORS allowed only for its own origin | No; Bílá kniha covers it |
| FEL public timetable (`rozvrhy-ng`) | Parallels, rooms, odd/even weeks, capacity, exam dates for the current semester | Public HTML only; `robots.txt` disallows `*education/rozvrh*` | No |
| HUB personal timetable | The student's own timetable as iCal (`hub.fel.cvut.cz/security-gateway/api/timetable/my?token=…`) | A personal token URL the student copies | **Yes**: `POST /api/feed`, the This week card |
| Moodle FEL | Public course info page per code (`moodle.fel.cvut.cz/courses/{CODE}`); personal courses and deadlines | Info page is public HTML; personal data needs SSO; the faculty says user data is not publicly accessible | **Deadlines yes**: the student's own calendar export URL (`calendar/export_execute.php`) through `POST /api/feed` |
| CourseWare (`cw.fel.cvut.cz`) | Course pages, grading rules, assignments | Every automated request gets a bot check (HTTP 402); `robots.txt` disallows the DokuWiki APIs and exports | Link only (Bílá kniha's website field often points here) |
| Anketa (`anketa.is.cvut.cz`) | Student course evaluations | Login required | **Link**: `anketaLink` in `lib/sources.ts`, in the form Moodle FEL uses (`…/results/semesters//surveys/11/courses/{CODE}/`) |
| `kos.cvut.cz/rest/api` | The new KOS web app's backend | Login required (Microsoft Entra ID) | No |
| Sirius, usermap, data.cvut.cz | FIT timetables (archived 2022), staff profiles, internal BI | OAuth, login, or Microsoft login | No |

## Bílá kniha (used)

The XML export is undocumented but public. It is what the site's own "print study plan" button
calls. It is regenerated nightly (verified: the XML header says "Generated on" today, and
Last-Modified is the same night).

- Study plan: `https://bilakniha.cvut.cz/api/2012/cs/plany/plan{PLAN_ID}.xml` (about 800 kB)
- Recommended path: `…/api/2012/cs/pruchody/pruchod{PATH_ID}.xml`
- One course: `…/api/2012/cs/predmety/predmet{KOS_ID}.xml`
- Course list: the FEL "all courses" HTML page `…/cs/f3-predmety.html` (about 3.9 MB, about
  3,650 courses). Each row has code, name (linking to the KOS id), teachers, department,
  language, completion, credits, extent, winter/summer and the semesters it is offered in
  (e.g. `B262, B261`, or "Předmět není vypsán"). It maps codes to KOS ids for `/api/course` and
  `/api/search`, and `GET /api/catalogue` returns every row as a `CatalogueEntry` (about 790 kB
  of JSON, about 80 kB gzipped) for the Katalog screen. Columns are found by their header, and
  **the teachers' column is never read**, wherever the page puts it. Six codes outside the usual
  pattern (e.g. `FY. ČTVRTKY`) are skipped. The page carries no generation date.
- Each of these also exists under `/en/`.

**BIO plans.** BIO has exactly two study plans: 2018 (`30018325`, path `919024285605`) and 2026
(`30025651`, path `1255351415505`). There is no 2024 plan, so a student who started in 2024 is
almost certainly on the 2018 plan (inferred; the user has not confirmed it yet). The app uses 2018.

**Things worth knowing:**

- **Extent.** The extent string is weekly teaching hours: `P` lecture, `C` exercise, `S` seminar,
  `L` lab, `D` home preparation. Lowercase forms such as `4s` (BBPROJ4, English courses) have
  no description and are treated as unknown. Combined-study forms such as `14KP+6KC` are hours
  per semester.
- **Thesis.** `BBAP20` (bachelor's thesis) has the extent `12S`, so with the KOS data the
  thesis card shows 12 seminar hours a week (9 h at 45 min).
- **Group limits are Czech sentences**, e.g. "musíte získat alespoň 14 kreditů (maximálně
  86)", so `parseCondition` extracts them with a regex.
- **The department is an internal id** (e.g. `10010304`), not the code `13102`. It is not used.
- **"Volitelné odborné předměty" (V) lists no courses.** It only points to a faculty web page,
  so elective lookups go through `/api/course` instead.
- **`zlsem` is the current setting; `sem_idy` is the history of offerings.**
  `B4B36ZUI` was a summer course (B212…B252) and moved to winter from B261. The hand-made
  catalogue still had it as summer.
- **Teacher data is never passed on.** The XML includes teachers' e-mails and staff numbers,
  and the "all courses" page their names; the API drops all of it.
- **The lecture outline ("Osnova", `texty.osnova`) comes only with `/api/course`**, as
  `outline`, e-mail addresses removed. `/api/plan` leaves it out to stay small.
- **No published terms of use.** Requests are cached for 12 h in memory and at the CDN.

**What the first sync against the old hand-made catalogue found:** the 18 compulsory electives
had no extent at all (all zeros, unverified), `B4B36ZUI` had the wrong season, and BBPROJ4 and
BBAP20 have longer official names.

## KOSapi (not used yet)

Verdict: it adds little for the catalogue that Bílá kniha does not already give for free. It
needs an OAuth app registration and has no prerequisites. Its real extra value would be
semester-specific data and the student's own enrollments.

- **Instances.** FIT runs `https://kosapi.fit.cvut.cz/api/3` (live). The faculty's own
  instance is `https://api-test.fel.cvut.cz/kosapi/v3` (live), with no self-service
  registration; access goes through SVTI FEL. The old `kosapi.feld.cvut.cz` is unsupported and
  its TLS certificate is broken.
- **Data scope.** Courses, instances, divisions and semesters cover all of ČVUT on any
  instance. Parallels, exams, students and teachers are faculty-specific, so FEL timetables
  and exams need the FEL instance.
- **Authentication.** A student can register an app at `https://auth.fit.cvut.cz/manager/`
  ("Service Account" gives the client_credentials grant). The token endpoint is
  `https://auth.fit.cvut.cz/oauth/token`, and the scope seen in real configs is
  `urn:ctu:oauth:kosapi:public.readonly`. Token lifetime is undocumented; read `expires_in`.
- **Format.** Atom XML only; JSON was never shipped. Parameters: `lang`, `multilang`,
  `detail=1`, `fields`, `limit` ≤ 1000 + `offset` (with `orderBy=id`), RSQL `query=`, and
  `sem=` (`B262`, `current`, `next`).
- **What it has that Bílá kniha lacks:** course instances per semester with capacity and
  occupancy; parallels with timetable slots and exams (FEL instance only); and
  `/students/{username}/enrolledCourses?sem=…`, the student's current enrollments.
- **Grades are almost certainly not exposed** (the docs say KOSapi serves only data that is
  public within the faculty). So the PDF transcript stays the source of results.
- **No CORS on any endpoint**, so it would need the same server-side proxy, with the client
  secret in the hosting platform's environment and never in the repo or bundle.
- **No terms or rate limits are published.** The docs ask apps not to keep a full local copy
  of the database. Caching is fine.
- **No npm client exists.** Examples: `jotalac/kos-mcp-server` (Kotlin, client_credentials +
  Atom parsing) and the Ruby `kosapi_client` (maintained).

## Personal calendar feeds (used)

- **Neither format has been checked against a real feed yet.** Both feeds were built from the
  iCalendar standard and synthetic samples, without a real token. The first real HUB and
  Moodle links will show whether event summaries carry course codes, and whether the HUB feed
  uses weekly RRULEs or one event per class.
- **Tokens never travel in a query string.** The client sends the URL in a POST body, and the
  server fetches only `hub.fel.cvut.cz/security-gateway/api/timetable/…` and
  `moodle.fel.cvut.cz/calendar/export_execute.php`, redirects included (`checkFeedUrl`).
- **The links are stored under `semester-v2-feeds`**, outside `StudyState`, so they never reach
  a backup. A reset clears them.

## Study regulations (used by the advisor and the rule checks)

These are the texts in force as checked on 2026-12-12. The advisor's digest at
`frontend/server/knowledge/rules.ts` is written from them in our own words, cites every rule
by article, and links each document. The full texts are **not** in the repo.

- **SZŘ ČVUT**, 13th consolidated version, in force since 14 Sep 2026:
  <https://www.cvut.cz/vnitrni-predpisy>.
- **FEL SD_2026_04**, supplementary rules for teaching and study, in force since 22 May 2026:
  <https://intranet.fel.cvut.cz/cz/rozvoj/SD_2026_04.pdf>.
- **FEL SD_2025_01_V03**, final theses and the state exam (SZZ):
  <https://intranet.fel.cvut.cz/cz/rozvoj/smerniceSZZ.pdf>.
- **FEL notices** under <https://intranet.fel.cvut.cz/cz/education/announce/>:
  4/2016 (thesis and SZZ, the 2/3 rule), 5/2009 (individual study plans), 8/2026 (recognition),
  2/2015 (electives outside FEL), 11/2026 and 13/2026 (enrolment), 14/2026 (SZZ registration).
- **FEL schedule 2026/27** (`harmonogram2627.html`), the **ČVUT statute** (fees) and the
  **fee notice 2026/27**.

Rules the app itself enforces in `insights.ts`:
- **40 credits every academic year** (SZŘ čl. 14 odst. 4). Falling short ends the study.
- **The dean's exception.** When fewer than 40 credits are missing to 180, the dean *may* set
  another number (odst. 5). It is not automatic. The user remembered it as "20 compulsory
  credits", which is wrong.
- **FEL's 2/3 rule.** When only the thesis plus at most 30 credits are left, it is enough to
  earn two thirds of the credits enrolled that year (notice 4/2016 bod 2).
- **20–40 enrolled credits a semester** (FEL SD_2026_04 čl. 2.1.2 and 2.1.4).

"Poslední pokus" in the course panel follows SZŘ čl. 6 odst. 5: a course can be enrolled at
most twice. Failing a compulsory or compulsory-elective course on the second enrolment ends the
study (čl. 9 odst. 3, čl. 10 odst. 5).

The texts do not cover the LEB accreditation file (SZZ admission conditions and topics),
Law 111/1998, the 2027/28 schedule, or the fee coefficient. The advisor is told to say so rather
than guess.

## Ideas not built yet

1. **KOSapi data endpoints**, once FEL access exists: current-semester enrollments, course
   instances (capacity, occupancy, whether a course is offered next semester), and later
   parallels and exams. Write them against real responses. Personal endpoints must be gated
   (e.g. an access key the user types once), because app credentials can read any FEL
   student's enrollments.
2. **Group minimums from the plan.** Switch the hard-coded minimums (`GROUPS` in `model.ts`)
   to the limits the plan reports.
