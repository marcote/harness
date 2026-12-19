# Changelog

## 0.5.22 (2026-12-19)

Backlog zero: every open debt, later and skipped entry was either fixed or closed with its reason. 336 tests.

### Fixed

- `harness begin` drops the stored call lines in `.harness/calls` of a delivered or abandoned run, so the directory
  no longer grows with every run. The lines of a run still going stay, so `--replay` keeps working.
- `harness record` joins a new Minor at the file:line of an open minor of the same item to that minor's evidence, so
  a fix round that changed no code no longer files the same finding twice (find-great-value minor-e7612ae2 and
  minor-f9258904).
- Goal mode: a plan `conflict` flag that names a concrete failure of following its requirement stops goal mode like a
  gap, instead of building the defect (run direct-mode-202612082132).

### Backlog

- 31 entries closed with reasons: 20 accepted ceilings of ponytail comments that no live run hit, 2 superseded by the
  idea plugin, 2 already done, and 7 whose trigger can no longer happen or never did (merge lock wait under direct
  mode, disk space, full failure output, stop class in the result, seeded resume test).

## 0.5.21 (2026-12-09)

Built in direct mode from a retro dictation of find-great-value (run direct-plan-check-202612090138). 334 tests.

### Fixed

- The direct plan's W1 check runs `commands.verify` instead of `commands.test`. `commands.test` is the one-file test
  command (`harness check` runs it as `<commands.test> <path>`), so in a project whose test command needs a file
  argument the bare command always failed, W1 stopped BLOCKED with class `broken_plan`, and the run had to be
  abandoned (find-great-value run positions-page-limit-202612090034).
- `harness merge` skips an item check equal to `commands.verify`, which runs and is timed right after, so a direct
  merge runs the suite once.
- The README asks for both `commands.test` and `commands.verify` green on the trunk, and names `commands.verify` as
  the direct W1 check.

## 0.5.20 (2026-12-08)

Found by the blind judge of the first Freehand ablation. 330 tests.

### Fixed

- `harness check` reads a `---`/`+++` pair as a file header only between a `diff --git` line and the first hunk.
  Before, a removed SQL line `-- ponytail: ...`, an added line that starts with `++` and the next hunk read as a
  header: the debt entry stayed open and the rest of that diff got wrong paths.
- The check-debt test about continuation lines now tests what its name says: an added comment line never joins the
  removed ponytail comment above it. Dropping the sign check fails it.

## 0.5.19 (2026-12-08)

Docs only: direct is now the recommended build mode. 329 tests.

### Changed

- The README presents direct as the default build: the flow diagram, the quick start (`/harness:direct <dictation>`
  as the recommended way to use harness), a direct vs planned table with when planned still fits, and the Freehand
  section, which now says direct is recommended since 0.5.18.
- The plugin description names the direct build.
- Onboard ends by naming the next step: `/harness:direct <dictation>` (recommended) or `/harness:spec <dictation>`.

## 0.5.18 (2026-12-08)

The direct build mode, after two Freehand ablations in which one opus agent built an approved spec as well as the
planned build or better, at a half to a third of its tokens. 329 tests.

### Added

- **direct** build mode. `harness plan direct <dir> --by <id>` writes an approved plan with mode `direct` and one item
  W1 that covers every must requirement and scenario, with the trunk head as base: no planner, no plan lint, no gate 2.
  W1 runs on opus through implement, `harness check` and merge, with no item reviewer, ponytail reviewer or refuter;
  the final review, its fix wave, the goal-mode final gate and finish run as before.
- With plan mode `direct`, `harness check` and the finish audit count every changed file as inside the fence except
  files under `harness/`, `.harness/` or `idea/` and secret files; `harness fence` refuses a direct plan.
- The word `direct` on `/harness:goal` and `/harness:run`, and a `/harness:direct <dictation>` skill that runs goal
  mode with it. With no mode word, goal and run ask direct or planned first (a real question, never an auto answer),
  and spec step 15 asks it after gate 1. The answer goes to `intent.json` as a Build mode round.
- The run args, `tokens.json`, the tokens lesson and `harness summary` carry the mode of the run.

### Fixed

- A runner that retypes a long line and drops `fp`, `exit` and `ofp` after the command ran no longer stops the run
  with `NOFP`. The workflow asks 1 runner with `--replay`, which prints the stored line of the call and never runs the
  command; a call with no stored line (it ran without `--fp`) prints `NOREPLAY` and the run stops as before.

## 0.5.17 (2026-12-07)

Two backlog fixes. 318 tests.

### Fixed

