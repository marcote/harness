// Regression: `harness proposal add --file <path>` read `rest` before its block-scoped redeclaration (TDZ).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'harness.mjs');

test('proposal add --file reads the proposal JSON from a file', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness-prop-'));
  mkdirSync(join(root, 'harness'), { recursive: true });
  const file = join(root, 'p.json');
  writeFileSync(file, JSON.stringify({ pattern: 'demo', target: 'harness', change: 'Text with $(rm -rf x) and `ticks`.', evidence: ['e1'], expected_effect: 'None.' }));
  const r = spawnSync('node', [BIN, 'proposal', 'add', '--file', file], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.id, 'demo.1');
  assert.equal(out.change, 'Text with $(rm -rf x) and `ticks`.');
});
