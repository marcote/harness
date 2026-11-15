---
name: plan
description: Writes plan.json for an approved spec with a fresh-context planner agent, lints it and runs gate 2.
disable-model-invocation: true
argument-hint: "<slug> [lite|full|ultra]"
---

Plan one approved spec. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language; plan.json and intent questions are in English, answers stay verbatim.

Free text (a dictation, a user reply, a reason, a proposal) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file`, `--answer-file`, `--reason-file` or `proposal add --file`.

Read a JSON file with the Read tool and compare its values yourself. A lookup through python, node or jq stops the session for a permission prompt (smoke 3).

## Setup

1. Arguments: `$ARGUMENTS`. The first word that is not `lite`, `full` or `ultra` is the slug; when it is missing, list the dirs in `harness/specs/` and ask which one. A word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The spec dir is `harness/specs/<slug>`.
2. When `<dir>/spec.json` does not exist, list the slugs that have one and ask which one. When `<dir>/delivered.json` exists, the spec was already delivered: tell the user (a change is a new `/harness:spec`) and stop. Run `harness gate check spec <dir>`. On exit 1 the spec is unapproved or changed after approval: show the error and read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug>` (then the change to make, when there is one), plus the level word of this call when it had one to finish gate 1; the spec gate 1 handoff then reaches this skill again.
3. Read `${CLAUDE_PLUGIN_ROOT}/baseline/levels.json` and take `planner[<level>]`.

## Plan

4. Start the Agent tool with subagent_type `harness:planner`, the `model` and `effort` of that row, and a prompt that names only these paths and values:
   - spec `<dir>/spec.json`, constitution `harness/constitution.json`, output `<dir>/plan.json`,
   - `level` = this call's level, `base` = the output of `git rev-parse <constitution branching.trunk>`, `spec.id` = the slug, `spec.sha256` = the spec's `approved.sha256`.
   The planner reads nothing else from this conversation.
5. Run `harness lint plan <dir>/plan.json`. A failure only `spec.json` can fix is a spec gap: a message that a spec element (a surface, a scenario, a requirement) does not exist. A P1 failure is the planner's copy of the spec hash: restart the planner like other failures. On a spec gap, do not restart the planner: show the failures and read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug> <the gap in one line>`, plus the level word of this call when it had one (amend mode); the spec gate 1 handoff then reaches this skill again. On other failures, start the planner again with the failures as JSON and the same paths. After 3 failed passes, turn each open failure into a numbered question with a recommended answer and ask the user as 1 round (step 7 records the reply), then start the planner with the answers. A P15 failure is an item too large for 1 slice: its question offers split (recommended) or keep. When the user keeps the item, first append the reply as step 7 says (`harness intent append <dir> --phase plan --q-file <file with the question> --answer-file <file with the reply>`), then append `{"rule": "P15", "pointer": <the failure pointer>, "reason": <the answer id that harness intent append printed>}` to `<dir>/lint-ignore.json` with the Write tool, creating the array when the file is missing, and run `harness lint plan <dir>/plan.json` again.

## Gate 2

6. Run `harness render plan <dir>` and give the user the HTML path. Then run `harness tokens estimate <dir>`. For each id in its `flagged` list, warn in chat with the item `estimate`, the `mean` and the `threshold`, and ask: split into smaller buildable slices (recommended) or keep. A split answer is a gate correction (step 7). When the output has no estimate (`reason`), say so in 1 line and go on. In chat list each plan `flags` entry first: a `conflict` departs from the requirement it cites and needs the user's decision (keep the plan, or follow the requirement and rerun the planner with that answer); a `gap` needs the user's decision; a `note` needs none, so list it without asking. Then list each pending proposal in `harness/proposals.json` (accept with `harness proposal accept <id>` and, when it prints a `dictation` path, tell the user that file is a dictation for `/harness:spec` in the harness repo; reject with `harness proposal reject <id> --reason-file <file with the user's reason>`; each one needs the user's decision) and the open backlog counts by kind from `harness memory counts`.
7. Append each user message at the gate verbatim with `harness intent append <dir> --phase plan --q "Gate 2" --answer-file <file with the message>`.
   - A message that asks for any change to the plan is a gate correction: append its text to the array in `.harness/specs/<slug>/corrections.json`. Start the planner with the change and the same paths. Go back to step 5.
   - A message that asks for a change only the spec can carry (a requirement, a scenario, a surface, a decision) is a gate correction too, but the plan cannot apply it: record it the same way, read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug> <the change in one line>`, plus the level word of this call when it had one (amend mode); the spec gate 1 handoff then reaches this skill again.
   - A message that approves: run `harness approve plan <dir> --by <ids>`, where `<ids>` is the approval round id plus each plan-phase round id of intent.json, comma-separated. On exit 1, show the error and data and fix it with the user.
8. Hand off to the run skill. Only the approve in step 7, run on a user message at gate 2, leads here; a handoff never approves a gate. With no extra question, read `${CLAUDE_PLUGIN_ROOT}/skills/run/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when step 1 found one (with none, the run skill takes the constitution level). When the approval message also says to stop there, tell the user the next step is `/harness:run <slug>` and stop.