- `harness check` closes the open debt entry of a `ponytail:` comment that the item diff removes, unless the same
  diff adds that comment back (a moved comment keeps its entry). The reason names the item and head, and
  `<item>.check.json` lists the closed ids in `debt_closed`. A reworded comment now ends with the old entry closed
  and the new one open, instead of two open entries. Not covered: an entry filed by an older parser, and a comment
  extended only by a new continuation line.
- Test assertions cut only to fit `tests.max_test_ratio` are back: the goal-mode review stop (stop why text, finish
  exit, trunk head), the `FIXWAVE:final` ref in retro.json and the s6 summary stop classes.

## 0.5.16 (2026-12-07)

Found in the second ablation pass (49 runs in harness and find-great-value): the item refuter knocked down 3 of 80
judged Important findings and saved 1 fix round, and every runner call pays for injected context it never reads.
312 tests.

### Changed

- At level `full` the item reviewer gets no refuter (`reviewer.full.refuter` 0 in `baseline/levels.json`).
  `ultra` keeps its refuters; a run that wants them uses `ultra`.
- The runner agent sets `omitClaudeMd: true`, so the project CLAUDE.md files no longer reach an agent whose prompt
  holds the exact command it runs. Whether Claude Code honors the key for a plugin agent shows in the runner token
  data of the next live run.

## 0.5.15 (2026-12-06)

Found in the first ablation pass over 34 runs: the test-to-source ratio was the only first-round finding in 15 of the
16 items it hit, and its fix rounds cut real tests to fit the number. 309 tests.

### Changed

- `harness check` no longer turns the test ratio into a finding, so it never starts a fix round. It records
  `ratio: {allowed, max, over}` in `<item>.check.json` next to `lines` (`allowed` is the test allowance:
  `max(tests.test_floor, tests.lines_per_planned_test x planned tests)`).
- The retro has a `test-ratio` signal: the items of a run with `ratio.over`, threshold 2 items in 1 run, through the
  normal proposal path.
- The baseline constitution drops principle P7 (the test ratio rule); the `tests` keys stay as the retro's measure.
  A project onboarded earlier keeps its old P7, which now enforces nothing: delete it from `harness/constitution.json`.

## 0.5.14 (2026-12-06)

Found while comparing harness with the FreeHand paper (arXiv 2612.02442): the token meter counted only the last
Workflow launch of a run, so every goal-mode run and every run resumed after a stop was undercounted (12 of 33 runs).
306 tests.

### Fixed

- `harness tokens` stores each transcript dir as a launch of the run in `tokens.json` `launches`, keyed by the
  absolute dir, and writes `total`, `by_role`, `by_phase`, `by_item` and `per_item` as sums over all launches.
  Measuring the same dir again replaces its launch, so nothing counts twice. The tokens-per-item lesson and
  tokens-growth use the summed value.
- A transcript dir that cannot be read no longer erases launches already counted: it goes under `skipped` with its
  reason. With no launch stored, the output-only fallback is unchanged.

## 0.5.13 (2026-11-22)

Found in real use (find-great-value): `harness merge` landed the item branch instead of the reviewed commit, and
deleted the item worktree before the run was validated. 302 tests.

### Changed

- `harness merge` merges the head that `harness check` recorded in `<item>.check.json`, whatever the item branch
  points at. When the branch points elsewhere the merge goes on and an `observation` memory entry names the branch
  ref, the worktree HEAD and the check head. With no check head, merge exits with a run error and merges nothing.
- `harness merge` no longer removes the item worktree or branch; `harness finish` (and `harness abandon`) drop them,
  also matching item worktrees by path, so a worktree whose HEAD left its branch goes too. A second merge of an
  already merged item is refused.

### Fixed

- `harness memory close` refuses, with code `NOT_OPEN` and before any write, an entry that is not open, so a closed
  entry keeps the reason it was closed with.
- A `ponytail:` block comment closed mid-line (`/* ponytail: ... */ }`) no longer leaves `*/ }` in its debt text.

## 0.5.12 (2026-11-21)

Found in real use (find-great-value): a normal run waited for the user on every fence stop, and the spec drafter
recorded a user-chosen later as a lint-ignore entry. 298 tests.

### Changed

- A normal run handles a fence stop as goal mode does: the run skill takes the fence amendment with an auto answer,
  runs `harness fence` and resumes with no question. Past a bound it asks the user as before.
- `harness fence` refuses an auto amendment (exit 1, nothing written) for a file under `harness/`, `.harness/` or
  `idea/`, a secret-like file (`.env`, `.env.*`, `*.pem`, `*.key`, a name with `secret` or `credential`), code
  `FENCE_PATH`, or one that adds no file, code `FENCE_EMPTY`. The 3-file cap per item stays. A user answer has no limit.
