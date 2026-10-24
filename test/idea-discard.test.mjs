import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

test('S5: discard keeps the dir and records the reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idea-discard-'));
  const h = (...a) => spawnSync('node', [bin, 'intent', ...a], { cwd: dir, encoding: 'utf8' });
  assert.equal(h('init', dir, '--dictation', 'an idea').status, 0);
  const before = readFileSync(join(dir, 'intent.json'), 'utf8');
  writeFileSync(join(dir, 'r1.txt'), 'too big');
  writeFileSync(join(dir, 'r2.txt'), 'other reason');
  assert.equal(h('discard', dir, '--reason-file', 'r1.txt').status, 0);
  const marker = JSON.parse(readFileSync(join(dir, 'discarded.json'), 'utf8'));
  assert.equal(marker.reason, 'too big');
  assert.ok(!Number.isNaN(Date.parse(marker.at)));
  assert.equal(readFileSync(join(dir, 'intent.json'), 'utf8'), before);
  assert.equal(h('discard', dir, '--reason-file', 'r2.txt').status, 1);
  assert.equal(JSON.parse(readFileSync(join(dir, 'discarded.json'), 'utf8')).reason, 'too big');
  const empty = mkdtempSync(join(tmpdir(), 'idea-discard-'));
  assert.equal(h('discard', empty, '--reason', 'x').status, 1);
});
