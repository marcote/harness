import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const BIN = new URL('../bin/harness.mjs', import.meta.url).pathname;
function fixture(verify, max) {
  const dir = mkdtempSync(join(tmpdir(), 'harness mv ')), g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' });
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return JSON.parse(r.stdout); };
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 't@e.com'], ['config', 'user.name', 't']]) g(dir, ...a);
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify }, merge: { verify_max_seconds: max }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [] }, { id: 'W2', checks: [] }] }));
  g(dir, 'add', '-A'); g(dir, 'commit', '-qm', 'init');
  for (const item of ['W1', 'W2']) {
    const { worktree } = cli('begin', 'r1', item, '--from', 'harness/s');
    writeFileSync(join(worktree, `${item}.txt`), item);
    g(worktree, 'add', '-A'); g(worktree, 'commit', '-qm', item);
    writeFileSync(join(dir, `.harness/runs/r1/${item}.check.json`), JSON.stringify({ head: g(worktree, 'rev-parse', 'HEAD').trim() }));
  }
  const file = join(dir, 'harness/lessons.jsonl');
  return {
    merge: (id) => cli('merge', 'r1', id),
    // Runs a merge that may exit 1 and returns its exit status and output.
    tryMerge: (id) => { const r = spawnSync(process.execPath, [BIN, 'merge', 'r1', id], { cwd: dir, encoding: 'utf8' }); return { status: r.status, out: JSON.parse(r.stdout) }; },
    head: () => g(dir, 'rev-parse', 'harness/s').trim(),
    lessons: () => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
  };
}
test('S1: every merge runs verify after a measure over the verify budget', () => {
  const fx = fixture('sleep 0.3', 0.2);
  fx.merge('W1');
  const v = fx.merge('W2').verify;
  assert.ok(typeof v.seconds === 'number' && v.skipped === undefined);
  const mine = fx.lessons().filter((l) => l.run.startsWith('merge-r1-'));
  assert.equal(mine.filter((l) => l.signals[0].signal === 'verify-seconds').length, 2);
  assert.equal(mine.filter((l) => l.signals[0].signal === 'verify-skipped').length, 0);
});
test('S2: a passing verify over the verify budget merges with a crossed lesson', () => {
  const fx = fixture('sleep 0.3', 0.2);
  const m = fx.tryMerge('W1');
  assert.equal(m.status, 0);
  assert.equal(m.out.merged, true);
  const [s] = fx.lessons().find((l) => l.run === 'merge-r1-W1').signals;
  assert.equal(s.signal, 'verify-seconds');
  assert.equal(s.crossed, true);
  assert.equal(s.max, 0.2);
  assert.ok(s.value >= 0.3);
});
test('S3: a failed verify resets the spec branch', () => {
  const fx = fixture('false', 60);
  const before = fx.head();
  const m = fx.tryMerge('W1');
  assert.equal(m.status, 1);
  assert.equal(m.out.merged, false);
  assert.equal(fx.head(), before);
});