- Each fence amendment stores the why of the item's last stop. `harness summary` and the run report list each auto
  fence amendment with item, files and why; the report section is now "Auto decisions".

### Fixed

- The spec drafter sets `cut_by` to the user's answer id on a requirement the user moved to later, instead of a
  lint-ignore entry for L11.

## 0.5.11 (2026-11-20)

Found in real use (find-great-value and this repo): items stopped on tests outside their fence, the spec drafter
dropped tables the user had named, and a runner that ran a command twice or added a note stopped runs with NOJSON
(5 runs across repos). 293 tests.

### Changed

- The planner searches the tests for assertions on each file, function, constant, schema, prompt text or count an item
  changes or removes, and lists each such test file in the item `files.modify`. It extends the shared fixture rule.
- The reviewer reports as Important a branch or cleanup path a fix round added with no committed test reaching it, and
  a removed or loosened assertion in a test outside the item's own tests that no requirement or decision calls for.
- The spec drafter never narrows, drops, reinterprets or excludes a point the user dictated or named without a grilling
  question. Before gate 1 it checks each table, entity, file, command or feature the user named, and gate 1 lists the
  named items that ended out of scope or later with their answer id.
- New spec lint rule L15: an out-of-scope item sourced by an assumption, or by a decision whose own source is not a
  quote or an answer, fails. A fact source passes.

### Fixed

- Runner calls are idempotent: each workflow call carries `--call <run>.<session>.<seq>`, the CLI stores its signed
  output line under `.harness/calls/` and prints it again when the same call id comes back, so a command a runner runs
  twice has no second effect. `harness args run` prints a `session` counter for each start and resume.
- The workflow parses only the first line of the runner stdout, and after an unparsable line or an ofp mismatch it
  starts 1 new runner that replays the stored line before it stops the run. The runner prompt asks for stdout only.

## 0.5.10 (2026-11-19)

Found in real use (find-great-value): one slow verify measure made every later merge of the run skip the full verify,
and the verify-skipped pattern reopened the proposer on every run. 283 tests.

### Changed

- Every merge runs `commands.verify` on the spec branch. Merge no longer reads `lessons.jsonl` to decide, and it never
  ends verify early or blocks a merge for time.
- `merge.verify_max_seconds` keeps its name and is now the verify budget, a speed signal: a passing verify over it still
  merges, and its `verify-seconds` lesson records `crossed: true`.
- The retro pattern `verify-slow` replaces `verify-skipped`: 1 merge over the budget in a run crosses, and its proposal
  asks for a faster suite (parallel verify, no real sleeps or network in tests, split slow tests), never a larger
  budget. The `verify-seconds` growth pattern drops "raise the budget" too.
- The implementer prompt says a test never sleeps real time or reaches the network; the proposer prompt says never to
  propose raising `merge.verify_max_seconds` for `verify-slow`.

### Fixed

- `harness begin` refuses a run whose `git.json` exists but cannot be read, instead of skipping the plan-changed check;
  `loadState` names the file in the error.

## 0.5.9 (2026-11-15)

Friction found in real use: after every gate you had to type the next `/harness:` command yourself. 278 tests.

### Changed

- Approving gate 1 continues into the plan, and approving gate 2 into the run, in the same session. The skill reads the
  next skill's `SKILL.md` by path and follows it with the slug and the call's level word. An approval that says to stop
  there stops after approving and names the next command.
- Finishing an idea continues into the spec. The redirects also continue on their own: a missing constitution goes to
  onboard, an unapproved spec goes to spec, a plan spec gap goes to spec amend mode and then plan, and a run abandon goes
  to plan.
- Goal mode follows only the spec skill and reaches plan and run through the same handoffs. Its overrides are unchanged.
- Every skill keeps `disable-model-invocation: true`: no harness skill description reaches the model, and a chain always
  starts from a command or a gate approval you typed.

## 0.5.8 (2026-11-14)

Bugs found in real use: a run summary printed "merged: none" for a run that merged, and tokens-growth kept the old
accepted-only check that 0.5.7 removed from the retro. 273 tests.

### Fixed

- `harness summary` without the spec's `plan.json` in the checkout (another branch checked out) falls back to the
  ledger's item ids. Before, it listed the ledger record ids as items, so every item read "not run".
- `harness tokens` counts a rejected `tokens-growth` proposal that cites the grown phase as an answer, as the retro does
  since 0.5.7, so the proposer does not reopen for it on every run.

## 0.5.7 (2026-11-14)

