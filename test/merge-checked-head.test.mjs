import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lastError } from './support/last-error.mjs';
const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
function setup({ merge = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harness mch '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => {
    const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: JSON.parse(r.stdout) };
  };
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 't@example.com'], ['config', 'user.name', 't']]) g(dir, ...a);
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', files: { create: ['w1.txt'], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'test -f w1.txt' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');
  const { worktree: wt, base } = cli('begin', 'r1', 'W1', '--from', 'harness/s').out;
  writeFileSync(join(wt, 'w1.txt'), 'W1');
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W1');
  if (merge) {
    assert.equal(cli('check', 'r1', 'W1', '--base', base).code, 0);
    assert.equal(cli('merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE').code, 0);
  }
  return { dir, g, cli, wt };
}
const heads = (g, dir) => g(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/harness-wt/');
test('S3: harness finish drops the item worktree and branch that harness merge kept', () => {
  const { dir, g, cli, wt } = setup();
  assert.deepEqual([existsSync(wt), heads(g, dir)], [true, 'harness-wt/s-W1']);
  assert.equal(cli('finish', 'r1').code, 0);
  assert.equal(heads(g, dir), '');
  assert.ok(!existsSync(wt));
});

test('harness finish drops an item worktree whose HEAD left its item branch', () => {
  const { dir, g, cli, wt } = setup();
  g(wt, 'switch', '--detach');
  assert.equal(cli('finish', 'r1').code, 0);
  assert.deepEqual([existsSync(wt), g(dir, 'worktree', 'list').split('\n').length, heads(g, dir)], [false, 1, '']);
});

test('S2: harness merge of a begun item with no check.json exits 1 naming the missing check head and leaves the spec branch head', () => {
  const { dir, g, cli } = setup({ merge: false });
  const before = g(dir, 'rev-parse', 'harness/s');
  const r = cli('merge', 'r1', 'W1');
  assert.equal(r.code, 1);
  assert.match(lastError(dir, 'r1').error, /no check head for W1/);
  assert.equal(g(dir, 'rev-parse', 'harness/s'), before);
});

test('S1: with the item branch moved back to A, harness merge lands check head B, writes an open observation naming A and B, and keeps the worktree and branch', () => {
  const { dir, g, cli, wt } = setup({ merge: false });
  const A = g(wt, 'rev-parse', 'HEAD');
  writeFileSync(join(wt, 'w1.txt'), 'B');
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'B');
  const B = g(wt, 'rev-parse', 'HEAD');
  assert.equal(cli('check', 'r1', 'W1', '--base', g(dir, 'rev-parse', 'main')).code, 0);
  g(wt, 'switch', '--detach');
  g(dir, 'branch', '-f', 'harness-wt/s-W1', A);
  assert.equal(cli('merge', 'r1', 'W1').code, 0);
  g(dir, 'merge-base', '--is-ancestor', B, 'harness/s');
  const mem = join(dir, 'harness/memory');
  const entries = readdirSync(mem).map((f) => JSON.parse(readFileSync(join(mem, f), 'utf8')));
  assert.equal(entries.length, 1);
  assert.deepEqual([entries[0].kind, entries[0].status], ['observation', 'open']);
  assert.ok(entries[0].text.includes(A) && entries[0].text.includes(B));
  assert.ok(existsSync(wt));
  assert.equal(heads(g, dir), 'harness-wt/s-W1');
});
