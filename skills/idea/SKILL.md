---
name: idea
description: Discusses an idea before a spec: grills it, challenges its premise and settles its decisions, assumptions and challenges in intent.json. Never implements anything and never writes spec.json.
disable-model-invocation: true
argument-hint: "<idea | memory entry id | .dictation.json path | idea slug>"
---

Discuss one idea until it is ready as the input of `/harness:spec`. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language; intent questions are in English, answers stay verbatim.

This skill never implements anything: it edits no code, no test and no config, and it never writes `spec.json`. Its only writes are `harness intent init`, `harness intent append`, `harness intent discard`, the files under `.harness/tmp/` they read, and the researcher and challenger output files under `.harness/specs/<slug>/idea/`.

Free text (the idea, a user reply, a question) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file` or `--answer-file`.

Read a JSON file with the Read tool and compare its values yourself. A lookup through python, node or jq stops the session for a permission prompt.

## Setup

1. When `harness/constitution.json` is missing, read `${CLAUDE_PLUGIN_ROOT}/skills/onboard/SKILL.md` and follow it.
2. Arguments: `$ARGUMENTS`. Idea has no levels: a word `lite`, `full` or `ultra` is part of the idea text, like any other word. Read the arguments as 1 of 4 entry points:
   - Free text: the idea is the text. When it is empty, ask the user for the idea.
   - A memory entry id: run `harness memory show <id>` and use its `dictation` as the idea, its `evidence` as starting facts, and its `files` (when present) as the files to read first.
   - A path to a `.dictation.json` file: read it and use its `dictation` as the idea and its `evidence` as starting facts.
   - The slug of an open idea: the first word is the slug of a dir `harness/specs/<slug>` with an `intent.json`, no `spec.json` and no `discarded.json`. That dir is the idea dir: skip `intent init`. Read its `intent.json` with the Read tool and branch on its `rounds` list yourself, not on the rounds count of `harness intent card`:
     - `rounds` is empty: the idea is new. Use the `dictation` of `intent.json` as the idea and run steps 4 to 9 on it.
     - Some question has `phase` idea: Resume it: run `harness intent card <dir>` and go on from its open items (`assumptions.ids`, `challenges.ids`, `ready`) by steps 12 to 15, with no new dictation.
     - Rounds hold only spec-phase questions: the dir is an interrupted spec. Tell the user, append nothing, then read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug>`.
   - A discarded slug: the dir has a `discarded.json`. Refuse it: read the file, tell the user the idea was discarded with its `reason` and `at`, and stop. Do not continue it and do not run `harness intent init` over it.
3. A new idea: pick a short kebab-case slug. The idea dir is `harness/specs/<slug>`. Run `harness intent init harness/specs/<slug> --dictation-file <file>` with the idea verbatim in that file.

## Start

4. Read the files the idea names (and the `files` of a memory entry). Each fact you find gets file, lines and git blob (`git hash-object <file>`).
5. When the idea names files, run `harness memory match <those files>`; with no files, skip this step. It returns `{open, decisions, facts}`. Each active decision the idea clashes with is a decision question (step 7) whose question cites the memory entry id, such as `Clash with <entry id>: ...`. Open entries and fresh facts are context for the questions.

## Grill

6. Ask whether to do it and which version. Over the rounds:
   - challenge the premise: is the problem real, is this the right fix for it;
   - offer alternatives, always including not doing it and the smallest version worth doing;
   - name the risks and each clash with the code, the constitution or memory.
7. Ask 1 decision at a time. Each question has real alternatives (each one a choice a sensible user could make) and your recommendation with why:

   ```
   **<title>**: <question, with the options>

   Recommended: <answer and why>
   ```

   Facts are your job: read the code before you ask. Decisions are the user's.
