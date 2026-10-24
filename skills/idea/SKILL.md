---
name: idea
description: Discusses an idea before a spec: grills it, challenges its premise and settles its decisions, assumptions and challenges in intent.json. Never implements anything and never writes spec.json.
disable-model-invocation: true
argument-hint: "<idea | memory entry id | .dictation.json path | idea slug>"
---

Discuss one idea until it is ready as the input of `/harness:spec`. Run `harness` below as the bare command `harness` (the plugin's `bin/` is on PATH), from the project root. Each command prints 1 JSON object. Chat with the user in their language; intent questions are in English, answers stay verbatim.

This skill never implements anything: it edits no code, no test and no config, and it never writes `spec.json`. Its only writes are `harness intent init`, `harness intent append` and the files under `.harness/tmp/` they read.

Free text (the idea, a user reply, a question) never goes into a shell command: write it verbatim with the Write tool to a file under `.harness/tmp/` and pass that path with `--dictation-file`, `--q-file` or `--answer-file`.

Read a JSON file with the Read tool and compare its values yourself. A lookup through python, node or jq stops the session for a permission prompt.

## Setup

1. Stop and point the user to `/harness:onboard` when `harness/constitution.json` is missing.
2. Arguments: `$ARGUMENTS`. Idea has no levels: a word `lite`, `full` or `ultra` is part of the idea text, like any other word. Read the arguments as 1 of 4 entry points:
   - Free text: the idea is the text. When it is empty, ask the user for the idea.
   - A memory entry id: run `harness memory show <id>` and use its `dictation` as the idea, its `evidence` as starting facts, and its `files` (when present) as the files to read first.
   - A path to a `.dictation.json` file: read it and use its `dictation` as the idea and its `evidence` as starting facts.
   - The slug of an open idea: the first word is the slug of a dir `harness/specs/<slug>` with an `intent.json` and no `spec.json`. That dir is the idea dir: skip `intent init`.
3. A new idea: pick a short kebab-case slug. The idea dir is `harness/specs/<slug>`. Run `harness intent init harness/specs/<slug> --dictation-file <file>` with the idea verbatim in that file.

## Start

4. Read the files the idea names (and the `files` of a memory entry). Each fact you find gets file, lines and git blob (`git hash-object <file>`).
5. Run `harness memory match <those files>`. It returns `{open, decisions, facts}`. Each active decision the idea clashes with is a decision question (step 7) whose question cites the memory entry id, such as `Clash with <entry id>: ...`. Open entries and fresh facts are context for the questions.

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
8. Append each user reply verbatim, with exactly 1 kind:
   - `decision`: the reply picks a version or settles a choice, a clash included.
   - `assumption`: a load-bearing assumption (step 9).
   - `challenge`: the reply answers a challenge to the premise, a risk or an alternative.

   Run `harness intent append <dir> --phase idea --kind <decision|assumption|challenge> --q-file <file with the question> --answer-file <file with the reply>`. The returned id (`R<n>.Q1`) is the source spec cites for what that reply settles.
9. An assumption is load-bearing when a wrong default costs more than 1 fix round. Each one is a question of kind `assumption` whose destinations are:
   - `investigate` (recommended): research it before the spec relies on it. Nothing is researched without this yes.
   - `accept` the risk: go on as if it holds.
   - `drop` it: the idea no longer relies on it.

   Append the reply with `harness intent append <dir> --phase idea --kind assumption --destination <investigate|accept|drop> --q-file <file> --answer-file <file>`. An `accept` answer states the risk and the retro signal that would prove the assumption wrong, so spec can cite that round. Ask every load-bearing assumption you find: none is left without a destination.
