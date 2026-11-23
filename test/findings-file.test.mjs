import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

test('a check command that prints 3 KB and fails exits 1 and prints head, ids and severities only', () => {
  const root = mkdtempSync(join(tmpdir(), 'findings file '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => {
    const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
    return { status: r.status, json: JSON.parse(r.stdout) };
  };
  const found = () => JSON.parse(readFileSync(join(root, '.harness/runs/r1/W1/check.json'), 'utf8')).findings[0];
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.com');
  g(root, 'config', 'user.name', 't');
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'init');
  const base = g(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base, items: [
    { id: 'W1', files: { create: ['a.txt'], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'head -c 3000 /dev/zero | tr "\\0" x; exit 3' }] },
  ] }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'plan');
  const wt = run('begin', 'r1', 'W1', '--from', 'harness/s').json.worktree;
  writeFileSync(join(wt, 'a.txt'), 'x\n');
  const dirty = run('check', 'r1', 'W1', '--base', base);
  assert.equal(dirty.status, 1);
  assert.match(found().text, /^uncommitted files in .*a\.txt/);
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W1');
  const failed = run('check', 'r1', 'W1', '--base', base);
  assert.equal(failed.status, 1);
  assert.deepEqual(failed.json, { head: g(wt, 'rev-parse', 'HEAD'), findings: [{ id: 'W1-check-1', severity: 'Important' }] });
  assert.ok(found().id === 'W1-check-1' && found().text.includes('x'.repeat(1500)));
});

test('a failed merge writes merge.json with W2-merge, and a second begin empties the item dir', () => {
  const root = mkdtempSync(join(tmpdir(), 'merge file '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.com');
  g(root, 'config', 'user.name', 't');
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W2', checks: [{ kind: 'command', run: 'exit 3' }] }] }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'init');
  const wt = JSON.parse(run('begin', 'r1', 'W2', '--from', 'harness/s').stdout).worktree;
  writeFileSync(join(wt, 'a.txt'), 'x\n');
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W2');
  writeFileSync(join(root, '.harness/runs/r1/W2.check.json'), JSON.stringify({ head: g(wt, 'rev-parse', 'HEAD') }));
  assert.equal(run('merge', 'r1', 'W2').status, 1);
  const file = join(root, '.harness/runs/r1/W2/merge.json');
  const f = JSON.parse(readFileSync(file, 'utf8')).findings;
  assert.ok(f.length === 1 && f[0].id === 'W2-merge' && f[0].text.startsWith('integration:'));
  run('begin', 'r1', 'W2', '--from', 'harness/s');
  assert.equal(existsSync(file), false);
});
