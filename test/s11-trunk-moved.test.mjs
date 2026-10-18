import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'harness s11 '));
  const log = join(dir, '.harness', 'verify.log');
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => {
    const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, VERIFY_LOG: log } });
    return { code: r.status, out: JSON.parse(r.stdout) };
  };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  // verify logs the commit it ran on and where trunk was, but only once trunk.txt exists: W18 runs verify at merge too, before trunk moves.
  // The finish log is the only one, so a verify that ran before the merge would leave a different head.
  const verify = 'test ! -f trunk.txt || git rev-parse HEAD main >> "$VERIFY_LOG"';
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify }, branching: { trunk: 'main' } }));
  // finish audits first (smoke 3), so the item has a fence, check evidence and a ledger record, as in a run.
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', files: { create: ['w1.txt'], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'test -f w1.txt' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');

  const begun = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(begun.code, 0, JSON.stringify(begun.out));
  writeFileSync(join(begun.out.worktree, 'w1.txt'), 'W1');
  g(begun.out.worktree, 'add', '-A');
  g(begun.out.worktree, 'commit', '-qm', 'W1');
  const w1 = g(begun.out.worktree, 'rev-parse', 'HEAD');
  assert.equal(cli('check', 'r1', 'W1', '--base', begun.out.base).code, 0);
  const merged = cli('merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE');
  assert.equal(merged.code, 0, JSON.stringify(merged.out));
  return { dir, log, g, cli, verify, w1 };
}

test('finish merges a moved trunk into the spec branch and verifies before fast-forward', () => {
  const { dir, log, g, cli, verify } = setup();
  // Given: trunk gets 1 new commit during the run.
  writeFileSync(join(dir, 'trunk.txt'), 'moved');
  g(dir, 'add', 'trunk.txt');
  g(dir, 'commit', '-qm', 'trunk moved');
  const moved = g(dir, 'rev-parse', 'main');

  const { code, out } = cli('finish', 'r1');
  assert.equal(code, 0, JSON.stringify(out));
  // then 0: trunk was merged into the spec branch, and trunk fast-forwarded to that merge.
  assert.equal(g(dir, 'rev-parse', 'main'), out.head);
  assert.equal(g(dir, 'rev-parse', 'main^2'), moved);
  assert.equal(g(dir, 'log', '-1', '--format=%s', 'main'), 'harness: sync main');
  // then 1: verify passed on the merged head while trunk still pointed at the moved commit.
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [out.head, moved]);
  assert.deepEqual(out.verify, { run: verify, exit: 0 });
  // J6: finish marks the spec as delivered.
  assert.equal(JSON.parse(readFileSync(join(dir, 'harness/specs/s/delivered.json'), 'utf8')).run, 'r1');
  // R66: the spec branch and worktrees no longer exist.
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness/', 'refs/heads/harness-wt/'), '');
  assert.equal(existsSync(join(dir, '.harness/wt/spec-s')), false);
  assert.equal(g(dir, 'worktree', 'list').split('\n').length, 1);
});

test('a conflict with a moved trunk leaves both as they were, and the same merge by the fixer lets finish pass', () => {
  const { dir, g, cli, w1 } = setup();
  // Given: trunk changes w1.txt, the file W1 created.
  writeFileSync(join(dir, 'w1.txt'), 'trunk');
  g(dir, 'add', 'w1.txt');
  g(dir, 'commit', '-qm', 'trunk moved');
  const moved = g(dir, 'rev-parse', 'main');
  const specHead = g(dir, 'rev-parse', 'harness/s');

  const first = cli('finish', 'r1');
  assert.equal(first.code, 1, JSON.stringify(first.out));
  assert.deepEqual(first.out.finding, { id: 'final-finish', severity: 'Important' });
  const kept = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/final/finish.json'), 'utf8')).findings[0];
  assert.deepEqual(kept.files, ['w1.txt']);
  assert.match(kept.text, /git merge main/);
  assert.equal(first.out.trunk, 'main');
  assert.equal(g(dir, 'rev-parse', 'main'), moved);
  assert.equal(g(dir, 'rev-parse', 'harness/s'), specHead);

  // When: the fixer runs the merge the finding names, resolves and commits.
  const wt = join(dir, '.harness/wt/spec-s');
  spawnSync('git', ['merge', 'main'], { cwd: wt });
  writeFileSync(join(wt, 'w1.txt'), 'W1');
  g(wt, 'commit', '-qam', 'final: resolve w1.txt');

  // Then: finish passes, and the W1 commit the audit evidence names is still on trunk.
  const second = cli('finish', 'r1');
  assert.equal(second.code, 0, JSON.stringify(second.out));
  assert.equal(existsSync(join(dir, '.harness/runs/r1/final/finish.json')), false);
  g(dir, 'merge-base', '--is-ancestor', w1, 'main');
  g(dir, 'merge-base', '--is-ancestor', moved, 'main');
  assert.equal(readFileSync(join(dir, 'w1.txt'), 'utf8'), 'W1');
});

// Smoke 3: finish audits first. A failed audit finishes nothing: trunk stays, the spec is not delivered, the branch stays.
test('finish refuses on a failed audit and leaves trunk and the spec branch as they were', () => {
  const { dir, g, cli } = setup();
  rmSync(join(dir, '.harness/runs/r1/W1.check.json'));
  const main = g(dir, 'rev-parse', 'main');
  const { code, out } = cli('finish', 'r1');
  assert.equal(code, 1);
  assert.match(JSON.parse(readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8').trim().split('\n').at(-1)).error, /^audit failed: W1: no check evidence/);
  assert.equal(g(dir, 'rev-parse', 'main'), main);
  assert.equal(existsSync(join(dir, 'harness/specs/s/delivered.json')), false);
  assert.notEqual(g(dir, 'for-each-ref', 'refs/heads/harness/'), '');
});
