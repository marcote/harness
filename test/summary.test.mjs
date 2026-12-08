import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('harness summary r1 over a ledger where W1 stops with class broken_plan and W2 skips 4 things prints the stop and the first 3 skipped lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  const rec = (item, extra) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-01T00:00:00Z', run: 'r1', item, level: 'full', status: 'BLOCKED', ...extra });
  const skipped = [1, 2, 3, 4].map((n) => ({ what: `thing ${n}`, add_when: `when ${n}` }));
  writeFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), [
    rec('W1', { stop: { class: 'broken_plan', why: 'the plan names a missing file' } }),
    rec('W2', { status: 'DONE', commit: 'abc1234', skipped }),
  ].join('\n') + '\n');
  const r = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  const out = JSON.parse(r.stdout).summary.split('\n');
  assert.equal(out[0], 'run r1 (full): stop, stop class broken_plan at W1: the plan names a missing file');
  assert.deepEqual(out.filter((l) => l.startsWith('skipped:')), [1, 2, 3].map((n) => `skipped: thing ${n} (add when when ${n})`));
});

test('harness summary reads the items from the plan of git.json, so final is no failed item and an item without a record is not run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/git.json'), JSON.stringify({ spec: 'harness/s', slug: 's', base: 'a'.repeat(40), plan: 'b'.repeat(64) }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1' }, { id: 'W2' }, { id: 'W3' }] }));
  const rec = (item, extra) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-01T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', ...extra });
  writeFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), [rec('W1', { commit: 'abc1234' }), rec('W2', { commit: 'def5678' }), rec('final')].join('\n') + '\n');
  const r = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.equal(JSON.parse(r.stdout).summary.split('\n')[1], 'merged: W1, W2; not run: W3');
});

test('harness summary without the plan in the checkout falls back to the ledger items, not the record ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/git.json'), JSON.stringify({ spec: 'harness/s', slug: 's', base: 'a'.repeat(40), plan: 'b'.repeat(64) }));
  const rec = (item, extra) => JSON.stringify({ id: `r1-${item}-0f0f0f0f`, at: '2026-01-01T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', ...extra });
  writeFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), [rec('W1', { commit: 'abc1234' }), rec('W2', { commit: 'def5678' }), rec('final')].join('\n') + '\n');
  const r = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.equal(JSON.parse(r.stdout).summary.split('\n')[1], 'merged: W1, W2');
});

test('harness summary after a run that failed at begin reads failed: begin ERROR: <error> on line 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary ')), r = join(dir, '.harness/runs/r1');
  mkdirSync(r, { recursive: true });
  for (const [f, o] of [['ledger.jsonl', { run: 'r1', item: 'W1', level: 'full', status: 'BLOCKED', at: '2026-01-01T00:00:00Z' }], ['errors.jsonl', { id: 'E-0a1b2c3d', command: 'begin', code: 'ERROR', error: 'untracked file' }]]) writeFileSync(join(r, f), JSON.stringify(o) + '\n');
  const retro = spawnSync(process.execPath, [BIN, 'retro', 'r1', '--tokens', '', '--status', 'failed', '--error', 'E-0a1b2c3d'], { cwd: dir, encoding: 'utf8' });
  assert.equal(retro.status, 0, retro.stdout);
  assert.equal(JSON.parse(spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' }).stdout).summary.split('\n')[0], 'run r1 (full): failed: begin ERROR: untracked file');
});

test('S4: a ledger.jsonl with 1 line that is not JSON gives the summary line \'1 unreadable lines in ledger.jsonl\'', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary ')), r = join(dir, '.harness/runs/r1');
  mkdirSync(r, { recursive: true });
  writeFileSync(join(r, 'ledger.jsonl'), JSON.stringify({ run: 'r1', item: 'W1', level: 'full', status: 'DONE', commit: 'abc1234' }) + '\nnot json\n');
  const out = JSON.parse(spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' }).stdout).summary.split('\n');
  assert.ok(out.includes('1 unreadable lines in ledger.jsonl'), out.join('\n'));
});

test('S3: summary run for r1 then r2 in one process counts unreadable lines per call', async () => {
  const { run } = await import('../lib/cmd/summary.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'harness summary '));
  const rec = (r) => JSON.stringify({ run: r, item: 'W1', level: 'full', status: 'DONE', commit: 'abc1234' }) + '\n';
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  mkdirSync(join(dir, '.harness/runs/r2'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), rec('r1') + 'not json\n');
  writeFileSync(join(dir, '.harness/runs/r2/ledger.jsonl'), rec('r2'));
  const r1 = run(['r1'], { root: dir }).summary.split('\n');
  const r2 = run(['r2'], { root: dir }).summary.split('\n');
  assert.ok(r1.includes('1 unreadable lines in ledger.jsonl'), r1.join('\n'));
  assert.ok(!r2.some((l) => l.includes('unreadable')), r2.join('\n'));
});

test('S5: a finished run with 1 ruling, retro signals and report.html prints the trunk, rulings, signals and report lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness summary ')), r = join(dir, '.harness/runs/r1');
  mkdirSync(r, { recursive: true });
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ branching: { trunk: 'main' } }));
  writeFileSync(join(r, 'git.json'), JSON.stringify({ spec: 'harness/s', slug: 's', base: 'a'.repeat(40), plan: 'b'.repeat(64) }));
  writeFileSync(join(dir, 'harness/specs/s/delivered.json'), JSON.stringify({ run: 'r1', head: 'cafe123' }));
  writeFileSync(join(r, 'ledger.jsonl'), JSON.stringify({ run: 'r1', item: 'W1', level: 'full', status: 'DONE', commit: 'abc1234', rulings: [{ deviation: true }] }) + '\n');
  writeFileSync(join(r, 'retro.json'), JSON.stringify({ status: 'done', signals: [{ signal: 'rework', value: 3, threshold: 2, crossed: true }] }));
  writeFileSync(join(r, 'report.html'), '<html></html>');
  const out = JSON.parse(spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' }).stdout).summary.split('\n');
  assert.equal(out[2], 'mode: planned');
  assert.equal(out[3], 'trunk main at cafe123');
  assert.deepEqual(out.slice(4), ['rulings: 1 (1 deviation)', 'signals: rework 3/2 crossed', 'report: .harness/runs/r1/report.html']);
});
