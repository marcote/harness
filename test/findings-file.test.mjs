import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

test('check writes its findings to check.json with ids, for a dirty worktree and a failing command', () => {
  const root = mkdtempSync(join(tmpdir(), 'findings file '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => {
    const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
    return { status: r.status, json: JSON.parse(r.stdout) };
  };
  const found = () => JSON.parse(readFileSync(join(root, '.harness/runs/r1/W1/check.json'), 'utf8')).findings;
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.com');
  g(root, 'config', 'user.name', 't');
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'README.md'), 'base\n');
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'init');
  const base = g(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base, items: [
    { id: 'W1', files: { create: ['a.txt'], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'exit 3' }] },
  ] }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'plan');
  const wt = run('begin', 'r1', 'W1', '--from', 'harness/s').json.worktree;

  writeFileSync(join(wt, 'a.txt'), 'x\n');
  const dirty = run('check', 'r1', 'W1', '--base', base);
  assert.equal(dirty.status, 1);
  assert.equal(dirty.json.checks, undefined);
  assert.equal(found()[0].id, 'W1-check-1');
  assert.match(found()[0].text, /^uncommitted files in .*a\.txt/);

  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W1');
  const failed = run('check', 'r1', 'W1', '--base', base);
  assert.equal(failed.status, 1);
  assert.deepEqual(failed.json.checks, [{ run: 'exit 3', exit: 3 }]);
  assert.equal(found()[0].id, 'W1-check-1');
  assert.ok(found()[0].text.startsWith('check '));
  assert.equal(failed.json.findings[0].text, found()[0].text);
});
