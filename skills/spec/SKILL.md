---
name: spec
description: Turns a dictation or a backlog id into an approved spec.json through grilling, lint, fidelity and coverage checks and gate 1.
disable-model-invocation: true
argument-hint: "<dictation | backlog id> [lite|full|ultra]"
---

Write and approve one spec. `harness` below means `node ${CLAUDE_PLUGIN_ROOT}/bin/harness.mjs`, run from the project root. Each command prints 1 JSON object. Chat with the user in their language; spec.json, glossary.json and intent questions are in English, answers stay verbatim.

## Setup

1. Stop and point the user to `/harness:onboard` when `harness/constitution.json` is missing.
2. Arguments: `$ARGUMENTS`. A last word `lite`, `full` or `ultra` is the level of this call; else the level is the constitution `level`. The rest is the dictation. When the rest is only a memory entry id, run `harness memory show <id>` and use its `dictation` as the dictation and its `evidence` as starting facts.
3. Pick a short kebab-case slug. The spec dir is `harness/specs/<slug>`. Run `harness intent init <dir> --dictation <dictation>` with the dictation verbatim.
4. Read `${CLAUDE_PLUGIN_ROOT}/baseline/levels.json`: `grilling[<level>].rounds` caps the grilling rounds (null means until the frontier is empty).

## Grill

5. Read the code the dictation touches. Each fact you find gets file, lines and git blob (`git hash-object <file>`).
6. Run `harness memory match <files of the facts>`. Round 1 opens with the open entries, active decisions and fresh facts it returns.
7. Grill the user as [grilling.md](grilling.md) says. Append each user reply verbatim with `harness intent append <dir> --phase spec --q <the numbered questions it answers> --answer <the reply>`. The returned id (`R<n>.Q1`) is the `answer` source for what that reply settles.
8. Each term a reply resolves goes to `harness/glossary.json`, an array of `{term, avoid}`: read the file, add or update that term with the words to avoid, write it back.

## Write

9. Write `<dir>/spec.json` to `${CLAUDE_PLUGIN_ROOT}/schemas/spec.schema.json`, with `level` set to this call's level, `constitution_version` from the constitution and `approved: null`.
   - Each decision, requirement and out-of-scope item has exactly 1 source: a verbatim `quote` of the dictation, an `answer` id, a `fact`, an `assumption` or a `decision`.
   - A quote- or answer-sourced requirement is `must`. An assumption-sourced one is `later` with `add_when`. Only the user moves a requirement to later.
   - A requirement that breaks a principle gets an amendment naming that principle.
   - A decision that replaces an active decision lists it in `supersedes` as `<slug>:<Dn>`.

## Check

10. Run `harness lint spec <dir>`. Fix each failure at its pointer and lint again. Count each failed pass.
    - After 3 failed passes, stop fixing: turn each open failure into a numbered grilling question with a recommended answer, ask them as 1 round, then go back to step 9.
    - Failures with message `uncited sentence ...` (rule L12) are handled in step 11, not by edits.
11. When the only failures left are uncited sentences, or there are none, start the Workflow tool with script `${CLAUDE_PLUGIN_ROOT}/workflows/spec-check.mjs` and args:
    - `requirements`: the spec requirements.
    - `sources`: for each requirement id, the text its source names (the dictation, the answer, the fact claim, the assumption or the decision text).
    - `uncited`: the output of `node --input-type=module -e "import {uncited} from '${CLAUDE_PLUGIN_ROOT}/lib/coverage.mjs'; import {readFileSync as r} from 'node:fs'; const j=(f)=>JSON.parse(r('<dir>/'+f)); const i=j('intent.json'); i.rounds=i.rounds.map((x)=>({...x,questions:x.questions.filter((q)=>q.phase!=='plan')})); console.log(JSON.stringify(uncited(i,j('spec.json'))))"`.
    - `level`, and `levels` = the parsed levels.json.
12. Act on the result:
    - Append each entry of `refuted` as `{id, refuted: true, why}` to `.harness/specs/<slug>/fidelity.json` (an array; create it when missing). Rewrite each refuted requirement so its source supports it, or ask it as a grilling question when the source cannot.
    - Each `lost_intent` label becomes a requirement, a later requirement or an out-of-scope item. Set its `ref` to that requirement id or `/out_of_scope/<i>`.
    - Write all labels as `[{from, sentence, label, ref?}]` to `.harness/specs/<slug>/coverage.json` and run `harness coverage set <dir> .harness/specs/<slug>/coverage.json`.
    - Go back to step 10 until lint passes with no refuted requirement.

## Gate 1

13. Run `harness render spec <dir>` and give the user the HTML path. In chat list:
    - each lint ignore with its reason,
    - each pending proposal in `harness/proposals.json` (accept with `harness proposal accept <id>`, reject with `harness proposal reject <id> --reason <user's reason>`; each one needs the user's decision),
    - the open backlog counts by kind from `harness memory counts`.
14. Append each user message at the gate verbatim with `harness intent append <dir> --phase spec --q "Gate 1" --answer <message>`.
    - A message that asks for any change to the spec is a gate correction: append its text to the array in `.harness/specs/<slug>/corrections.json`, apply the change and go back to step 10.
    - A message that approves: run `harness approve spec <dir> --by <round id of that message>`. Show its result. On exit 1, show the error and data and fix the spec with the user.
15. Tell the user the next step is `/harness:plan <slug>`.
