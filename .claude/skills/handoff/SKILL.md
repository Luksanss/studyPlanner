---
name: handoff
description: "Start-of-session orientation. Reads the handoff document and the real git state, verifies the one against the other, and says whether the next piece of work can start. Use when the user asks where we left off, what the current state is, or whether we are ready to implement something."
allowed-tools: Read Grep Glob Bash(git *) Bash(ls *) Bash(cat *) Bash(lsof *)
---

# /handoff — where did we leave off?

Work named by the user (may be empty): `$ARGUMENTS`

## Handoff document
!`f=$(ls docs/handoff.md handoff.md HANDOFF.md 2>/dev/null | head -1); echo "path: ${f:-NONE FOUND}"; echo; cat "$f" 2>/dev/null`

## Git state
!`echo "branch: $(git branch --show-current)"; echo; echo "--- working tree ---"; git status --short; echo "(empty = clean)"; echo; echo "--- last 12 commits on main ---"; git log --oneline -12 main 2>/dev/null; echo; echo "--- local main vs origin/main (ahead behind, as of last fetch) ---"; git rev-list --left-right --count main...origin/main 2>/dev/null; echo; echo "--- local branches other than main ---"; git branch 2>/dev/null | grep -v -E "^\*? *main$"`

## Local environment
!`echo "--- port 5173 (Vite dev server, strictPort) ---"; lsof -nP -iTCP:5173 -sTCP:LISTEN 2>/dev/null | awk 'NR>1 {print $9, "←", $1, $2}'; echo "(empty = free)"`

## What to do

Everything above is already loaded; do not re-run it.

Work through these checks silently, then report using the template below and nothing else.

- **Verify the handoff against git; never restate it as fact.** Do the branches it names
  still exist? Are there commits on `main` it does not know about? Is local `main` behind
  `origin/main`? You may not `fetch`, so tell the user to. Does it describe as pending work
  that has already landed?
- **Was the last handover pushed?** This repo commits straight to `main` and pushes (the
  user's choice). If local `main` is ahead of `origin/main`, the previous session committed
  without pushing. Say so plainly.
- **Is the live deployment behind `main`?** The handoff says where the app is hosted and
  which commit is live. If `main` has moved past that commit, mention it in one line.
- **Readiness.** Work happens on `main` directly; a branch is optional, not required. Are
  there uncommitted changes? Is a dev server from an earlier day still holding port 5173? Do
  open questions block the scope?

## Name the session before you answer

This skill is almost always the session's first message, so the app titles the whole session
"Handoff". A sidebar of identical "Handoff" rows is useless a week later, when what you need to
find is *which* session touched *what*. If a session-management tool is available
(`mcp__ccd_session_mgmt__set_session_title`, `session_id: "self"`), rename the session as the
last thing before you print the report.

Title it after the work this session is about to do, not after the orientation: two to four
words of what it is. With nothing named, use the next action from the handoff. If the answer
is "blocked", say that instead. Keep it under about 30 characters, since sidebars truncate.
If the rename is declined because the user titled the session themselves, drop it silently
and print the report.

## Output — this template, in English, nothing before or after it

**State**
- last landed: <one line>
- in flight: <one line, or "nothing">
- next per handoff: <one line, or "none named">

**Handoff vs git** — omit the section entirely if consistent; otherwise a table, only the
mismatches:

| Handoff says | Actually |
|---|---|
| <claim, ≤ 10 words> | <fact, ≤ 12 words> |

**Push check:** <one line, only if local `main` is ahead of `origin/main`>

**Ready?** — list only the items that fail, one line each. If nothing fails, skip the list.
Then exactly one closing line: **ready** / **ready after: …** / **blocked by: …**

## Rules that keep it short

- Write in English, always. The repo's own content (Czech course names, UI strings, the
  archived handoffs) is the subject matter, not a signal about which language to answer in.
  The user is then addressed in Czech in normal conversation after this report.
- One fact per bullet, one line per bullet. No hashes or file paths unless a mismatch hinges
  on that exact value.
- Do not list things that are fine: an absent item means "checked, OK".
- Do not propose plans or candidates unless a piece of work was named.
- Target: the whole reply fits on one screen (≈ 20 lines). Details are available on request.
- The rename is a tool call, not text. "Nothing before or after the template" is about what
  you print. Do not announce the rename or mention the new title in the reply.
- Stop after the closing line. Do not implement, run checks, or create a branch.
