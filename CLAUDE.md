# Project notes for Claude

## After every push to a PR branch

Two standing duties — do both every time, not only when asked:

1. **Monitor CI.** Subscribe to the PR and to CI on the head branch
   (`subscribe_github_pr`, `subscribe_github_ci`). Stay subscribed until
   checks finish. On failure, diagnose and fix; on success, paste the
   check summary as evidence. Do not end the turn after a push as if the
   work were done while checks are still pending.
2. **Send the Vercel preview link in chat** once the deployment is ready
   (not only in the PR). Post the `…vercel.app` URL in the conversation
   so the user can open it without hunting GitHub.

How the preview shows up:

- As a `Vercel` commit status / PR check (`https://vercel.com/...`
  inspector URL, and a `…vercel.app` preview URL) — pending while
  building, then success once ready.
- As a `vercel[bot]` PR comment when subscribed; pull the
  `previewUrl`/`Preview` link and post it in chat.
- If neither has landed yet, poll the commit/PR status
  (`pull_request_read` → `get_status`, or commit statuses) and share the
  preview URL the moment it flips to ready.

## Vercel toolbar comments

Every Vercel toolbar comment that needs addressing gets a GitHub issue
before any fix: one comment is one issue. Merge several comments into one
issue only when they're clearly the same change (e.g. a follow-up comment
on the preview of that fix), and link every thread from the issue body.
The fix's PR then closes the issue (see "Linking PRs to issues"), and
the reply on the toolbar thread links the issue or PR.

## e2e tests

Changes to existing e2e tests (anything under `e2e/*.spec.ts`) require the
user's explicit approval before being made — this covers edits to or
deletion of an existing test/assertion. Adding new e2e tests doesn't need
prior approval, but ask before touching what's already there, and explain
why the change is needed when you do ask.

## Branch naming

Branch names should be descriptive and closely mirror the ticket/issue
title they implement, not just `ticket-<number>-<random suffix>`. e.g. for
"Add a free-text filter (memo/payee) to the transactions list", prefer
something like `claude/add-memo-payee-filter-<suffix>` over
`claude/ticket-22-<suffix>`.

This applies even when the session assigns a generated branch name such
as `claude/hopeful-galileo-obcxm8`. Don't push to that name: create a
descriptive branch for the change and push and open the PR from there.
Name follow-up work in the same session after its own change, rather than
reusing the earlier branch.

## Session titles

Whenever you start working on a GitHub issue, rename the session (in
cloud sessions, `set_session_title`) to describe the actual change, e.g.
"Add memo/payee filter to transactions list", not "Issue #22" or the
generated name. Rename again when the session moves on to another issue.

## Linking PRs to issues

Every PR that implements or settles an issue must close it on merge: put
a closing keyword for each issue in the PR body (e.g. `Closes #143`, one
line per issue), not just a link or a "Settles …" mention, which GitHub
doesn't treat as a close. For a sub-issue, close the sub-issue itself, not
its parent map. If a PR is merged without one, close the issue as
completed right after the merge.

## Commit structure

Split a PR's changes into logical, atomic commits rather than one big
commit — e.g. a schema/migration change as its own commit, a shared
helper extraction as another, the actual feature logic as another. Each
commit should be reviewable on its own and have a clear, descriptive
message explaining what that commit does and why, not just a mention in
the overall PR description.

Name commits with Conventional Commits (`<type>(<scope>): <description>`,
e.g. `feat(budget): add transferAvailable`, `refactor(audit): migrate
createCategory to auditedCreate`) — `scope` is optional, omit it when no
single area fits. Common types: `feat`, `fix`, `refactor`, `test`,
`chore`, `docs`.

When a chain of commits adds tests for the same change, put the test
commit last, after the code it exercises — not interleaved with or ahead
of it.

## Tests run only in CI

Agents do not run the test suite locally. That covers `npm test`,
`npm run test:e2e`, `npm run verify`, `jest`, and `playwright test`.
Push the branch and treat the GitHub Actions `Tests` workflow (and any
other required PR checks) as the run: paste check summaries as evidence.
Lint and typecheck may still run locally (`npm run lint`,
`npm run typecheck`); the per-edit lint hook stays.

`guard-bash.mjs` denies the local test commands. Read its reason and
follow the route it names — do not rephrase the command around it.

## How work flows

Ideas, specs, plans and reviews follow `docs/agents/sdlc.md`, which maps
each stage to its skill and its gate. Plan before code: start
non-trivial work in plan mode and get the plan approved before editing,
unless the user already said to go ahead.

Work is done when the PR's CI checks are green (paste their summaries as
evidence), new logic in `src/lib/` has tests, and the `verifier`
subagent's report is clean. A hook can deny a command or edit: read its
reason and take the route it names, don't rephrase the command around it.

When Claude makes the same mistake twice, add the correction here, or a
hook in `.claude/hooks/` if it must always hold.

## Agent skills

### Issue tracker

GitHub Issues on `itay101/budget-app` (`gh`, or the GitHub MCP tools in cloud sessions). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

<!-- fallow:agent-install v1 claude-import:start -->
@AGENTS.md
<!-- fallow:agent-install v1 claude-import:end -->