8. Append each user reply verbatim, with exactly 1 kind (an `assumption` goes through step 9 instead, which adds its destination):
   - `decision`: the reply picks a version or settles a choice, a clash included.
   - `assumption`: a load-bearing assumption (step 9).
   - `challenge`: the reply answers a challenge to the premise, a risk or an alternative.

   For `decision` and `challenge`, run `harness intent append <dir> --phase idea --kind <decision|challenge> --q-file <file with the question> --answer-file <file with the reply>`. The returned id (`R<n>.Q1`) is the source spec cites for what that reply settles.
9. An assumption is load-bearing when a wrong default costs more than 1 fix round. Each one is a question of kind `assumption` whose destinations are:
   - `investigate` (recommended): research it before the spec relies on it. Nothing is researched without this yes.
   - `accept` the risk: go on as if it holds.
   - `drop` it: the idea no longer relies on it.

   Append the reply with `harness intent append <dir> --phase idea --kind assumption --destination <investigate|accept|drop> --q-file <file> --answer-file <file>`. An `accept` answer states the risk and the retro signal that would prove the assumption wrong, so spec can cite that round. Ask every load-bearing assumption you find: none is left without a destination.

## Research

10. Research starts only on the user's yes: an assumption whose destination round says `investigate`. For each one, start the Agent tool with subagent_type `harness:researcher` and a prompt that names only these values:
    - `intent` = `harness/specs/<slug>/intent.json`,
    - `assumption` = the id of the assumption question (`R<n>.Q1`),
    - `out` = `.harness/specs/<slug>/idea/research-<id>.json`.
    The researcher reads nothing else from this conversation.
11. Read `out`. Ask its result back as 1 confirmation question of kind `assumption`: its facts with file and lines (the assumption holds), or its `refuted.why` with its evidence (it is refuted). Recommend `holds` when it has facts and no refutation, else `refuted`. Append the user's reply with `harness intent append <dir> --phase idea --kind assumption --of <id> --outcome <holds|refuted> --research <out> --q-file <file> --answer-file <file>`. A refuted assumption is a new decision for the user (step 7): go on without it, or change the idea.

## Card

12. After each round run `harness intent card <dir>`. Name in chat each id in its `assumptions.ids` (open assumptions: ask its destination, or research the `investigate` ones by step 10) and in its `challenges.ids` (open challenges: step 14). No investigate assumption is left without its research round.

## Challenge

13. When the card says `ready: true`, and whenever the user asks, start the Agent tool with subagent_type `harness:challenger` and a prompt that names only these values:
    - `intent` = `harness/specs/<slug>/intent.json`, constitution `harness/constitution.json`,
    - `out` = `.harness/specs/<slug>/idea/challenge-<n>.json`, `n` being the number of `challenge-*.json` files already in that dir plus 1 (not the card's `passes`: a pass with 0 challenges appends no round, so `passes` does not count it).
    The challenger reads nothing else from this conversation. Run `harness intent append <dir> --phase idea --kind challenge --pass-file <out>`. It prints `{ids}`, 1 id per challenge; an empty list means the pass found nothing.
14. Ask each challenge 1 at a time, with its question, its evidence and its recommended answer, in the step 7 format. Append each reply verbatim with `harness intent append <dir> --phase idea --kind challenge --of <id> --q-file <file with the question> --answer-file <file with the reply>`. A reply that settles a choice or names a new assumption also leads to its step 8 or step 9 question.

## Finish

15. When the card says `ready: true` after a challenger pass (its challenges all answered, or a pass with no challenge), ask the user: another pass (step 13) or finish (recommended when the pass found nothing new). On finish, tell the user the idea is ready, then read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug>`.

## Discard

16. When the user drops the idea, at any step, ask for the reason if they gave none. Write the reason verbatim with the Write tool to a file under `.harness/tmp/` and run `harness intent discard <dir> --reason-file <file>`. It writes `<dir>/discarded.json` `{reason, at}` and keeps the dir and `intent.json`. It exits 1 when the idea is already discarded: the first reason stays. Then stop: `/harness:spec` does not continue a discarded idea.
