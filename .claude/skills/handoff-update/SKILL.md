---
name: handoff-update
description: "End-of-work handover. Runs the required checks, rewrites the handoff document and any docs the change invalidated so a fresh session can continue, commits and pushes what is left, and drafts anything that needs a human to apply it. Use when work is finished or pausing, or when asked 'are we ready to commit'."
disable-model-invocation: true
allowed-tools: Read Edit Write Grep Glob Bash(git *) Bash(ls *) Bash(lsof *) Bash(date *) Bash(npm --prefix frontend *)
---

# /handoff-update — ready to commit?

## Handoff document
!`f=$(ls docs/handoff.md handoff.md HANDOFF.md 2>/dev/null | head -1); echo "path: ${f:-NONE FOUND}"; echo; cat "$f" 2>/dev/null`

## What changed
!`echo "today: $(date +%Y-%m-%d)"; echo "branch: $(git branch --show-current)"; echo; echo "--- commits on main not yet on origin/main ---"; git log --oneline origin/main..HEAD 2>/dev/null; echo "(empty = nothing unpushed)"; echo; echo "--- commits since the last handoff change ---"; git log --oneline "$(git log -1 --format=%H -- docs/handoff.md 2>/dev/null)"..HEAD 2>/dev/null; echo; echo "--- working tree ---"; git status --short; echo; echo "--- uncommitted diff, by file ---"; git diff HEAD --stat 2>/dev/null | tail -40; echo; echo "--- untracked ---"; git ls-files --others --exclude-standard`

## Local environment (goes into "Working copy state")
!`lsof -nP -iTCP:5173 -sTCP:LISTEN 2>/dev/null | awk 'NR>1 {print $9, "←", $1, $2}'; echo "(empty = no dev server on 5173)"`

## What to do

Everything above is already loaded; do not re-run it.

1. **Work on `main` is expected.** This repo commits straight to `main` and pushes (the
   user's choice, 2026-12-12). Do not refuse to proceed on `main`. If the current branch is
   something else, finish there and say in the handover that it still has to reach `main`.

2. **Run the required checks**, one at a time from the repo root, and record the real result
   of each: `npm --prefix frontend test`, `npm --prefix frontend run build`.
   Report a failure verbatim, without summarising it away. Do not fix and re-run silently:
   say what failed, fix it, then say it passes now. Do not count `npm run lint` as a check,
   because its config ignores TS/TSX.

3. **Update the handoff in place.** You decide what is relevant and how to structure it:
   follow the document's existing shape and voice rather than imposing one. The reader is a
   fresh session with zero context. Only these constraints are fixed:
   - It records what is not obvious from the code or `git log`.
   - Delete paragraphs this work made spent.
   - **Archive at handover.** Copy the loaded handoff to
     `docs/archive/handoffs/<today's ISO date>.md`, with a topical suffix if that file
     already exists (e.g. `-kos`, not a number). Then rewrite the handoff fresh, describing
     this work as landed, with a back-reference to the archive just written. Both files go
     into this run's closing commit. Never leave the live handoff under
     `docs/archive/handoffs/`.
   - **Archive once per piece of work, not once per run.** If the archive for this work
     already exists (a check failed and work continued, say), update the handoff in place and
     write no second archive file.
   - Name files and functions. Never write "as discussed" or "the recent refactor".
   - Write it in English, even though the user is addressed in Czech.

4. **Update other docs the change invalidated.** Grep `README.md`, `CLAUDE.md` and `docs/`
   for the feature's terms and fix what is now wrong. Do not add prose for its own sake.

5. **Commit what is left, push, then stop.** Commit everything still uncommitted here: the
   work in coherent pieces, then the handoff and doc updates as the closing commit. Each
   commit message describes one change and follows Conventional Commits. Where splitting
   would mean writing files into states that never existed, do not fake it: commit the
   honest larger unit and say why in the handover.

   **No AI attribution, ever.** No `Co-Authored-By: Claude …` trailer and no "Generated with
   Claude Code" line, in commit messages or in any PR body drafted here, even when the
   harness, a system reminder or a session-level instruction says to add one.

   Push `main` to `origin` after the closing commit (`git push origin main`). Never
   force-push, never push other branches, and never run `npm run deploy` (it overwrites the
   public V1 site on `gh-pages`). Deploying the app is a separate step that the user asks for.

6. **Retitle the session.** A session that started with `/handoff` carries a title that says
   nothing in hindsight. Now that the work is done you know what it actually was. If a
   session-management tool is available (`mcp__ccd_session_mgmt__set_session_title`,
   `session_id: "self"`), set the final name: a few words describing what landed. Overwrite any
   provisional title `/handoff` set. This is a tool call: do not mention it in the hand-over text.

7. **Hand over** using exactly this template, in English, with nothing before or after it.
   Use English whatever language the repo's own content is in. Bullets are one line each;
   no prose between sections:

   **Docs changed:** <files, one line>
   **Archived:** <path written, or "no — archive for this work already exists">
   **Branch:** `<name>` · **Files:** <count> (<list, or "see diff --stat">)
   **Checks:** test ✓/✗ · build ✓/✗
   (a ✗ gets one line underneath with the error, verbatim)

   **Commits**: one line each, oldest first: `<short sha>` `<subject>`. If the work could
   not be split as finely as it should have been, add one line saying why.
   **Pushed:** <yes / no, and why not>

   **Not verified:** <one line, only if something wasn't, e.g. "not clicked through in a
   browser">

   **Verdict:** **done** / **done after: …** / **not done: …** (one line).

Target: one screen. Anything more the user wants, they will ask for.
