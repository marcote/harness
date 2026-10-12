import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const review = (issues, missing = []) => ({ concern_verdicts: [], spec: { missing, extra: [], misunderstood: [] }, issues, cannot_verify: [], outside_fence: [] });
const ruling = (id) => ({ rulings: [{ id, ruling: 'r', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'defer' }] });

const record = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'harness parked '));
  mkdirSync(join(dir, '.harness/runs/r1/W5'), { recursive: true });
  for (const [name, v] of Object.entries(files)) writeFileSync(join(dir, '.harness/runs/r1/W5', name), JSON.stringify(v));
  const r = spawnSync(process.execPath, [BIN, 'record', 'r1', 'W5', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json', '--rulings', 'rulings-0.json'], { cwd: dir, encoding: 'utf8' });
  const memDir = join(dir, 'harness/memory');
  const parked = existsSync(memDir) ? readdirSync(memDir).map((f) => JSON.parse(readFileSync(join(memDir, f), 'utf8'))).filter((e) => e.kind === 'parked') : [];
  return { r, dir, parked };
};

test('a deferred finding becomes a parked entry with the default add_when', () => {
  const a = record({ 'review-0.json': review([], [{ id: 'W5-F1', what: 't' }]), 'rulings-0.json': ruling('W5-F1') });
  assert.equal(a.r.status, 0, a.r.stdout + a.r.stderr);
  assert.deepEqual(a.parked.map((e) => [e.text, e.add_when]), [['missing: t (r)', 'A spec changes work item W5.']]);
  const b = record({ 'review-0.json': review([{ id: 'W5-F1', severity: 'Important', file: 'a.mjs', line: 1, what: 't' }]), 'rulings-0.json': ruling('W5-F1') });
  assert.equal(b.r.status, 0, b.r.stdout + b.r.stderr);
  assert.deepEqual(b.parked.map((e) => e.add_when), ['A spec changes a.mjs.']);
});

test('a defer ruling that matches no finding exits 2 and writes nothing', () => {
  const { r, dir } = record({ 'review-0.json': review([], [{ id: 'W5-F1', what: 't' }]), 'rulings-0.json': ruling('W5-F2') });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/ledger.jsonl')), false);
  assert.equal(existsSync(join(dir, 'harness/memory')), false);
});
