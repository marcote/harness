---
name: direct
description: Direct mode. Takes a dictation to a delivered spec in 1 session like goal mode, but one implementer builds the whole approved spec with no planner and no per-item review.
disable-model-invocation: true
argument-hint: "<dictation or ready idea slug> [lite|full|ultra]"
---

Direct mode is goal mode with the mode fixed to direct.

1. Arguments: `$ARGUMENTS`. A last word `lite`, `full` or `ultra` is the level of this call.
2. Read `${CLAUDE_PLUGIN_ROOT}/skills/goal/SKILL.md` and follow it with arguments `<dictation> direct`, plus the level word of this call when it had one. Ask no mode question: the word direct is the mode.
