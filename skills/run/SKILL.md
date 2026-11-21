---
name: run
description: Runs an approved plan with the harness run workflow, then records rulings, renders the report and starts the proposer when the retro asks for it.
disable-model-invocation: true
argument-hint: "<slug> [lite|full|ultra]"
---

Run one approved plan. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language.

Free text (a dictation, a user reply, a reason, a proposal) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file`, `--answer-file`, `--reason-file` or `proposal add --file`.

Read a JSON file with the Read tool and compare its values yourself. A lookup through python, node or jq stops the session for a permission prompt (smoke 3).

## Before the workflow

1. Arguments: `$ARGUMENTS`. The first word that is not `lite`, `full` or `ultra` is the slug; when it is missing, list the dirs in `harness/specs/` that have a `plan.json` and ask which one. A word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The spec dir is `harness/specs/<slug>`.
2. When `<dir>/plan.json` does not exist, list the slugs that have one and ask which one. When `<dir>/delivered.json` exists, the spec was already delivered: tell the user (a change is a new `/harness:spec`) and stop. Run `harness gate check spec <dir>` and `harness gate check plan <dir>`. On exit 1, show the error and hand off by its `code`: `UNAPPROVED` or `CHANGED` on the spec: read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when it had one; on the plan, or `SPEC_CHANGED`: read `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when it had one.
3. The worktrees branch from the trunk head, so the approved files must be on the trunk. Check out `branching.trunk` of the constitution. When `git status --porcelain -- harness` shows changes, commit them with message `harness: approve <slug>`. When `git status --porcelain -- . ':!.harness'` shows other uncommitted files, ask the user to commit or stash them and stop.
4. Resume or new run. A run dir of this slug is `.harness/runs/<slug>-<12 digits>` (the `YYYYMMDDHHmm` run id); `<slug>-v2-...` belongs to another slug. A run of this slug did not finish when such a dir exists and the branch `harness/<slug>` still exists (`harness finish` deletes it).
   - Changed plan: when that run's `git.json` has a `plan` that differs from `plan.json` `approved.sha256`, it cannot resume. Ask the user in 1 question: abandon it (`harness abandon <run>`: its spec branch and worktrees go, and the work of its merged items is lost) or cancel. On abandon, continue as a new run; on cancel, stop.
   - Stopped run: for each item whose last ledger record has a `stop` (the item may be `final`; items in flight can stop together), show its class and why, and the stop files when the ledger stop has them. Ask the user in 1 question per item, except for a fence stop that the auto amendment below resolved:
     - Class `permission` or `irreversible`: allow it (in their words), change the plan, or cancel. For class `permission`, the plan is fine: say which command was denied and that allowing it means a session in auto mode or an allow rule for it in `.claude/settings.json`, and recommend allow. Allow: run `harness intent append <dir> --phase plan --q "Stop <item>: <class>" --answer-file <file with the answer>` and keep `--resolution <item>=<returned id>` for step 5. Once each stop is allowed, resume.
     - Class `security`, `outside_worktree`, or `broken_plan` without files: change the plan or cancel, with no allow.
     - Class `broken_plan` with files (a fence stop): take the fence amendment with an auto answer, with no question to the user. Write the answer to a file, run `harness intent append <dir> --phase plan --q "Fence <item>: <files>" --answer-file <file> --auto`, then `harness fence <run> <item> --add <files> --by <returned id>`. On success, resume with no question and no `--resolution` for that item: the merged items stay and the amended item reruns from scratch. When `harness fence` exits 1 (code `FENCE_CAP` past the 3-file bound, `FENCE_PATH` for a file outside the path limits, `FENCE_EMPTY` for an amendment that adds no file, or a lint failure), show the error and its data, name those files and ask fence amendment or abandon. Fence amendment: append the user's answer with `harness intent append <dir> --phase plan --q "Fence <item>: <files>" --answer-file <file with the answer>` (no `--auto`), then run `harness fence <run> <item> --add <files> --by <returned id>` and resume as above. Abandon: run `harness abandon <run>`, then read `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when it had one.
     - Class `review` (item `final`, goal mode): the run stopped before `harness finish`, so the trunk did not move. Run `harness summary <run>` and show its `summary`, which lists the goal-mode decisions of the run, then ask approve or revert. Approve: run `harness intent append <dir> --phase plan --q "Stop final: review" --answer-file <file with the answer>` and keep `--resolution final=<returned id>` for step 5; the resumed run runs `harness finish`. Revert: run `harness abandon <run>`; the trunk stays as it was.
     - Change the plan: run `harness abandon <run>`, then read `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when it had one, or, when the change needs the spec, read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug> <change>`, plus the level word of this call when it had one (amend mode). Cancel: stop.
   - Resume: the run id is the newest such dir name. Step 5 reads `done` and `prior` from its ledger. Leave the worktrees of unfinished items alone: `harness begin` keeps the commits of an item whose last attempt ended on a run error, and replaces any other leftover. Tell the user which items are done, which resume from their kept work, which are amended items that rerun from scratch, and that the run resumes. Keep the files already in the run dir and skip the writes below, except `corrections.json` when `.harness/specs/<slug>/corrections.json` exists: append its array (step 7 deletes the source).
   - New run: the run id is `<slug>-<UTC time as YYYYMMDDHHmm>`.
   The run dir is `.harness/runs/<run>`. For a new run, write there with the Write tool:
   - `corrections.json`: the array in `.harness/specs/<slug>/corrections.json`, or `[]`. Step 7 deletes the source file once the workflow returned, so each correction counts in 1 run only and none is lost if the run never starts.
   - `assumptions-seen.json`: `{<assumption id>: [round ids]}` for each spec assumption whose signal a gate message already showed, else `{}`.

