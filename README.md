# harness

**A Claude Code plugin that turns what you say into reviewed, merged code, and keeps you in charge of the design.**

You dictate what you want, in any language and as loosely as you like. harness asks you the questions that matter and
writes a spec you approve. Then one builder implements the whole spec in its own git worktree, a reviewer that never saw
the conversation reads the branch, and you approve or revert the result before it reaches your trunk. Everything else is
recorded, checked and reported.

```
/harness:onboard  →  [/harness:idea]  →  /harness:spec  →  build: direct (recommended)  →  final review  →  trunk
  once per repo       optional: is it     gate 1: you       one opus builder, whole spec     fresh reviewer
                      worth building?     approve the spec  or: planned (gate 2, items)      + fix wave
```

**direct is the way to go.** The spec is where the quality comes from: in blind comparisons, one strong builder working
from an approved spec matched or beat a planner with per-item implementers and reviews, at a half to a third of the
tokens ([why](#why-the-presets-have-to-earn-their-place)). The **planned** build stays for the cases below.

<p align="center"><img src="docs/img/spec-gate.png" width="760" alt="Gate 1: the spec page, with the traceability map from outcomes to scenarios to requirement areas"></p>

## Why

Coding agents drift. Over a long task they forget a detail you said once, decide something you would have decided
differently, or grade their own homework. harness puts the decisions where you can see them, and gives each one a source:

- **Every requirement cites where it came from**: a quote from your dictation, one of your answers, a fact in the code
  (file, lines and git blob), an assumption, or an earlier decision. A fidelity judge checks each one against its source,
  and a coverage critic checks that no sentence you said got lost.
- **What you approve is hashed.** If the spec (or, in a planned build, the plan) changes after you approve it, the run
  refuses to start.
- **The models decide; the CLI keeps the books.** Every file, git and command operation goes through the `harness` CLI,
  with JSON in and out, a JSON Schema for every artifact and a lint for every rule. A model never edits the ledger by hand.
- **No builder grades its own work.** A reviewer reads the diff cold before the trunk moves. At `ultra`, a refuter
  tries to knock down each Important finding before anyone fixes it.

## Quick start

Requirements: [Claude Code](https://claude.com/claude-code), Node 22+, git.

Install once:

```sh
claude plugin marketplace add marcote/plugins   # marketplace marcote-tools, shared with idea
claude plugin install harness@marcote-tools
```

To update later: `claude plugin marketplace update marcote-tools && claude plugin update harness@marcote-tools`.

Then, in the repo you want to work on, with its test and verify commands green on the trunk:

```sh
claude            # start Claude Code in auto permission mode
```

```
/harness:onboard
/harness:spec add a stats command that prints min, max and mean of each numeric CSV column as JSON
```

Approve gate 1 and harness asks one question: build **direct** (recommended) or planned. Answer direct and the build
starts in the same session. Approve and say you will continue later, and it stops there: `/harness:run stats direct`
picks up from that point.

Know what you want and trust the recommended answers? Skip the questions:

```
/harness:direct add a stats command that prints min, max and mean of each numeric CSV column as JSON
```

It runs spec and build in one session, takes each recommended answer itself and marks it `auto` in `intent.json`. It
stops once, before the trunk moves, so you can approve or revert the whole result with every auto decision listed.
This is the recommended way to use harness.

Not sure the idea is worth building yet? Start with `/harness:idea <idea>`. It asks whether to build it and which
version, one decision at a time, and gives each load-bearing assumption a destination: research it, accept the risk, or
drop it. Then a challenger agent that never saw the conversation reads the idea and the code and pushes back. The idea
never writes code. `/harness:spec <slug>` continues from it and cites your idea answers by id. An idea you drop keeps
its record with your reason. In the first real session, 3 challenger passes cut a 4-piece feature down to a 1-item patch.

Run sessions in **auto** permission mode: the run spawns many agents, and a permission prompt stalls one you cannot see.
harness coexists with other plugins and never changes your user settings.

### Two build modes

| | **direct** (recommended) | planned |
|---|---|---|
| after gate 1 | the build starts | a planner writes `plan.json`, gate 2: you approve it |
| builders | one implementer on opus, whole spec, one worktree | one implementer per item, in parallel waves |
| review | final review of the branch + fix wave | per-item review and fix rounds, then the final review |
| `harness check`, ledger, report, goal-mode final gate | yes | yes |
| cost in the ablations | a half to a third of the tokens and time | baseline |

Use **planned** only when the spec is too big for one builder's context, when you want to approve the split into items
and their file fences before any code is written, or to compare the two modes on a spec. `/harness:goal <dictation>
planned` and `/harness:run <slug> planned` pick it; `/harness:goal` and `/harness:run` with no mode word ask, and
recommend direct (run recommends planned only for a spec that already has an approved plan). `harness tokens` and
`harness summary` name the mode of each run.

## A walk through one feature

This is a real session from the test repos (smoke 4: the whole cycle took 8.5 minutes). It predates direct mode, so it
shows the planned build; with direct, step 4 is skipped and step 5 is one builder instead of a wave of items.

**1. Dictate.** `/harness:spec` with one paragraph: *a `stats` command that reads a CSV and prints the min, max and mean
of each numeric column as JSON; skip values like `n/a` and say on stderr how many were skipped; a `--columns` option; no
new dependencies.*

**2. Get grilled.** harness reads the code the dictation touches and asks numbered questions, each with a recommended
answer: *When does a column count as numeric? (a) at least one cell is a number, (b) most cells are, (c) all cells are.
Recommended: (a).* You can answer "agree with all recommendations". Your answers are stored verbatim, and each one
becomes a citable source.

**3. Gate 1.** harness writes `spec.json`, lints it, runs the fidelity judge and the coverage critic, and opens
`spec.html` (the image above). The map shows each outcome you asked for, the scenarios that prove it and the
requirements behind them. An outcome no scenario reaches is highlighted. You approve, or say what to change.

**4. Gate 2 (planned only).** Right after gate 1 (or `/harness:plan`), harness starts a planner with fresh context. It writes `plan.json`: work items with file fences,
interfaces, acceptance tests per scenario, checks, model and tier. Wherever the plan departs from a requirement or the
spec leaves a gap, it says so in `flags`, and `plan.html` shows those first, above the waves:

<p align="center"><img src="docs/img/plan-waves.png" width="760" alt="Gate 2: the plan waves, with the critical path highlighted"></p>

**5. Run.** Right after gate 2 (or `/harness:run`), harness builds it. You get `report.html` with every item, ruling, deviation, deferred idea, retro
signal and token count, and the trunk fast-forwards to the reviewed result.

## What a run does

In **direct** mode the plan is one item, W1, with the whole spec: one worktree, implement and checks, merge, then the
final review, its fix wave and finish. No item reviewer, no refuter, no fix rounds per item, no waves. The diagram is
the **planned** build, where each item takes the full loop:

```mermaid
flowchart LR
  A[approved plan] --> W{next wave}
  W -->|each item, in parallel| B[worktree]
  B --> I[implement + tests]
  I --> C[checks]
  C --> R[review + refuters]
  R -->|findings| F[fix round]
  F --> C
  R -->|clean| M[merge into spec branch]
  F -->|5 rounds| K[breaker: adjudicator rules]
  K --> M
  M --> W
  W -->|all merged| Z[final review + fix wave]
  Z --> X[audit, merge trunk in, verify]
  X --> T[fast-forward trunk]
  T --> Q[retro + report]
```

- **Waves** come from `depends_on`. Items in a wave run in parallel, each in `.harness/wt/<slug>-<item>`.
- **The breaker** stops endless fix loops. After the last fix round an adjudicator rules on what is left. Its rulings
  and their cost-if-wrong go to the report.
- **Stops.** An agent stops the run only for an irreversible change, a security issue, work outside its worktree, a
  broken plan or a denied command. You answer 1 question per stopped item, and `/harness:run <slug>` resumes from the
  ledger: merged items do not run again. A finding outside an item's file fence stops nothing: it goes to the backlog.
- **A failed check undoes the merge.** Verify is not optional: every merge runs the item's checks and `commands.verify`
  on the spec branch. `merge.verify_max_seconds` is the verify budget, a speed signal for the retro: a merge over it
  still merges, and the retro proposes a faster suite. `finish` runs verify again after merging the trunk back in.

### Why parallel agents work here

Cognition's [Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents) (June 2025) argues
that parallel subagents break because each action carries implicit decisions, and agents that don't share
context make conflicting ones. harness agrees, and splits the work so it holds:

- **The decisions that shape the work are single-threaded.** idea and spec are your conversation, and one
  planner writes the plan from the whole spec.
- **Parallel items get their decisions pinned.** Each item carries its exact files, the interface names it
  produces and consumes, and the items it waits for. An implementer that lacks context returns `NEEDS_CONTEXT`
  instead of guessing.
- **Agents pass ids and paths, not paraphrases.** The CLI builds each context file deterministically, and no
  model copies free text to another.
- **Reviewers share no context on purpose.** A reviewer, refuter or challenger that never saw the conversation
  cannot be anchored by it.

What the plan does not pin, like an error format or a test convention two items each invent, only the final
review catches. That is the price of parallelism. `run.max_parallel: 1` in the constitution lowers it: each item
then starts from the code the earlier ones merged.

### Why the presets have to earn their place

[Freehand: The Bitter Lesson Comes to Agent Harnesses](https://arxiv.org/abs/2612.02442) (December 2026) argues
that the decisions a harness fixes before the task (prescribed workflows, fixed timeouts, threshold compaction,
large tool sets and prompts) help weaker models but cost frontier models more than they save. Its one-tool harness
beats each model's first-party harness in all 11 settings it tests, by 5.1 points on average at 49% lower cost.
harness presets more than most, so it answers this way:

- **It pins what to build, not how to run.** The decisions fixed in advance are yours: the spec, and the plan's
  files, interfaces and checks. Inside an item the implementer has a shell in its worktree; harness sets no
  timeout, no compaction threshold and no tool budget.
- **The process steps are presets too.** The implementer prompt prescribes the ponytail ladder and red-before-green
  tests, and a run adds grilling rounds, reviewers and fix rounds. Freehand's point applies to them, so each one is
  a hypothesis that the ledgers and token data of past runs test.
- **A preset that makes the work worse goes.** `tests.max_test_ratio` made implementers cut real assertions to fit
  a number: since 0.5.15 it is only measured, and 0.5.17 put the cut assertions back. The item refuter at `full`
  knocked down 3 of 80 judged Important findings: since 0.5.16 it runs only at `ultra`.
- **Injected context is a cost.** Freehand measures the static prefix of Claude Code, Gemini CLI and Codex at
  8.5K to 15.1K tokens. The runner, whose prompt already holds the exact command it runs, stopped loading the
  project CLAUDE.md in 0.5.16, and its tokens per call fell from about 22.6K to 10.7K.
- **The meter comes first.** `harness tokens` counts every launch of a run by role, phase and item, so a piece
  of the harness is removed on data, not on taste.

We ran Freehand's main claim here: the same approved spec built by one opus agent with a shell and no run process,
judged blind against the harness build by an opus reviewer that ran probes and code mutations on both.

- **A 2-item spec** (`backlog-cleanup`), built 4 times: every solo build met every requirement in scope, and 3 of
  the 4 avoided a parser bug the harness build shipped. The solo builds used about half the tokens and half the time.
  The judge still preferred the harness build by a narrow margin, for the edge-case tests its final review added.
- **A 13-item spec** (`idea-core`, 27 requirements): the judge preferred the solo build. It took 7.9 minutes against
  36, with about a third of the output tokens. The harness build shipped a skill step its own CLI rejects, and a
  resume path that skipped the grilling (the defect a later spec fixed). That run is from October and the solo build
  ran on a newer model, so part of the gap may be the model.

Both builds started from the same approved spec, and that is where the quality came from: the decisions and
scenarios already settled what a builder could get wrong. The build process did not earn its cost on either size.
So since 0.5.18 the **direct** build mode is the recommended one. It keeps the spec, gate 1, `harness check`, the
final review, the final gate and the ledger, and drops what did not pay: the planner, gate 2 and the per-item review.
The planned build stays, and the token data names the mode of each run, so a spec where planned wins shows up there.

### Elephants and goldfish

The [Elephant-Goldfish Model](https://egm.dev/) splits plan writing in two: an elephant drafts the plan with the
whole conversation, and goldfish, fresh reviewers that never saw it, read only the written plan and report what is
missing or unclear. You then decide what to change. Its review loop repeats until 2 rounds in a row find no serious
problem, or stops at 5 rounds and asks you. harness is built on the same split, and takes it past the plan:

- **Every reader after you is a goldfish.** The challenger reads the idea, the fidelity judge reads each requirement
  against its source, the coverage critic reads each sentence no requirement cites, the planner reads only the spec,
  and each reviewer reads only the item and its diff. None of them saw your conversation.
- **The planner is the goldfish of the spec.** It writes the plan from `spec.json` alone, so a decision the spec left
  out comes back as a plan flag of kind `gap`, and gate 2 asks you to decide it.
- **The checks are narrower, and mechanical where they can be.** Lint, fidelity and coverage ask whether each
  requirement traces to your words and whether each sentence you said landed somewhere. They do not judge style or
  clarity, which the egm reviewers do.
- **The loop has a breaker too.** A fix loop that does not shrink its open findings for 2 rounds, or reaches its last
  round, goes to an adjudicator instead of going on.
- **The goldfish keep reading after the plan.** egm stops at an approved document and reports drift later. harness
  implements it, and fresh reviewers check each item diff and the whole branch against the spec before the trunk moves.

The price is the one egm names: a review is feedback, not proof. A gap no reader can see from the spec, the code or
your words reaches the run.

## Levels

Pick a level per repo in the constitution, or per command (`/harness:run stats lite`).

| level | grilling | planner | reviewer | refuters | fix rounds |
|---|---|---|---|---|---|
| `lite` | 1 round | opus, medium effort | sonnet, low effort | none | 3 |
| `full` | until nothing is open | opus, high effort | sonnet, opus on design items | none | 5 |
| `ultra` | until nothing is open, with a refuter | opus, max effort | opus, high effort, plus a simplicity reviewer | 1 per Important finding | 5 |

In direct mode the planner and the item reviewer do not run, so the level sets the grilling, the spec checks, and the final
review with its fix wave.
Per-role values live in [`baseline/levels.json`](baseline/levels.json).

## It learns from its runs

Each run ends with a retro over all past runs: fix rounds, refuted findings, deviations, gate corrections, token growth,
open backlog and more ([`baseline/retro-patterns.json`](baseline/retro-patterns.json)). When a pattern crosses its
threshold, a proposer suggests a change to the constitution or to the harness itself. Each proposal waits for your accept
or reject at the next gate. Nothing changes on its own.

Small things a run decides not to do (a minor finding, a skipped idea, a concern) go to `harness/memory/` with an
"add when" condition, and the next spec that touches those files sees them.

## What it leaves in your repo

| path | committed | what |
|---|---|---|
| `harness/constitution.json` | yes | principles, commands, trunk, level, parallelism |
| `harness/specs/<slug>/` | yes | `intent.json` (your words, verbatim, idea rounds included), `spec.json`, `plan.json`, `spec.html`, `plan.html`, `delivered.json`, or `discarded.json` for a dropped idea |
| `harness/memory/`, `lessons.jsonl`, `proposals.json` | yes | the backlog, retro lessons and pending proposals |
| `harness/glossary.json` | yes | the terms your answers settled, and the words to avoid |
| `.harness/` | no (git-ignored) | worktrees, run dirs (ledger, diffs, `report.html`, tokens), temp files |

Onboard also adds `@harness/CLAUDE.md` to your `CLAUDE.md` and the allow rules a run needs to `.claude/settings.json`.

## Using it on an existing repo

- `commands.test` and `commands.verify` must be green on the trunk before a run. In direct mode the W1 check is `commands.verify`, so a `commands.test` that needs a file argument does not fail it.
- Start with `/harness:direct` on a small change you can judge by reading the diff: the final gate shows the whole
  result before the trunk moves.
- Facts about existing code go in the spec (`facts`, with file, lines and blob). The planner reads only what they point to.
- After you update harness, run `/harness:onboard` again: on an onboarded repo it only adds the allow rules the new
  version needs.

## Repository layout

| path | what |
|---|---|
| `skills/` | the 7 slash commands: onboard, idea, spec, plan, run, goal, direct |
| `agents/` | planner, implementer, reviewer, refuter, adjudicator, explorer, fidelity judge, coverage critic, researcher, challenger, proposer, runner |
| `workflows/` | `run.mjs` and `spec-check.mjs` (no file system: they call the CLI through runner agents) |
| `bin/`, `lib/` | the `harness` CLI: `lib/cmd/<command>.mjs` per command, stdlib only |
| `schemas/`, `baseline/` | JSON Schemas, lint rules, levels, retro patterns, baseline constitution |
| `specs/harness/` | the bootstrap intent, spec and plan of harness (October 2026) |
| `harness/specs/` | every later change to harness, each built with harness itself: 34 delivered specs, 2 discarded ideas |
| `test/` | `npm test` (node:test, no dependencies) |

## Status

Version 0.5.22. Validated by 47 live runs and 4 review rounds, with 336 tests (see [CHANGELOG](CHANGELOG.md)).

Each fix lands with a failing test first. Ideas not built yet wait in `harness/memory/` as `later` entries with their
"add when" condition.

Known limits:

- Use auto mode. In default mode an agent that writes files through the shell stops for a prompt, and in headless
  `claude -p` nobody answers it: the command is denied and the run stops with class `permission`.
- To run harness on its own repo, use the marketplace install (a cached copy), so a run's merges never change the
  plugin it is running.
- The 5th live run, on harness itself, covered a parallel wave, fix rounds, adjudicator rulings, and stop and resume.
  A trunk conflict at finish is covered only by workflow tests with stub agents.

## Credits and license

Some agent prompts adapt text from [superpowers](https://github.com/obra/superpowers),
[mattpocock/skills](https://github.com/mattpocock/skills) and [ponytail](https://github.com/DietrichGebert/ponytail),
all MIT. See [NOTICE](NOTICE).

MIT. See [LICENSE](LICENSE).
