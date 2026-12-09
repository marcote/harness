---
name: onboard
description: Writes the project constitution once, from the plugin baseline, detected repo facts and the user's answers. On an onboarded project, adds the allow rules a newer harness needs.
disable-model-invocation: true
argument-hint: "[lite|full|ultra]"
---

Onboard this project to the harness. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language; every file you write is in English.

Arguments: `$ARGUMENTS`. A word `lite`, `full` or `ultra` there is the user's answer for the default level.

1. If `harness/constitution.json` exists, the project is already onboarded: onboarding never overwrites it. Run `harness onboard sync`, which adds to `.claude/settings.json` the allow rules a newer harness needs and the file lacks. When `allow_added` is not empty, show it and commit `.claude/settings.json` with message `harness: sync permissions`. Tell the user the project is onboarded, then stop.
2. When `git rev-parse --git-dir` fails, the project is not a git repo: ask the user to allow `git init`, run it, and go on (step 8 makes the first commit). Run `harness onboard detect`. Read `${CLAUDE_PLUGIN_ROOT}/baseline/constitution.json` for the baseline principles.
3. Ask the user, in 1 numbered message, only these questions, each with the recommended value from `recommended`:
   - Each value detect could not fill: `commands.test` when `recommended.commands` has no `test`, `commands.verify` when it is empty.
   - 1 question for deltas: "Keep these values, or name the ones to change?" followed by `trunk`, `level`, `max_parallel`, `worktree_setup` and the detected commands as a short list. Skip `level` when the arguments named it.
   - When `plugins` is not empty: "Disable any of these plugins in this project's settings only?" Recommend none. User settings stay untouched.
   Never ask for a value that detect found and the user did not want to change. Never ask about the baseline principles: they change later only through spec amendments.
4. Write `.harness/onboard-answers.json` with only the keys the user answered or changed: `commands`, `trunk`, `level`, `max_parallel`, `worktree_setup`, `disable_plugins`. Write `{}` when the user kept every recommendation.
5. Run `harness onboard apply .harness/onboard-answers.json`. On an error, show it, ask for the missing value and run it again.
6. Run `harness lint constitution harness/constitution.json`. Show each failure with its pointer and fix it with the user.
7. Run `harness render constitution` and give the user the HTML path, the files from `wrote`, `allow_added` and any `plugins_kept_enabled`.
8. Commit only the files in `wrote` with message `harness: onboard`, so `/harness:run` starts from a clean trunk with a first commit.
9. Tell the user the next step: `/harness:direct <dictation>` (recommended: spec, then one builder for the whole spec and a final review), or `/harness:spec <dictation>` to answer each question and pick the build mode after gate 1.
