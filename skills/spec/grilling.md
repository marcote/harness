# Grilling

Adapted from mattpocock-skills `skills/productivity/grilling/SKILL.md`, Copyright (c) 2026 Matt Pocock, MIT License (see NOTICE).

Interview the user until the spec has no silent guess left. Map the work as a design tree: each decision branches into the decisions that depend on it.

## Rounds

- The frontier is every open decision whose prerequisites are settled. Each round asks the whole frontier in 1 message.
- Number each question Q1, Q2, ... and give your recommended answer under it:

  ```
  **Q1 - <title>**: <question, with the options>

  Recommended: <answer and why>
  ```

- A question that depends on another open question of this round waits for a later round.
- After each reply, recompute the frontier and ask the next round. Stop when the frontier is empty or the level's round cap is reached.

## What to ask

- Except for a point the user dictated or named, ask only when a wrong default costs more than 1 fix round. Each other gap becomes an assumption in the spec that names the retro signal that proves it wrong.
- Never narrow, drop or reinterpret a point the user dictated or named, and never put it out of scope, on your own: ask it as a question and cite the user's answer, whatever a wrong default costs; it is never an assumption.
- Facts are your job: read the code, the constitution and memory before you ask. Decisions are the user's.
- Ask for each term the user uses in 2 ways which name wins and which words to avoid. The answer goes to the glossary.
- A requirement the user wants deferred becomes `later` with `add_when` and `cut_by` set to the id of that answer.

## Done

The frontier is empty, or the round cap is reached and each open gap is an assumption. Tell the user which assumptions you made before you write the spec.