Bugs found in real use: a resumed run failed its final check on a fence it never crossed (investing-datalake,
find-great-value), and the retro reopened the proposer for a pattern whose evidence a rejected proposal already cited
(finding-P7). 272 tests.

### Fixed

- `harness args run` and `args-check` take the run's `base` from its `git.json`, where `begin` records the fork, and fall
  back to `plan.base` only for a new run. Before, a resume with every item merged ran no `begin`, so the final check
  diffed from `plan.base` and counted the trunk commits between it and the fork (the approve and amend commits) as
  files outside the final fence.
- The retro counts a crossed signal as proposed when accepted or rejected proposals of its pattern cite all its
  evidence; before, only accepted ones did. A rejected pattern reopens the proposer only with uncited evidence, still
  at twice its threshold (proposal-loop-fixes).

### Changed

- The implementer's pre-commit self-review checks its diff for leftovers: every import it added or kept is used, and
  code its change made unreachable or unused is deleted with its imports (proposal-loop-fixes).

## 0.5.6 (2026-11-14)

Bugs found in real use: a fence that named a directory (health-data) and a finish audit that failed on a green suite
(find-great-value). Built with harness itself (spec plan-fence-paths: 3 items). 267 tests.

### Fixed

- Plan lint P4 fails a `files.create` or `files.modify` entry that ends in `/`, holds `*` or `?`, or is an existing
  directory, naming the item and the entry and asking to list the files one by one. Brackets stay legal
  (`app/[id]/page.tsx`). The planner prompt states the same rule. Before, a directory entry passed P4 and left every
  file inside it out of the fence.
- The item check runs each scenario test of the item, added or modified, with `commands.test <path>` at the item
  head; a test that does not run there is an Important finding. Before, the item checks ran only the plan's own
  check commands, so a `commands.test` that could not run a test on its own (a Python test importing a sibling from
  `tests/`) passed every item and failed only at the finish audit.
- Red-at-base runs only for the added scenario tests that passed at head, so a test the command cannot run no longer
  counts as failing at base.

## 0.5.5 (2026-11-14)

Bugs found in real use: two fence stops in the investing-datalake run (find-great-value), built with harness itself
(spec broken-plan-fixes: 2 items). 262 tests.

### Fixed

- The retro's `broken-plan` signal counts every ledger record that stops with class `broken_plan`, including a stop
  later resolved with `harness fence`, and each evidence entry names the stop: `<record id>: <why> [files: ...]`, with
  the slice counts only after it. Before, it counted only each item's last record and carried only the slice counts, so
  the proposer read a fence miss as an oversized slice and proposed tighter `plan.slice` limits (twice).
- The planner puts each shared test fixture (a non-test file under the test dir, or a test file an earlier item owns
  and later items extend) in the `files.modify` of every item that changes what it must serve.
- `baseline/retro-patterns.json` describes `broken-plan` as stop records and points its proposal at the cause named
  in the stop instead of the `plan.slice` limits.

## 0.5.4 (2026-11-14)

Bug found in real use: gate 2 on a spec written by the idea plugin. 261 tests.

### Fixed

- `harness intent append` accepts an `intent.json` written by the idea plugin: `schemas/intent.schema.json` is now the
  idea plugin's, a superset that adds `at`, `evidence`, `facts`, `rubric` and `state` and lets a spec-phase challenge
  wait for its answer in a later round. Before, gate 2 and stop resolutions refused such a file as invalid.

## 0.5.3 (2026-10-24)

`/harness:idea`, part 2 of 3, cut to a patch by the first real idea session (spec idea-part2: 1 item). 260 tests.

### Fixed

- `/harness:idea <slug>` reads the `rounds` of `intent.json`, not the card count: an empty list is a new idea that runs
  the grilling steps on its dictation, instead of jumping to the challenger with nothing asked; a dir with only
  spec-phase rounds is an interrupted spec, sent to `/harness:spec <slug>` with nothing appended.

### Deferred

- The idea session (3 challenger passes) moved web research, a recommended spec level, a size warning and the split
  into sub-ideas to 13 later entries, each with its `add_when` and the decisions settled for it.

## 0.5.2 (2026-10-24)

`/harness:idea`, part 1 of 3 (the core), built with harness itself (spec idea-core: 13 items). 259 tests.

### Added

- `/harness:idea <idea | memory id | .dictation.json | open idea slug>` is a divergent step before `/harness:spec`: it
  asks whether to build the idea and which version, one decision at a time with real alternatives, and never writes
  `spec.json`. Rounds go to `harness/specs/<slug>/intent.json` with phase `idea` and a kind (`decision`, `assumption`,
  `challenge`), so `/harness:spec <slug>` continues the idea and cites its answers by id.
