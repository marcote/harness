import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

test('S8: the idea skill text', () => {
  const skill = readFileSync(join(ROOT, 'skills/idea/SKILL.md'), 'utf8');
  // 0: 4 entry points, 3 kinds, 3 destinations with investigate recommended.
  for (const re of [/Free text/, /A memory entry id/, /\.dictation\.json/, /The slug of an open idea/]) assert.match(skill, re);
  for (const kind of ['decision', 'assumption', 'challenge']) assert.match(skill, new RegExp(`- \`${kind}\``));
  assert.match(skill, /`investigate` \(recommended\)/);
  assert.match(skill, /`accept` the risk/);
  assert.match(skill, /`drop` it/);
  // 1: memory match at the start, the entry id of each clash cited.
  assert.match(skill, /harness memory match/);
  assert.match(skill, /cites the memory entry id/);
  // 2: researcher only on the yes, challenger when ready or asked.
  assert.match(skill, /Research starts only on the user's yes/);
  assert.match(skill, /subagent_type `harness:researcher`/);
  assert.match(skill, /When the card says `ready: true`, and whenever the user asks, start the Agent tool with subagent_type `harness:challenger`/);
  // minor-cc0378eb: an empty pass appends no round, so the file number counts files, not passes.
  assert.match(skill, /challenge-<n>\.json`, `n` being the number of `challenge-\*\.json` files already in that dir plus 1/);
  // 3: rounds only through intent append --phase idea --kind; no spec.json write.
  assert.match(skill, /harness intent append <dir> --phase idea --kind/);
  assert.match(skill, /never writes `spec\.json`/);
  assert.doesNotMatch(skill, /intent append[^\n]*--phase (spec|plan)/);
  // 4: no level word; resume by slug; discard refuses and records the reason.
  assert.match(skill, /Idea has no levels: a word `lite`, `full` or `ultra` is part of the idea text/);
  assert.match(skill, /Resume it: run `harness intent card <dir>`/);
  assert.match(skill, /no `discarded\.json`/);
  assert.match(skill, /Refuse it[^\n]*`reason`/);
  assert.match(skill, /harness intent discard <dir> --reason-file <file>/);
});
