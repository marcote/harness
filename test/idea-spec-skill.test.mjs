import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

test('S9: the spec skill continues an idea', () => {
  const skill = readFileSync(join(ROOT, 'skills/spec/SKILL.md'), 'utf8');
  // 0: step 3 refuses a discarded dir, continues a ready idea, asks back on a not-ready one.
  assert.match(skill, /`discarded\.json`[^\n]*do not continue it/);
  assert.match(skill, /harness intent card <dir>/);
  assert.match(skill, /`ready` true[^\n]*Continue it without a question/);
  assert.match(skill, /`ready` false[^\n]*go back to the idea skill \(recommended\) or continue/);
  assert.match(skill, /argument-hint: "[^"\n]*idea slug/);
  // 1: step 6 skips the memory entries an idea-phase question names; step 7 does not re-ask.
  assert.match(skill, /except each entry whose id appears in the `q` text of an idea-phase question/);
  assert.match(skill, /Do not ask again what an idea-phase answer settled/);
  // 2: step 9 writes accepted-risk assumptions with risk, signal and answer source.
  assert.match(skill, /destination `accept`[^\n]*`\{id, text, risk, signal, source: \{"answer": <that round id>\}\}`/);
  assert.match(skill, /never a `must` requirement/);
});
