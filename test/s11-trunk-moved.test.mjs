import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('finish rebases on a moved trunk and verifies before fast-forward', () => {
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
  // The finish log is the only one, so a verify that ran before the rebase would leave a different head.
  const verify = 'test ! -f trunk.txt || git rev-parse HEAD main >> "$VERIFY_LOG"';
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [{ kind: 'command', run: 'test -f w1.txt' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');

  const begun = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(begun.code, 0, JSON.stringify(begun.out));
  writeFileSync(join(begun.out.worktree, 'w1.txt'), 'W1');
  g(begun.out.worktree, 'add', '-A');
  g(begun.out.worktree, 'commit', '-qm', 'W1');
  assert.equal(cli('merge', 'r1', 'W1').code, 0);

  // Given: trunk gets 1 new commit during the run.
  writeFileSync(join(dir, 'trunk.txt'), 'moved');
  g(dir, 'add', 'trunk.txt');
  g(dir, 'commit', '-qm', 'trunk moved');
  const moved = g(dir, 'rev-parse', 'main');

  const { code, out } = cli('finish', 'r1');
  assert.equal(code, 0, JSON.stringify(out));
  // then 0: the spec branch was rebased on the new trunk head.
  assert.equal(g(dir, 'rev-parse', 'main'), out.head);
  assert.equal(g(dir, 'rev-parse', 'main~1'), moved);
  assert.equal(g(dir, 'log', '-1', '--format=%s', 'main'), 'W1');
  // then 1: verify passed on the rebased head while trunk still pointed at the moved commit.
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [out.head, moved]);
  assert.deepEqual(out.verify, { run: verify, exit: 0 });
  // R66: the spec branch and worktrees no longer exist.
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness/', 'refs/heads/harness-wt/'), '');
  assert.equal(existsSync(join(dir, '.harness/wt/spec-s')), false);
  assert.equal(g(dir, 'worktree', 'list').split('\n').length, 1);
});
