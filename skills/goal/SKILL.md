---
name: goal
description: Goal mode. Takes a dictation to a delivered spec in 1 session by following the spec, plan and run skills with their recommended answers, and stops once for a final review before the trunk moves.
disable-model-invocation: true
argument-hint: "<dictation or ready idea slug> [lite|full|ultra]"
---

Goal mode: one dictation goes through spec, plan and run in this session, with 1 human stop at the end. Every answer goal mode takes instead of the user is marked auto in intent.json, so the user sees it in the summary and can revert it.

## Steps

1. Arguments: `$ARGUMENTS`. A last word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level` of `harness/constitution.json`. Before that level word, a last word `direct` or `planned` is the mode of this call. With no mode word, ask the user first, before the spec skill is read: direct (recommended) or planned. This is a real question: the recommended answers override below never answers it. Keep the reply as the mode. The rest is the dictation, or the slug of a ready idea; it goes to spec step 2 as it is.
2. Read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<dictation> <level>`.

The spec skill reaches the plan and run skills through its handoffs, so the overrides below apply to them too. Follow them as written, with only the overrides below. Their steps are not copied here: on any conflict their text holds, except where an override names the step.

## Overrides

- Recommended answers. Each question those skills put to the user (a grilling question, a multiple-choice question, gate 1, gate 2, split or keep) takes its recommended answer instead. Write that answer with the Write tool to a file under `.harness/tmp/` and append it as the skill says, adding `--auto`: `harness intent append <dir> --phase <phase> --q-file <file> --answer-file <file> --auto`. A question with no recommended answer stops goal mode: ask the user and wait. A flag of kind `note` does not stop goal mode.
- Idea (spec step 3): goal mode never runs `/harness:idea`, which is always interactive, and never reads its skill file. A ready idea (`rounds` above 0 and `ready` true) continues with no question. A not-ready idea stops goal mode: show the open items of its card (the ids in `assumptions.ids` and `challenges.ids`) and wait, with no auto answer.
- Grilling (spec step 4 and step 7): build rounds until the frontier is empty, whatever `grilling[<level>].rounds` says. Each question of a round takes its recommended answer, appended with `--auto`.
- Build mode (after the spec skill has run `harness intent init`, or kept the `intent.json` of a ready idea): write the reply to the mode question, or the mode word of the call when it had one, verbatim with the Write tool to a file under `.harness/tmp/` and run `harness intent append <dir> --phase plan --q "Build mode" --answer-file <file>`, without `--auto`. Its returned id is the Build mode id.
- Gate 1 (spec step 14): the auto message approves. Run `harness approve spec <dir> --by <round id of that auto message>`.
- Build branch (spec step 15): take the branch of the recorded mode with no question: direct runs `harness plan direct <dir> --by <Build mode id>` and hands off to the run skill with the word direct, planned reads the plan skill. In direct, the plan lint and gate 2 overrides never apply; the rest of goal mode stays.
- Plan lint (plan step 5): a P15 failure takes split. After 3 failed passes, each question takes its recommended answer. A spec gap stops goal mode: show the failures and wait.
- Gate 2 (plan step 6 and step 7): each flagged token estimate takes split, a gate correction. A plan flag of kind `conflict` takes the answer that follows its requirement: rerun the planner with that answer. A `conflict` flag that names a concrete failure of following its requirement (a step that breaks, data that is lost) stops goal mode like a gap. A plan flag of kind `gap` stops goal mode: ask the user and wait. Then the auto message approves: run `harness approve plan <dir> --by <ids>` with the auto approval round id plus each plan-phase round id.
- Pending proposals (gate 1, gate 2, run step 8): list them and leave them pending. Goal mode never accepts or rejects one.
- Uncommitted files (run step 3): files outside `harness/` stop goal mode: ask the user to commit or stash them and wait.
- Run call (run step 5): add the word `goal` after the level: `harness args run <slug> <run> <level> goal`, with each `--resolution <item>=<id>`.
- Run summary (run step 10): show the summary. When the workflow returned a stop, the summary is not the final message: handle each stopped item as run step 4 says, with the overrides below, in this session, then go back to run step 5.
- Fence stop (run step 4, class `broken_plan` with files): take the fence amendment with an auto answer. Run `harness intent append <dir> --phase plan --q "Fence <item>: <files>" --answer-file <file> --auto`, then `harness fence <run> <item> --add <files> --by <returned id>`. When `harness fence` exits 1 (code `FENCE_CAP` over 3 files added by auto amendments to 1 item in a run, `FENCE_PATH` for a file outside the path limits, or `FENCE_EMPTY` for an amendment that adds no file), stop goal mode: show the error and its data, ask the user fence amendment or abandon, and wait.
- Other stops (run step 4): a `permission`, `security`, `irreversible` or `outside_worktree` stop, or a `broken_plan` stop without files, stops the run: ask the user the question run step 4 gives its class and wait. No auto answer.
- Final gate (run step 4, class `review` on item `final`): the one stop that asks the user. After run steps 7 to 10, follow run step 4 for it: show the summary with its goal-mode decisions, name each pending proposal, and ask approve or revert. Append the user's answer verbatim, without `--auto`. Approve resumes the run with `--resolution final=<returned id>` and the word `goal`, and the run finishes; revert is `harness abandon <run>`.