- Each assumption gets a destination from the user (`investigate`, `accept` the risk, `drop` it). An investigate
  assumption goes to a new `harness:researcher` agent on the user's yes and comes back as a confirmation round
  (`--of <id> --outcome holds|refuted`). An accepted risk reaches `spec.assumptions` with an answer source that L12
  counts.
- A new `harness:challenger` agent (opus, no conversation) returns grounded challenges when the idea is ready or the user
  asks; each pass is 1 round (`harness intent append --pass-file`) and each reply closes its challenge.
- `harness intent card <dir>` prints the readiness card from the rounds alone (no score), and `harness intent discard
  <dir> --reason-file <file>` keeps the dir with `discarded.json`, which spec refuses to continue. Goal mode never runs
  idea, and a not-ready idea stops it.

## 0.5.1 (2026-10-24)

Small spec-check args, built with harness itself in goal mode (spec spec-check-args: 3 items). 246 tests.

### Changed

- The spec-check Workflow args shrink to ids and paths (item-token-cap: 33.8 KB to about 1 to 3 KB): `harness args
  spec-check` writes a context file per requirement to judge under `.harness/specs/<slug>/check/` and one
  `check/coverage.json` for the coverage critics; each judge and critic reads its file by path. The CLI computes the
  fidelity key (the same string as before, so older `fidelity.json` rows still match) and does not send requirements
  that passed unchanged.

### Fixed

- Coverage labels name their sentence by `from` and `at` (its place in its source), and `harness coverage set` reads
  the sentence from `intent.json`. The critic returns only `{label}`, so a critic's sloppy copy can no longer leave a
  sentence uncited on every pass.

## 0.5.0 (2026-10-24)

Goal mode: one command takes a dictation to a delivered spec with 1 human stop. Built with harness itself (specs
auto-goal: 7 items, principle-amend-view: 2, args-shrink: 4, goal-polish: 5, concerns-noise: 4; two of them ran in goal
mode). 240 tests.

### Added

- `/harness:goal <dictation> [lite|full|ultra]` follows the spec, plan and run skills in one session and takes the
  recommended answer at each question and gate, marked `auto` in intent.json (`harness intent append --auto`). The run
  stops with a `review` stop before `harness finish`, so the trunk moves only after the final gate approves; revert is
  `harness abandon`. A fence stop amends itself up to 3 added files per item; permission, security, irreversible and
  outside_worktree stops always wait for the user.
- In goal mode a deviation ruling gets 2 extra fix rounds toward its requirement; one still open merges marked as an
  auto amendment. `harness summary` and the report list the auto answers, auto fence amendments and deviations.
- `harness memory close <ids> --reason-file <file>` closes memory entries with a reason.
- A plan flag of kind `note` holds information that needs no decision: gate 2 lists it and goal mode does not stop.
- A requirement can carry `no_scenario` (answer id and reason) instead of an L3 lint-ignore entry; later requirements
  need no scenario.
- The implementer result has a `notes` field for status, kept in the ledger and the report, never in memory.

### Changed

- The run Workflow args shrink to a skeleton (about 1.5 KB for a 7-item plan instead of 40 KB): `harness args run`
  writes a context file per item under `.harness/runs/<run>/context/`, each agent reads its context by path, and
  `harness args-check` also rebuilds and compares the context files.
- Memory gets only the concerns of an item's last round and the cannot verify notes of its last review; the final
  review closes the run's settled concerns, and a concern's origin names the reviewer or explorer it came from.
- The final phase treats the run's skipped entries like its minor entries, and closes the fixed ones.
- render spec shows each amended principle as old rule and new rule; `harness approve spec` keeps the replaced rule as
  `old` in the changelog entry, and lint L9 warns on an amendment written as a delta ('as written', 'holds',
  'unchanged').

### Fixed

- The runner runs its command with a 600 s Bash timeout in the foreground: a slow merge no longer returns empty stdout.
- `harness summary` of a finished goal run no longer prints the review stop.
- Plan skill step 5 records a P15 keep reply before it writes the lint-ignore entry with that answer id.
- The backlog: 69 of 70 open concerns were triaged and closed with reasons, and the last one was fixed.

## 0.4.5 (2026-10-21)

The minor backlog is empty. Built with harness itself (spec minors-cleanup: 3 items). 209 tests.

### Fixed

- `harness retro` removes the run's `retro.json` when it starts, so a retro that fails on a resumed run leaves no
  `retro.json` of an earlier session. `harness summary` no longer reports that session's status, and run skill step 7
  reads `retro.json` only when it exists.
