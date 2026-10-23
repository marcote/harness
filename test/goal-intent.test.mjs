import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validate } from '../lib/validate.mjs';
import { autoAnswers } from '../lib/cmd/intent.mjs';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(new URL('../schemas/intent.schema.json', import.meta.url), 'utf8'));

test('S1: intent append --auto marks only the auto question and intent.json passes its schema', () => {
  const dir = mkdtempSync(join(tmpdir(), 'goal-intent-'));
  const h = (...a) => {
    const r = spawnSync('node', [bin, 'intent', ...a], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  h('init', dir, '--dictation', 'build x');
  h('append', dir, '--phase', 'spec', '--q', 'user q', '--answer', 'user a');
  h('append', dir, '--phase', 'spec', '--q', 'auto q', '--answer', 'rec a', '--auto');
  const intent = JSON.parse(readFileSync(join(dir, 'intent.json'), 'utf8'));
  const qs = intent.rounds.flatMap((r) => r.questions);
  assert.equal(qs[0].auto, undefined);
  assert.equal(qs[1].auto, true);
  assert.deepEqual(validate(schema, intent), []);
  assert.deepEqual(autoAnswers(dir).map((q) => q.id), ['R2.Q1']);
  assert.deepEqual(autoAnswers(join(dir, 'none')), []);
});
