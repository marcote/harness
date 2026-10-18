import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

// A repo with W1 and W2 begun from harness/s and committed; merge(id) runs `harness merge r1 <id>`; seed(line) appends to lessons.jsonl.
function fixture(verify, max) {
  const dir = mkdtempSync(join(tmpdir(), 'harness mv '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return JSON.parse(r.stdout); };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify }, merge: { verify_max_seconds: max }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [] }, { id: 'W2', checks: [] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');
  for (const item of ['W1', 'W2']) {
    const { worktree } = cli('begin', 'r1', item, '--from', 'harness/s');
    writeFileSync(join(worktree, `${item}.txt`), item);
    g(worktree, 'add', '-A');
    g(worktree, 'commit', '-qm', item);
  }
  const file = join(dir, 'harness/lessons.jsonl');
  return {
    merge: (id) => cli('merge', 'r1', id),
    seed: (run, value) => appendFileSync(file, JSON.stringify({ run, at: 'x', signals: [{ signal: 'verify-seconds', value }] }) + '\n'),
    lines: () => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
  };
}

test('S1: after a W1 merge measure and a retro verify-seconds 95 lesson, the W2 merge runs the full verify', () => {
  const fx = fixture('true', 90);
  fx.merge('W1');
  fx.seed('r1', 95);
  const v = fx.merge('W2').verify;
  assert.equal(typeof v.seconds, 'number');
  assert.equal(v.skipped, undefined);
});

test('S2: with an earlier run measure over the maximum, the first merge of r1 runs verify and records a measure, and the second merge skips', () => {
  const fx = fixture('sleep 0.3', 0.2);
  fx.seed('merge-r0-W1', 120);
  assert.equal(typeof fx.merge('W1').verify.seconds, 'number');
  const mine = fx.lines().filter((l) => l.run === 'merge-r1-W1' && l.signals[0].signal === 'verify-seconds');
  assert.equal(mine.length, 1);
  assert.deepEqual(fx.merge('W2').verify, { skipped: true, measured: mine[0].signals[0].value, max: 0.2 });
});