- A minor entry filed by the final review gets the add_when "The final fix wave fixes it.", not the triage text.
- `harness summary` no longer keeps its unreadable-line count in module state, so 2 calls in 1 process do not share it.

### Changed

- The lessons parse in `lib/cmd/merge.mjs` names what a malformed line loses in a `ponytail:` comment.
- Tests drop a dead import and assert messages that named the removed `result.summary`.

## 0.4.4 (2026-10-18)

The backlog counts only minors that are still open. Built with harness itself (spec close-final-minors: 2 items,
1 gate correction). 203 tests.

### Fixed

- A Minor finding of the final review no longer stays an open minor entry after the final fix wave fixes it. Such
  minors were counted by the backlog signals and led the retro to propose fixing code that was already fixed.

### Changed

- The final reviewer's own Minor findings always go to the final fix wave (tier minor when nothing else needs
  fixing), and their entries close once the wave passes its checks.
- `harness memory minors <run>` adds `final`: the run's open final-origin minor entries. A resumed run sends them to
  the final fix wave without triage, so a failed final wave does not leave them open.

## 0.4.3 (2026-10-18)

A fence stop no longer costs the merged items of a run. Built with harness itself (specs fence-stop-amend: 3 items,
fence-followups: 2 items). The second run hit a fence stop and resumed through the new `harness fence`. 201 tests.

### Added

- `harness fence <run> <item> --add <file>... --by <round id>` adds files to an item's `files.modify`, lints and
  approves the plan again and moves the run's plan sha, so a stopped run resumes with its merged items and the amended
  item reruns with its previous attempt. Any failure after it writes `plan.json` restores `plan.json`, `git.json` and
  the index.
- An implementer or adjudicator stop has an optional `files` list, and `harness record` keeps it in the ledger stop.
- Principle P9: `test/no-empty-catch.test.mjs` fails on an empty catch in `lib/`, `bin/`, `test/` or `workflows/` with
  no `ponytail:` comment inside it or on the line above.

### Changed

- The run skill offers `allow` only for stop classes `permission` and `irreversible`. A `broken_plan` stop with files
  offers the fence amendment or abandon; other classes offer change the plan or cancel.
- Constitution version 7: P7 stays a reviewer check; P9 is the verify check for empty catches.
- `harness begin` and `harness fence` share one "was started with another plan" error from `lib/git-run.mjs`.

## 0.4.2 (2026-10-18)

Clears the last 5 proposals and the retro output defect. Built with harness itself (spec proposal-cleanup-3: 4 items,
4 proposals accepted, 1 rejected). 193 tests.

### Fixed

- `harness retro` prints only the crossed, not-yet-proposed signals (with `needs_proposer` and `report`); the full
  signal list stays in `retro.json`. The runner no longer copies about 50 signals, which failed the output fingerprint
  (`OFP:retro`) once. The run skill says so.

### Changed

- The implementer greps its own diff for `catch` before it writes its output file and gives each hit a rethrow, a
  record of the failure or a `ponytail:` comment naming what is lost.
- `lib/io.mjs` exports `readJsonl(path)`; every strict jsonl read in `lib/` uses it, and the `lines()` helpers of
  `tokens` and `retro` are gone. summary, merge and record keep their tolerant parsing.
- `harness record` checks repeated finding ids with two plain loops; the `--backlog` test covers a minor of another
  run and a non-open minor.

## 0.4.1 (2026-10-18)

Clears the proposal backlog. Built with harness itself (specs proposal-cleanup: 8 items, proposal-cleanup-2: 4 items),
deciding 30 retro proposals (19 accepted, 11 rejected). 186 tests.

### Fixed

- `harness merge` reads its last verify measure only from its own measures of the current run, never from the retro's
  verify-seconds percent values, and the first merge of each run always runs the full verify and re-measures. One slow
  measure no longer skips verify on every later merge. The project constitution sets `merge.verify_max_seconds` to 90.
- `harness record` sets a refutation only on review and ponytail findings; check, merge and finish findings carry none.
- A successful merge or finish removes the merge.json or finish.json a failed attempt left.
- A run id made only of dots no longer writes errors.jsonl outside `.harness/runs`.
- `retro --tokens` and `args-check --hashes` share one strict key=value parser (exit 2 on `a=1=2`, an empty key or a
  blank value).
- `harness summary` reports unreadable jsonl lines instead of dropping them.
- The check failure output no longer carries `fence_outside`; it stays in `<item>.check.json`.
- The refuter prompt reads the agent files by absolute path and uses `git show` only for cited source files.
- The 15 empty catches carry a `ponytail:` comment naming what is lost, or rethrow or record the failure.