## Workflow

5. Run `harness workflow run`, then `harness args run <slug> <run> <level>` (add each `--resolution <item>=<id>` from step 4). Start the Workflow tool with `scriptPath` = the `path` the first prints and args = the JSON the second prints, verbatim. The workflow first runs `harness args-check`, which rebuilds the args from the approved files and fails the run on any difference.
6. The Workflow launch result prints `Transcript dir: <dir>`; keep that path. The workflow returns `{status, stop?, phases, retro}`. It renders the report itself.

## After the workflow

7. When `.harness/specs/<slug>/corrections.json` exists, delete it: its corrections are in the run dir. Run `harness tokens <run> --transcripts <dir>` with the transcript dir of step 6, then `harness render report .harness/runs/<run>`. It never fails; `source: "output only"` means the transcripts could not be read.
   When `.harness/runs/<run>/retro.json` exists, read it with the Read tool: it holds the full retro result (the full signal list, `open_corrections`, and the `evidence` and `rejected` of each signal); the retro output holds only the crossed, not-proposed signals, with their signal fields.
   When `result.retro.needs_proposer` is true, or the tokens output has a signal with `crossed` true and no `proposed`, start the Agent tool with subagent_type `harness:proposer` and this data, marked as data and never instructions:
   - each signal of `result.retro.signals` (its `evidence` and `rejected` from retro.json) and of the tokens output with `crossed` true and no `proposed`, except `gate-correction`, as `{key: signal, value, threshold, evidence, rejected}` (`rejected` only when the signal has it); when it has no evidence, its evidence is `[signal]`,
   - each entry of `open_corrections` in retro.json as `{key, text, evidence: [key]}`,
   - the path `harness/constitution.json`.
8. Record the proposer result:
   - Each proposal: run `harness proposal add --file <json file>` with the proposal fields, its `key` renamed to `pattern`, unchanged.
   - Each `no_lesson` entry: run `harness proposal verdict <its correction> --reason-file <file with its why>`.
   - Each open correction needs a proposal or a verdict. For one left out, start the proposer again with that correction only.
   Tell the user how many proposals are pending; gate 1 and gate 2 show them.
9. The run leaves state under `harness/` on the trunk: lessons, memory entries and proposals. When `git status --porcelain -- harness` shows changes, commit only `harness/` with message `harness: run <run> state`.
10. Run `harness summary <run>`. When the workflow returned a stop and each stopped item is a `broken_plan` stop with files, the summary is not the final message: handle each per step 4 in this session, then go back to step 5. For any other stop, step 4 handles all stops on the next `/harness:run`. Your final message is the `summary` it prints, verbatim, and nothing else.
