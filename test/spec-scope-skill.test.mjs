import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../skills/spec/${f}`, import.meta.url), 'utf8');

test('S2: the spec skill asks before dropping a named point, checks named items before gate 1 and lists excluded ones at gate 1', () => {
  const grilling = read('grilling.md');
  assert.match(grilling, /Never narrow, drop or reinterpret a point the user dictated or named, and never put it out of scope, on your own: ask it as a question and cite the user's answer.*it is never an assumption/);
  const skill = read('SKILL.md');
  const step = (n) => skill.split(/^(?=\d+\. )/m).find((s) => s.startsWith(`${n}. `));
  assert.match(step(12), /Named items: before gate 1, list each table, entity, file, command or feature the user named[^]*no requirement, later requirement or out-of-scope item sourced by the user's words carries, or ask it as a grilling question/);
  assert.match(step(13), /each item the user named that ended out of scope or later, with the answer id that put it there/);
});

test('L11: a requirement the user moved to later carries cut_by, not a lint-ignore entry', () => {
  assert.match(read('SKILL.md'), /Only the user moves a requirement to later: that requirement gets `cut_by` set to the id of the user answer that moved it, never a lint-ignore entry/);
  assert.match(read('grilling.md'), /deferred becomes `later` with `add_when` and `cut_by`/);
});