### Tests

- Shared errors.jsonl helper, summary and args-run error coverage, a retro-to-summary chain test, and a drift test that
  keeps `agents/implementer.md` in step with the implementer prompt.

## 0.4.0 (2026-10-18)

Caps per-item context and warns about oversized items before they run. Built with harness itself (spec item-token-cap:
5 items, from accepted proposal tokens-growth.2). 170 tests.

### Added

- `harness tokens` records `by_item` in tokens.json: the tokens of each plan item, summed over the agents whose label
  names it, with the item's P15 measure sum.
- `harness tokens estimate <spec dir>` estimates each plan item's tokens as its measure sum times the tokens per measure
  unit of the last runs, and flags items over the mean tokens-per-item by more than `plan.slice.tokens` percent
  (constitution, default 100). Gate 2 of `/harness:plan` runs it and asks split (recommended) or keep for each flagged
  item.

### Changed

- A plan item `context` may list `decisions` and `outcomes` ids; the implementer (every fix round too), the reviewer and
  the ponytail reviewer then get only those. A missing list sends the whole list, so older plans run as before.
  Principles, goal, commands and the whole out-of-scope list stay in every per-item prompt, and reviewers now get
  `commands` too. The planner fills both lists.
- P15 reads its limits through the shared `sliceLimits(root)`.

## 0.3.1 (2026-10-18)

Fixes the two known issues of 0.3.0. Built with harness itself (spec agent-output-and-test-commits: 3 items). 159 tests.

### Fixed

- Every file-writing agent returns `out`, the path it wrote, in its structured result. A result without `out`, or
  with another path, asks the same agent again once with `retry {error_id: 'NOOUT'}` before any runner or CLI call,
  so a reviewer that skips its file no longer costs a CLI refusal. The agent docs say so, and the reviewer, refuter,
  adjudicator and explorer descriptions say they write only their output file instead of Read-only.
- `npm test` no longer commits into the repo that runs it: the final fix wave gets `worktree`, the spec worktree path,
  instead of finding it with `git worktree list`, and the test fixture `git()` throws on a missing cwd.

## 0.3.0 (2026-10-13)

Runners copy no free text and no exit code anymore. Built with harness itself over 5 specs: no-free-text-in-runner,
plan-slice-guard, wire-agent-files, agent-file-retry and runner-exit-in-body. 153 tests.

### Changed

- Agents write their own outputs (reviews, rulings, findings) to files in the run dir, and the CLI reads them by name;
  a runner command carries only file names and ids, never free text.
- With `--fp` the CLI process always exits 0 and puts the real exit code in the signed JSON body as field `exit`, so
  `ofp` covers it. The runner returns only `stdout`; the workflow reads `exit` from the body, and a body without it
  stops the item with `NOEXIT:<cmd>`. Without `--fp` the exit codes stay 0, 1 and 2 (P3 amended).
- Plan lint P15 fails an item over 3 of 4 slice limits (covers, depends_on, files, sentences; set in constitution
  `plan.slice`); `plan lint-ignore` and a broken-plan retro signal go with it.

### Fixed

- A refused agent file (missing or failing its schema) asks that agent again once with `retry` instead of failing the
  item. It works only now that a non-zero exit reaches the workflow intact.

### Known

- `npm test` adds empty `final: fix` commits to the outer repo (`harness/memory/later-a9f8b572.json`).
- A reviewer with 0 findings may answer through structured output and skip its file, which costs one retry
  (`harness/memory/later-c38a3e00.json`).

## 0.2.3 (2026-10-12)

The resume of run trainer-report failed again on W6: the runners decoded the `\u0027` and `\u0060` escapes that 0.2.2
put in its copy-safe JSON into `'` and a backtick, which broke the shell quoting. Any encoding in a command invites a
model to normalize it. With this fix the resume finished: 8 items merged, 0 transcription retries.

### Fixed

- A JSON argument reaches the CLI as a file: the runner writes it with the Write tool under `.harness/tmp/`, and the
  command carries `@.harness/tmp/<hash>.json`. `bin/harness.mjs` checks the hash over the parsed JSON before the
  command runs, so re-escaped text still matches and any other change is a `TRANSCRIPTION`, retried with a new runner.
  The runner gets the Write tool, and `harness args` prints `root` for the absolute path.

### Next

- Agents that write free text will save it themselves, so no runner copies it (`harness/memory/later-0fc71396.json`).

## 0.2.2 (2026-10-12)

From the first run on an existing project: run trainer-report stopped after item W6 was done, because 3 haiku runners
rewrote the `'\''` escape of a finding and dropped the parens around it.

