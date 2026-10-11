# harness

A Claude Code plugin that turns a dictation into merged, reviewed code through 4 commands:

```
/harness:onboard  →  /harness:spec  →  /harness:plan  →  /harness:run
   constitution        gate 1            gate 2           workflow + report
```

Every artifact is JSON with a schema and a lint. Every file, git and command operation goes through the `harness` CLI, so the
models decide and the CLI does the bookkeeping. The user approves twice (the spec at gate 1, the plan at gate 2); the run needs no
one unless an item stops.

## Load it

```
claude --plugin-dir ~/Code/proto
```

Requirements: Node 22+, git. Run sessions in **auto** permission mode. The plugin coexists with other plugins: onboard can
disable some in the project's own settings only when asked, and never touches user settings.

## The flow

1. **`/harness:onboard [lite|full|ultra]`** writes `harness/constitution.json` (principles, commands, trunk, level,
   parallelism) from the plugin baseline, detected repo facts and a few answers. It adds `@harness/CLAUDE.md` to `CLAUDE.md` and the
   allow rules a run needs to `.claude/settings.json`. On an already onboarded project it only adds missing allow rules
   (`harness onboard sync`).
2. **`/harness:spec <dictation | backlog id>`** grills the dictation in rounds of numbered questions with recommended answers,
   drafts `spec.json` (requirements cite their source: a dictation quote, an answer, a fact, an assumption or a decision),
   lints it, runs a fidelity judge per requirement and a coverage critic, and shows `spec.html` at **gate 1**. A change to a
   delivered spec starts a new spec.
3. **`/harness:plan <slug>`** starts a fresh-context planner. It writes `plan.json`: work items with file fences, interfaces,
   acceptance tests per scenario, checks, model and tier, and `flags` where the plan departs from a requirement or the spec leaves
   a gap. Lint, then `plan.html` at **gate 2**, flags first.
4. **`/harness:run <slug>`** commits the approved files and starts the run workflow. Items run in waves by `depends_on`, each in
   its own git worktree: implement → check → review (refuters at full and ultra) → fix rounds → breaker → merge into the spec
   branch. Then a final review and fix wave, `finish` (audit, merge trunk in, verify, fast-forward trunk), retro and
   `report.html`. A stopped or crashed run resumes from its ledger.

## Levels

| level | models | review |
|---|---|---|
| lite | sonnet, low effort | no refuters, 3 fix rounds |
| full | sonnet, opus for design tier | 1 refuter per Important finding, 5 fix rounds |
| ultra | opus, high effort | 1 refuter per Important finding, 5 fix rounds |

Per role values live in `baseline/levels.json`. The constitution sets the default level; each command takes one.

## What it leaves in your repo

- `harness/`: committed. `constitution.json`, `CLAUDE.md`, `specs/<slug>/{intent,spec,plan}.json` with their gate pages
  `spec.html` and `plan.html` (+ `delivered.json`),
  `memory/` (backlog: minors, concerns, skipped work, facts), `lessons.jsonl`, `proposals.json`.
- `.harness/`: git-ignored local state. Worktrees, run dirs (`ledger.jsonl`, diffs, `report.html`, `tokens.json`), fidelity
  verdicts, temp files.

## Learning loop

The retro checks pattern signals over all runs (fix rounds, refuted findings, deviations, token growth, gate corrections, open
backlog). A crossed signal starts the proposer; each proposal waits for the user's accept or reject at the next gate. An accepted
proposal that targets the harness itself writes a dictation under `harness/retro/` for `/harness:spec` in this repo.

## Using it on an existing repo

- `commands.test` must be green on trunk before a run: every merge and `finish` run it.
- Start with a spec of 3 to 5 items with some `depends_on`, so the first run shows waves, parallel items and the review loop.
- Facts about existing code go in the spec (`facts`) and the item context; the planner reads only what they point to.

## Layout

| path | what |
|---|---|
| `skills/` | the 4 slash commands |
| `agents/` | planner, implementer, reviewer, refuter, adjudicator, explorer, fidelity-judge, coverage-critic, proposer, runner |
| `workflows/` | `run.mjs` and `spec-check.mjs` Workflow scripts (no fs: they call the CLI through runner agents) |
| `bin/`, `lib/` | the `harness` CLI; `lib/cmd/<command>.mjs` per command |
| `schemas/`, `baseline/` | JSON Schemas, lint rules, levels, retro patterns, baseline constitution |
| `specs/harness/` | the harness's own spec, intent and plan: every decision behind it |
| `test/` | `npm test` (node:test) |

## Known limits

- No git remote, no marketplace entry: load with `--plugin-dir`.
- Default permission mode works, but an agent that writes files through the shell stops for a prompt; auto mode avoids it.
- Live runs so far had 1 item per spec. Parallel waves, fix rounds, the breaker, stop and resume, and a trunk conflict at
  finish are covered by workflow tests with stub agents, not yet by a live run.

See `CHANGELOG.md` and `NOTICE` (adapted prompts from superpowers, mattpocock-skills and ponytail, MIT).
