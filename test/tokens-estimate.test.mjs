import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

// A project with 2 earlier runs at 1000 tokens per measure unit and a tokens-per-item mean of 10000, and a plan of W1 (8) and W2 (25).
function project({ history = true, slice } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harness estimate '));
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const list = (n, p) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  put('harness/specs/s/plan.json', { items: [
    { id: 'W1', deliverable: 'One. Two. Three.', covers: list(2, 'R'), depends_on: ['X'], files: { create: list(2, 'a') } },
    { id: 'W2', deliverable: 'One. Two. Three. Four. Five. Six.', covers: list(5, 'R'), depends_on: list(4, 'X'), files: { create: list(10, 'a') } },
  ] });
  if (history) {
    const sig = { signal: 'tokens-per-item', value: 10000, threshold: 0, crossed: false };
    put('harness/lessons.jsonl', ['r1', 'r2'].map((run) => JSON.stringify({ run, at: 'x', signals: [sig] })).join('\n') + '\n');
    put('.harness/runs/r1/tokens.json', { by_item: { A: { tokens: 8000, measure: 8 } } });
    put('.harness/runs/r2/tokens.json', { by_item: { B: { tokens: 25000, measure: 25 } } });
  }
  if (slice) put('harness/constitution.json', { plan: { slice } });
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  return { dir, cli };
}

test('S4: 2 earlier runs at 1000 tokens per measure unit and a tokens-per-item mean of 10000; estimate prints W1 8000 and W2 25000, mean 10000, threshold 100, flags only W2 and exits 0', () => {
  const { cli } = project();
  const { code, out } = cli('tokens', 'estimate', 'harness/specs/s');
  assert.equal(code, 0);
  assert.deepEqual(out.items, [{ id: 'W1', measure: 8, estimate: 8000 }, { id: 'W2', measure: 25, estimate: 25000 }]);
  assert.equal(out.mean, 10000);
  assert.equal(out.threshold, 100);
  assert.deepEqual(out.flagged, ['W2']);
});

test('S5: with no earlier tokens.json that has by_item, estimate prints no estimate, flags no item and exits 0', () => {
  const { cli } = project({ history: false });
  const { code, out } = cli('tokens', 'estimate', 'harness/specs/s');
  assert.equal(code, 0);
  assert.deepEqual(out.items, []);
  assert.deepEqual(out.flagged, []);
  assert.ok(out.reason);
});

test('S6: the S4 history with project plan.slice.tokens 200 flags no item for W2 at 25000 and prints threshold 200', () => {
  const { cli } = project({ slice: { tokens: 200 } });
  const { code, out } = cli('tokens', 'estimate', 'harness/specs/s');
  assert.equal(code, 0);
  assert.deepEqual(out.flagged, []);
  assert.equal(out.threshold, 200);
});

test('an estimate exactly at the mean x (1 + threshold / 100) is not flagged, and one over it is', () => {
  // W2 at 25000 against mean 10000: threshold 150 gives exactly 25000, threshold 149 gives 24900.
  assert.deepEqual(project({ slice: { tokens: 150 } }).cli('tokens', 'estimate', 'harness/specs/s').out.flagged, []);
  assert.deepEqual(project({ slice: { tokens: 149 } }).cli('tokens', 'estimate', 'harness/specs/s').out.flagged, ['W2']);
});

test('harness tokens estimate on a dir without plan.json exits 2 with an error in its output and writes no .harness/runs/estimate', () => {
  const { dir, cli } = project();
  const { code, out } = cli('tokens', 'estimate', 'harness/specs/none');
  assert.equal(code, 2);
  assert.ok(out.error);
  assert.equal(existsSync(join(dir, '.harness/runs/estimate')), false);
});
