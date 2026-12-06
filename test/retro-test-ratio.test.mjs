import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S2: the retro counts the items over the ratio: test-ratio value 2, threshold 2, crossed, evidence [W1, W2]', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retro-ratio-'));
  const runDir = join(dir, '.harness/runs/r1');
  mkdirSync(runDir, { recursive: true });
  for (const [id, over] of [['W1', true], ['W2', true], ['W3', false]]) {
    writeFileSync(join(runDir, `${id}.check.json`), JSON.stringify({ ratio: { allowed: 10, max: 1, over } }));
  }
  const r = spawnSync('node', [BIN, 'retro', 'r1', '--tokens', ''], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const sig = JSON.parse(readFileSync(join(runDir, 'retro.json'), 'utf8')).signals.find((s) => s.signal === 'test-ratio');
  assert.deepEqual(sig, { signal: 'test-ratio', value: 2, threshold: 2, crossed: true, evidence: ['W1', 'W2'] });
});
