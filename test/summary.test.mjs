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
