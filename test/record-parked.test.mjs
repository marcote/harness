import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

const record = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'harness parked '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  const outcome = {
    level: 'full', status: 'DONE',
    findings: [{ id: 'W5-F1', severity: 'Important', text: 't', ...(files && { files }) }],
    rulings: [{ id: 'W5-F1', ruling: 'r', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'defer' }],
  };
  const r = spawnSync(process.execPath, [BIN, 'record', 'r1', 'W5', '--outcome', JSON.stringify(outcome)], { cwd: dir, encoding: 'utf8' });
  const memDir = join(dir, 'harness/memory');
  const parked = readdirSync(memDir).map((f) => JSON.parse(readFileSync(join(memDir, f), 'utf8'))).filter((e) => e.kind === 'parked');
  return { r, parked };
};

test('a deferred finding becomes a parked entry with the default add_when', () => {
  const a = record();
  assert.equal(a.r.status, 0, a.r.stdout + a.r.stderr);
  assert.deepEqual(a.parked.map((e) => [e.text, e.add_when]), [['t (r)', 'A spec changes work item W5.']]);
  const b = record(['a.mjs', 'b.mjs']);
  assert.equal(b.r.status, 0, b.r.stdout + b.r.stderr);
  assert.deepEqual(b.parked.map((e) => e.add_when), ['A spec changes a.mjs, b.mjs.']);
});

test('a defer ruling whose id matches no finding exits 2 before any write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness parked '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  const outcome = { level: 'full', status: 'DONE', rulings: [{ id: 'W5-F9', ruling: 'r', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'defer' }] };
  const r = spawnSync(process.execPath, [BIN, 'record', 'r1', 'W5', '--outcome', JSON.stringify(outcome)], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr + r.stdout, /matches no finding id/);
  assert.equal(existsSync(join(dir, 'harness/memory')), false);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/ledger.jsonl')), false);
});

test('an outcome with a parked key exits 2 as an unknown key', () => {
  const r = spawnSync(process.execPath, [BIN, 'record', 'r1', 'W5', '--outcome', JSON.stringify({ level: 'full', status: 'DONE', parked: [] })], { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr + r.stdout, /unknown outcome keys: parked/);
});