### Fixed

- A runner types only printable ASCII without `'`, backticks, `$` or `!`: JSON arguments write any other character as
  `\uXXXX`, which reads back as the same text, so no argument needs shell escaping. Any other argument outside that
  alphabet stops the run before a runner types it, and a test keeps `harness()` the only place that starts a runner.
- With `--fp` the CLI prints its output in the same alphabet, signed with `ofp`. A copy the runner changed stops the
  run instead of running the command again.
- A resume keeps the commits of an item whose last attempt ended on a run error: `harness begin` reuses its branch and
  the implementer finishes from them. Any other leftover branch is replaced, so `/harness:run` no longer removes
  worktrees by hand.

## 0.2.1 (2026-10-12)

Built by the first live run of harness on itself (spec `record-outcome-transcription`: 4 items, one parallel wave, fix
rounds, a stop and a resume).

### Added

- Every harness command a runner types carries `--fp`, a fingerprint of its arguments that `bin/harness.mjs` recomputes
  before it runs anything. A mismatch exits 2 with code `TRANSCRIPTION` and the run retries with a new runner, 3 in
  total; output with no `fp` means the command ran unchecked, and the run stops.
- `record` builds the parked memory entry from a `defer` ruling itself, so the workflow no longer copies it into the
  outcome. A `defer` ruling that matches no finding exits 2 before anything is written.
- Stop class `permission`: a denied command stops the run with the command and directory to allow, instead of
  `broken_plan`, and the resume recommends allowing it rather than changing the plan.

### Changed

- A command's output in a check result is its last 40 lines, capped at 2000 characters (was the last 4000
  characters), so the failing tail stays readable.

### Fixed

- The test-to-source ratio check no longer cuts tests the plan asked for: the test floor is now
  `tests.lines_per_planned_test` (default 15) per test the plan names for the item, when that beats `tests.test_floor`.
- An unknown command sent with a matching `--fp` echoes the fp, so the run reports the real error.
- The fidelity judge sees the question with each answer it checks, so a short approval like "de acuerdo" is not refuted.
- Onboard allows edits to `harness/glossary.json`, which `/harness:spec` writes.

## 0.2.0 (2026-10-11)

### Changed

- Gate figures are drawn by `harness render` from the spec and plan data, as inline SVG that follows the page theme. The
  spec page shows a traceability map (outcomes, scenarios, requirement areas) with an outcome no scenario reaches and a
  scenario without a requirement highlighted. The plan page shows the waves with the critical path highlighted.
- harness no longer needs interfig: `tools.interfig`, `schemas/figure.schema.json`, the figure step check in lint L3
  and the later rule P8 are gone. A `figures` field in an older spec is ignored.

### Fixed

- No gate page ever showed its figure: onboard never set the interfig path, the spec agent wrote figures with only step
  ids, and the harness's own spec sits outside `harness/specs`. `harness render` now takes the repo root from the CLI.

### Docs

- README rewritten for a public repo: why, quick start, a walk through one feature, what a run does, levels, learning
  loop. MIT LICENSE added.

## 0.1.0 (2026-10-11)

First version. Each decision behind it is in `specs/harness/` (intent rounds R1–R85, requirements up to R189, plan items
W1–W55).

### Pipeline

- `/harness:onboard`: constitution from the baseline, detected repo facts and the user's answers; allow rules for a run; `sync`
  adds the rules a newer harness needs to an onboarded repo.
- `/harness:spec`: grilling rounds, cited requirements, spec lint, a fidelity judge per requirement, a coverage critic, gate 1.
  A change to a delivered spec starts a new spec.
- `/harness:plan`: fresh-context planner, plan lint (P1–P14), `flags` for departures and gaps, gate 2.
- `/harness:run`: run workflow with waves by `depends_on`, a git worktree per item, review with refuters, fix rounds, breaker
  and adjudicator, merge into a spec branch, final review and fix wave, audit, finish onto trunk, retro and report. Resume from
  the ledger, including a stop the user allows.
- Learning loop: retro signals, proposer, proposals at the gates, backlog memory, harness dictations from accepted proposals.

### Validation

- Smoke 1 (headless lite run), smoke 2 (interactive spec and plan), smoke 3 (default permission mode, a change on a delivered
  spec), smoke 4 (auto mode, onboard sync): each passed end to end, and every defect found was fixed with a test.
- Reviews 1–4: general review, data loss and tokens, user-journey walkthrough, the smoke 3 fixes with an independent reviewer.
- Smoke 4 numbers: full cycle 8.5 min, planner 55 s, run 1 min 40 s.
- 96 tests (`npm test`).
