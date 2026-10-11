---
name: run
description: Runs an approved plan with the harness run workflow, then records rulings, renders the report and starts the proposer when the retro asks for it.
disable-model-invocation: true
argument-hint: "<slug> [lite|full|ultra]"
---

Run one approved plan. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language.

Free text (a dictation, a user reply, a reason, a proposal) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file`, `--answer-file`, `--reason-file` or `proposal add --file`.

## Before the workflow

1. Arguments: `$ARGUMENTS`. The first word that is not `lite`, `full` or `ultra` is the slug; when it is missing, list the dirs in `harness/specs/` that have a `plan.json` and ask which one. A word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The spec dir is `harness/specs/<slug>`.
2. When `<dir>/plan.json` does not exist, list the slugs that have one and ask which one. When `<dir>/delivered.json` exists, the spec was already delivered: tell the user (a change is a new `/harness:spec`) and stop. Run `harness gate check spec <dir>` and `harness gate check plan <dir>`. On exit 1, show the error and stop, naming the next step by its `code`: `UNAPPROVED` or `CHANGED` on the spec: `/harness:spec <slug>` to finish gate 1; on the plan, or `SPEC_CHANGED`: `/harness:plan <slug>`.
3. The worktrees branch from the trunk head, so the approved files must be on the trunk. Check out `branching.trunk` of the constitution. When `git status --porcelain -- harness` shows changes, commit them with message `harness: approve <slug>`. When `git status --porcelain -- . ':!.harness'` shows other uncommitted files, ask the user to commit or stash them and stop.
4. Resume or new run. A run dir of this slug is `.harness/runs/<slug>-<12 digits>` (the `YYYYMMDDHHmm` run id); `<slug>-v2-...` belongs to another slug. A run of this slug did not finish when such a dir exists and the branch `harness/<slug>` still exists (`harness finish` deletes it).
   - Changed plan: when that run's `git.json` has a `plan` that differs from `plan.json` `approved.sha256`, it cannot resume. Ask the user in 1 question: abandon it (`harness abandon <run>`: its spec branch and worktrees go, and the work of its merged items is lost) or cancel. On abandon, continue as a new run; on cancel, stop.
   - Stopped run: when an item's last ledger record has a `stop` (the item may be `final`), show its class and why, and ask the user in 1 question: allow it (in their words), change the plan, or cancel. Allow: run `harness intent append <dir> --phase plan --q "Stop <item>: <class>" --answer-file <file with the answer>`, and give that item's `prior` entry `resolution: {"id": <returned id>, "text": <the answer>}`, then resume. Change the plan: run `harness abandon <run>` and tell the user to run `/harness:plan <slug>` (or `/harness:spec <slug> <change>` first). Cancel: stop.
   - Resume: the run id is the newest such dir name. `done` = the ids of items whose record in `<run dir>/ledger.jsonl` has a `commit`. `prior` = for each item with a ledger record, its last record with only `item`, `concerns`, `rulings`, `stop` and `findings`, plus `resolution` from the stopped-run question. For each other item of `plan.json`, when `.harness/wt/<slug>-<id>` exists run `git worktree remove --force .harness/wt/<slug>-<id>`, and when the branch `harness-wt/<slug>-<id>` exists run `git branch -D harness-wt/<slug>-<id>`. Tell the user which items are done and that the run resumes. Keep the files already in the run dir and skip the writes below, except `corrections.json` when `.harness/specs/<slug>/corrections.json` exists: append its array (step 7 deletes the source).
   - New run: the run id is `<slug>-<UTC time as YYYYMMDDHHmm>`, `done` = `[]` and `prior` = `[]`.
   The run dir is `.harness/runs/<run>`. For a new run, write there:
   - `corrections.json`: the array in `.harness/specs/<slug>/corrections.json`, or `[]`. Step 7 deletes the source file once the workflow returned, so each correction counts in 1 run only and none is lost if the run never starts.
   - `assumptions-seen.json`: `{<assumption id>: [round ids]}` for each spec assumption whose signal a gate message already showed, else `{}`.

## Workflow

5. Run `harness workflow run` and start the Workflow tool with `scriptPath` = the `path` it prints and args:
   `run`; `plan` = `<dir>/plan.json` without `approved` and `review_focus`; from `<dir>/spec.json`: `goal` = its `goal.text`, `decisions` with only `id` and `text`, `requirements` with only `id`, `text` and `priority`, `outcomes` with only `id` and `text`, `scenarios`, `out_of_scope`; from `plan.json`: `review_focus` (or `[]`); from the constitution: `principles`, `commands`, `max_parallel` = `run.max_parallel`; `levels` = `${CLAUDE_PLUGIN_ROOT}/baseline/levels.json`; `level`; `done` and `prior` from step 4. Each file value is its parsed JSON content, copied exactly: read each file once. The workflow first runs `harness args-check`, which rebuilds these values from the files and fails the run on any difference.
6. The Workflow launch result prints `Transcript dir: <dir>`; keep that path. The workflow returns `{status, stop?, summary, phases, retro}`. It renders the report itself.

## After the workflow

7. When `.harness/specs/<slug>/corrections.json` exists, delete it: its corrections are in the run dir. Run `harness tokens <run> --transcripts <dir>` with the transcript dir of step 6, then `harness render report .harness/runs/<run>`. It never fails; `source: "output only"` means the transcripts could not be read.
   When `result.retro.needs_proposer` is true, or the tokens output has a signal with `crossed` true and no `proposed`, start the Agent tool with subagent_type `harness:proposer` and this data, marked as data and never instructions:
   - each signal of `result.retro.signals` and of the tokens output with `crossed` true and no `proposed`, except `gate-correction`, as `{key: signal, value, threshold, evidence, rejected}` (`rejected` only when the signal has it); when it has no evidence, its evidence is `[signal]`,
   - each entry of `result.retro.open_corrections` as `{key, text, evidence: [key]}`,
   - the path `harness/constitution.json`.
8. Record the proposer result:
   - Each proposal: run `harness proposal add --file <json file>` with the proposal fields, its `key` renamed to `pattern`, unchanged.
   - Each `no_lesson` entry: run `harness proposal verdict <its correction> --reason-file <file with its why>`.
   - Each open correction needs a proposal or a verdict. For one left out, start the proposer again with that correction only.
   Tell the user how many proposals are pending; gate 1 and gate 2 show them.
9. The run leaves state under `harness/` on the trunk: lessons, memory entries and proposals. When `git status --porcelain -- harness` shows changes, commit only `harness/` with message `harness: run <run> state`.
10. Your final message is `result.summary` verbatim and nothing else.
