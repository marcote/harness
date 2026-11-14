import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

// Found in real use: an intent.json written by the idea plugin (its spin-off) carries at, evidence and state, and
// spec-phase challenges answered in a later round. Gate 2 appends to it, so the append must not refuse it.
test('intent append accepts an intent.json written by the idea plugin', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idea-plugin-intent-'));
  const at = '2026-11-02T14:51:01Z';
  writeFileSync(join(dir, 'intent.json'), JSON.stringify({
    dictation: 'a datalake',
    rounds: [
      { n: 1, questions: [{ id: 'R1.Q1', q: 'key?', recommended: 'a', answer: 'a', phase: 'spec', at, evidence: ['spec.json:1-2'] }] },
      { n: 2, questions: [{ id: 'R2.Q1', q: 'rows lost?', phase: 'spec', kind: 'challenge', at }] },
      { n: 3, questions: [{ id: 'R3.Q1', q: 'answer to R2.Q1', answer: 'keep cursor', phase: 'spec', state: 'review', at }] },
    ],
  }));
  writeFileSync(join(dir, 'a.txt'), 'approve');
  const r = spawnSync('node', [bin, 'intent', 'append', dir, '--phase', 'plan', '--q', 'Gate 2', '--answer-file', join(dir, 'a.txt')], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { id: 'R4.Q1' });
  assert.equal(JSON.parse(readFileSync(join(dir, 'intent.json'), 'utf8')).rounds.length, 4);
});
