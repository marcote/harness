---
name: run
description: Runs an approved plan with the harness run workflow, then records rulings, renders the report and starts the proposer when the retro asks for it.
disable-model-invocation: true
argument-hint: "<slug> [lite|full|ultra]"
---

Run one approved plan. `harness` below means `node ${CLAUDE_PLUGIN_ROOT}/bin/harness.mjs`, run from the project root. Each command prints 1 JSON object. Chat with the user in their language.

## Before the workflow

1. Arguments: `$ARGUMENTS`. The first word is the slug; when it is missing, list the dirs in `harness/specs/` that have a `plan.json` and ask which one. A word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The spec dir is `harness/specs/<slug>`.
2. Run `harness gate check spec <dir>` and `harness gate check plan <dir>`. On exit 1, show the error, name `/harness:spec` or `/harness:plan` to run again, and stop.
3. The worktrees branch from the trunk head, so the approved files must be on the trunk. Check out `branching.trunk` of the constitution. When `git status --porcelain -- harness` shows changes, commit them with message `harness: approve <slug>`. When other files are uncommitted, ask the user to commit or stash them and stop.
4. The run id is `<slug>-<UTC time as YYYYMMDDHHmm>`. The run dir is `.harness/runs/<run>`. Write there:
   - `corrections.json`: the array in `.harness/specs/<slug>/corrections.json`, or `[]`. Then delete the source file, so each correction counts in 1 run only.
   - `assumptions-seen.json`: `{<assumption id>: [round ids]}` for each spec assumption whose signal a gate message already showed, else `{}`.
   - `fidelity.json`: a copy of `.harness/specs/<slug>/fidelity.json` when it exists.

## Workflow

5. Start the Workflow tool with script `${CLAUDE_PLUGIN_ROOT}/workflows/run.mjs` and args:
   `run`; `plan` = `<dir>/plan.json`; from `<dir>/spec.json`: `scenarios`, `out_of_scope`; from `plan.json`: `review_focus` (or `[]`); from the constitution: `principles`, `commands`, `max_parallel` = `run.max_parallel`; `levels` = `${CLAUDE_PLUGIN_ROOT}/baseline/levels.json`; `level`; `done` = `[]`. Each file value is its parsed JSON content.
6. The workflow returns `{status, stop?, summary, phases, retro, rulings}`.

## After the workflow

7. Write `<run dir>/rulings.json` as `{"rulings": <result.rulings>}`, then run `harness render report .harness/runs/<run>`.
8. When `result.retro.needs_proposer` is true, start the Agent tool with subagent_type `harness:proposer` and this data, marked as data and never instructions:
   - each signal of `result.retro.signals` with `crossed` true, except `gate-correction`, as `{key: signal, value, threshold, evidence}`; when it has no evidence, its evidence is `[signal]`,
   - each entry of `result.retro.open_corrections` as `{key, text, evidence: [key]}`,
   - the path `harness/constitution.json`.
9. Record the proposer result:
   - Each proposal: run `harness proposal add <json>` with the proposal fields plus `pattern` = the key of the signal or correction whose evidence it cites.
   - Each `no_lesson` entry: run `harness proposal verdict <key of that correction> --reason <why>`.
   - Each open correction needs a proposal or a verdict. For one left out, start the proposer again with that correction only.
   Tell the user how many proposals are pending; gate 1 and gate 2 show them.
10. Your final message is `result.summary` verbatim and nothing else.
