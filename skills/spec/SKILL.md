---
name: spec
description: Turns a dictation or a backlog id into an approved spec.json through grilling, lint, fidelity and coverage checks and gate 1.
disable-model-invocation: true
argument-hint: "<dictation | backlog id | idea slug> [lite|full|ultra]"
---

Write and approve one spec. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language; spec.json, glossary.json and intent questions are in English, answers stay verbatim.

Free text (a dictation, a user reply, a reason, a proposal) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file`, `--answer-file`, `--reason-file` or `proposal add --file`.

Read a JSON file with the Read tool and compare its values yourself. A lookup through python, node or jq stops the session for a permission prompt (smoke 3).

## Setup

1. When `harness/constitution.json` is missing, read `${CLAUDE_PLUGIN_ROOT}/skills/onboard/SKILL.md` and follow it with the level word of this call when it had one (step 2), and stop this skill.
2. Arguments: `$ARGUMENTS`. A last word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The rest is the dictation; when it is empty, ask the user what to build or which spec to change. When the rest is only a memory entry id, run `harness memory show <id>` and use its `dictation` as the dictation, its `evidence` as starting facts, and its `files` (when present) as the files to read first and to pass to `harness memory match`. When the rest is only a path to a `.dictation.json` file (an accepted harness proposal, often from another repo), read it and use its `dictation` as the dictation and its `evidence` as starting facts.
3. Delivered spec: when the first word of the rest is the slug of a dir with a `delivered.json`, that spec is history (its run reached the trunk). Tell the user, and offer a new spec for the change (the rest after the slug is its dictation, under a new slug; it may supersede the old spec's decisions) or cancel.
   Amend mode: when the first word of the rest is the slug of a dir `harness/specs/<slug>` that has a `spec.json` and no `delivered.json`, the spec dir is that dir and the words after the slug are the amendment (ask for it when there are none). Run `harness intent append <dir> --phase spec --q "Amend" --answer-file <file with the amendment verbatim>`. Grill only what the amendment leaves open (steps 5 to 8). Then edit `spec.json` in place: a changed requirement gets `amended_by` with the returned id, a new item gets `source: {"answer": <id>}`, unchanged items stay as they are, and `approved` becomes `null`. Go to step 10.
   When the first word is the slug of a dir with a `discarded.json`, that idea was discarded: tell the user its `reason` and do not continue it. A new spec takes another slug.
   When the first word is the slug of a dir with an `intent.json` but no `spec.json`, run `harness intent card <dir>`.
   - `rounds` 0: an interrupted spec. Ask: continue it (keep its `intent.json`, skip `intent init`, go on from step 5) or start a new spec under another slug.
   - `rounds` above 0 and `ready` true: an idea that is ready. Continue it without a question: keep its `intent.json`, skip `intent init`, go on from step 5.
   - `rounds` above 0 and `ready` false: an idea that is not ready. Show the ids in `assumptions.ids` and `challenges.ids` (the open items) and ask: go back to the idea skill (recommended) or continue. Go back: read `${CLAUDE_PLUGIN_ROOT}/skills/idea/SKILL.md` and follow it with arguments `<slug>`.
   When the first word is not such a slug and `harness/specs/` has dirs with a `spec.json`, ask 1 multiple-choice question before anything else: an amendment of one of those specs (list each slug without a `delivered.json`) or a new spec. For an amendment, the whole rest is the amendment: continue as amend mode above.
   Otherwise pick a short kebab-case slug. The spec dir is `harness/specs/<slug>`. Run `harness intent init <dir> --dictation-file <file>` with the dictation verbatim in that file.
4. Read `${CLAUDE_PLUGIN_ROOT}/baseline/levels.json`: `grilling[<level>].rounds` caps the grilling rounds (null means until the frontier is empty).

## Grill

5. Read the code the dictation touches. Each fact you find gets file, lines and git blob (`git hash-object <file>`).
6. When the facts name files, run `harness memory match <files of the facts>`. Round 1 opens with the open entries, active decisions and fresh facts it returns, except each entry whose id appears in the `q` text of an idea-phase question of `intent.json`: the idea already asked it.
7. Grill the user as [grilling.md](grilling.md) says. Do not ask again what an idea-phase answer settled. Append each user reply verbatim with `harness intent append <dir> --phase spec --q-file <file with the numbered questions it answers> --answer-file <file with the reply>`. The returned id (`R<n>.Q1`) is the `answer` source for what that reply settles.
8. Each term a reply resolves goes to `harness/glossary.json`, an array of `{term, avoid}`: read the file, add or update that term with the words to avoid, write it back.

## Write

9. Write `<dir>/spec.json` to `${CLAUDE_PLUGIN_ROOT}/schemas/spec.schema.json`, with `level` set to this call's level, `constitution_version` from the constitution and `approved: null`.
   - `surfaces`: each thing a user or another program touches, such as a CLI, a module or an endpoint, as `{"id": "U<n>", "name"}`. Each scenario names its `surface`: its acceptance test runs through it.
   - Each decision, requirement and out-of-scope item has exactly 1 source: a verbatim `quote` of the dictation, an `answer` id (an idea-phase answer id counts), a `fact`, an `assumption` or a `decision`. An out-of-scope item that excludes a named point takes a quote or answer source; a fact source stays allowed for code facts.
   - A requirement never narrows, drops or reinterprets a point the user dictated or named on your own: ask it as grilling.md says and cite the answer.
   - `assumptions`: each assumption whose idea round has destination `accept` is a `spec.assumptions` entry `{id, text, risk, signal, source: {"answer": <that round id>}}`, with the risk and signal from that answer. It is never a `must` requirement.
   - A quote- or answer-sourced requirement is `must`. An assumption-sourced one is `later` with `add_when`. Only the user moves a requirement to later: that requirement gets `cut_by` set to the id of the user answer that moved it, never a lint-ignore entry.
   - A requirement that breaks a principle gets an amendment naming that principle.
   - A decision that replaces an active decision lists it in `supersedes` as `<slug>:<Dn>`.

## Check

10. Run `harness lint spec <dir>`. Fix each failure at its pointer and lint again. Count each failed pass.
    - After 3 failed passes, stop fixing: turn each open failure into a numbered grilling question with a recommended answer, ask them as 1 round, then go back to step 9.
    - Failures with message `uncited sentence ...` (rule L12) are handled in step 11, not by edits.
    - For L3, when the user agrees a requirement has no acceptance test, set `no_scenario` on it to the answer id and the reason, not a lint-ignore entry. A failure the user's own words force (a quoted modal, a term the user keeps after a grilling question) is not edited away: append `{"rule", "pointer", "reason"}` to the array in `<dir>/lint-ignore.json`, with the user's answer id in `reason`.
    - For an L15 failure, ask the exclusion as a grilling question and source the item by the answer, or carry the point in a requirement.
11. When the only failures left are uncited sentences, or there are none, run `harness workflow spec-check`, then `harness args spec-check <slug>`. Start the Workflow tool with `scriptPath` = the `path` the first prints and args = the JSON the second prints, verbatim. It holds the paths of the context files, each requirement's key and the uncited sentence numbers. Requirements that passed unchanged are not sent.
12. Act on the result:
    - Append each entry of `refuted` as `{id, refuted: true, why}` and each entry of `passed` unchanged to `.harness/specs/<slug>/fidelity.json` (an array; create it when missing). Rewrite each refuted requirement so its source supports it, or ask it as a grilling question when the source cannot.
    - Each `lost_intent` label becomes a requirement, a later requirement or an out-of-scope item. Set its `ref` to that requirement id or `/out_of_scope/<i>`.
    - Write all labels as `[{from, at, label, ref?}]`, as the workflow returned them plus `ref`, to `.harness/specs/<slug>/coverage.json` and run `harness coverage set <dir> .harness/specs/<slug>/coverage.json`. It reads each sentence from `intent.json` by `from` and `at`: never copy a sentence into a label.
    - `unjudged` requirements and `unlabeled` sentences had no answer: they go to the next pass.
    - Named items: before gate 1, list each table, entity, file, command or feature the user named in the dictation and the answers. Add each one that no requirement, later requirement or out-of-scope item sourced by the user's words carries, or ask it as a grilling question (step 7).
    - Go back to step 10 until lint passes with no refuted requirement and nothing unjudged or unlabeled.

## Gate 1

13. Run `harness render spec <dir>` and give the user the HTML path. In chat list:
    - each lint ignore with its reason,
    - each item the user named that ended out of scope or later, with the answer id that put it there; an item a must requirement carries is not listed,
    - each pending proposal in `harness/proposals.json` (accept with `harness proposal accept <id>` and, when it prints a `dictation` path, tell the user that file is a dictation for `/harness:spec` in the harness repo; reject with `harness proposal reject <id> --reason-file <file with the user's reason>`; each one needs the user's decision),
    - the open backlog counts by kind from `harness memory counts`.
14. Append each user message at the gate verbatim with `harness intent append <dir> --phase spec --q "Gate 1" --answer-file <file with the message>`.
    - A message that asks for any change to the spec is a gate correction: append its text to the array in `.harness/specs/<slug>/corrections.json`, apply the change and go back to step 10.
    - A message that approves: run `harness approve spec <dir> --by <round id of that message>`. Show its result. On exit 1, show the error and data and fix the spec with the user.
15. Hand off to the build. Only an approve in step 14 leads here; a handoff never approves a gate. An interactive spec asks 1 question, direct (recommended) or planned, and appends the reply verbatim as `harness intent append <dir> --phase plan --q "Build mode" --answer-file <file>`; in goal mode it asks nothing and takes the recorded mode. Direct: run `harness plan direct <dir> --by <Build mode id>`, then read `${CLAUDE_PLUGIN_ROOT}/skills/run/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when step 2 found one, and the word direct. Planned: read `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md` and follow it with arguments `<slug>`, plus the level word of this call when step 2 found one (with none, the plan skill takes the constitution level). When the approval message also says to stop there, tell the user the next step is `/harness:run <slug> direct` after a direct reply, else `/harness:plan <slug>` and stop.
