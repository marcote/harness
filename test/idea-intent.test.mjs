import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validate } from '../lib/validate.mjs';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(new URL('../schemas/intent.schema.json', import.meta.url), 'utf8'));

test('S1: an idea question carries phase idea and a kind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idea-intent-'));
  const h = (...a) => spawnSync('node', [bin, 'intent', ...a], { cwd: dir, encoding: 'utf8' });
  const read = () => readFileSync(join(dir, 'intent.json'), 'utf8');
  writeFileSync(join(dir, 'q.txt'), 'which db?');
  writeFileSync(join(dir, 'a.txt'), 'sqlite');
  assert.equal(h('init', dir, '--dictation', 'idea x').status, 0);

  const ok = h('append', dir, '--phase', 'idea', '--kind', 'decision', '--q-file', 'q.txt', '--answer-file', 'a.txt');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { id: 'R1.Q1' });
  const intent = JSON.parse(read());
  assert.equal(intent.rounds[0].questions[0].phase, 'idea');
  assert.equal(intent.rounds[0].questions[0].kind, 'decision');
  assert.deepEqual(validate(schema, intent), []);

  const before = read();
  assert.equal(h('append', dir, '--phase', 'idea', '--q', 'q', '--answer', 'a').status, 2);
  assert.equal(read(), before);
  assert.equal(h('append', dir, '--phase', 'idea', '--kind', 'other', '--q', 'q', '--answer', 'a').status, 2);
  assert.equal(h('append', dir, '--phase', 'spec', '--kind', 'decision', '--q', 'q', '--answer', 'a').status, 2);
  assert.equal(read(), before);

  // the schema alone refuses an idea question without kind
  const bad = structuredClone(intent);
  delete bad.rounds[0].questions[0].kind;
  assert.notDeepEqual(validate(schema, bad), []);
});
