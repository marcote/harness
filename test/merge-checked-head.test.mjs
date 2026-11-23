import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

// A run with W1 begun, committed, checked and merged through the real CLI.
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'harness mch '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => {
    const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: JSON.parse(r.stdout) };
  };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', files: { create: ['w1.txt'], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'test -f w1.txt' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');
  const begun = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(begun.code, 0, JSON.stringify(begun.out));
  writeFileSync(join(begun.out.worktree, 'w1.txt'), 'W1');
  g(begun.out.worktree, 'add', '-A');
  g(begun.out.worktree, 'commit', '-qm', 'W1');
  assert.equal(cli('check', 'r1', 'W1', '--base', begun.out.base).code, 0);
  const merged = cli('merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE');
  assert.equal(merged.code, 0, JSON.stringify(merged.out));
  return { dir, g, cli, wt: begun.out.worktree };
}

test('S3: harness finish drops the item worktree and branch that harness merge kept', () => {
  const { dir, g, cli, wt } = setup();
  assert.equal(existsSync(wt), true);
  assert.equal(g(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/harness-wt/'), 'harness-wt/s-W1');
  const fin = cli('finish', 'r1');
  assert.equal(fin.code, 0, JSON.stringify(fin.out));
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness-wt/'), '');
  assert.equal(existsSync(wt), false);
});

test('harness finish drops an item worktree whose HEAD left its item branch', () => {
  const { dir, g, cli, wt } = setup();
  g(wt, 'switch', '--detach');
  const fin = cli('finish', 'r1');
  assert.equal(fin.code, 0, JSON.stringify(fin.out));
  assert.equal(existsSync(wt), false);
  assert.equal(g(dir, 'worktree', 'list').split('\n').length, 1);
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness-wt/'), '');
});
