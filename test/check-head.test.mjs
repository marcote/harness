import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

// A temp repo with 1 item W1 whose scenario test is `testPath`; `work` writes the item files in its worktree.
function checked(testPath, create, work) {
  const root = mkdtempSync(join(tmpdir(), 'check-head-'));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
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
    { id: 'W1', files: { create, modify: [] }, tests: [{ scenario: 'S1', path: testPath }], checks: [{ kind: 'command', run: 'true' }] },
  ] }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'plan');
  const wt = JSON.parse(run('begin', 'r1', 'W1', '--from', 'harness/s').stdout).worktree;
  mkdirSync(join(wt, 'test'));
  work(wt);
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W1');
  const out = run('check', 'r1', 'W1', '--base', base);
  const read = (f) => JSON.parse(readFileSync(join(root, '.harness/runs/r1', f), 'utf8'));
  return { status: out.status, findings: out.status ? read('W1/check.json').findings : [], evidence: read('W1.check.json') };
}

test('S3: a scenario test the test command cannot run fails the item check at head', () => {
  const r = checked('test/a.test.mjs', [], (wt) => writeFileSync(join(wt, 'test/a.test.mjs'), "import './missing.mjs';\n"));
  // Then 0: an Important finding names test/a.test.mjs.
  assert.equal(r.status, 1);
  const f = r.findings.find((x) => x.text.startsWith('scenario test test/a.test.mjs exited 1 at head '));
  assert.equal(f.severity, 'Important');
  assert.deepEqual(f.files, ['test/a.test.mjs']);
  // Then 1: no red_at_base entry for it.
  assert.deepEqual(r.evidence.red_at_base, []);
});

test('S4: a scenario test that runs at head keeps red-at-base', () => {
  const r = checked('test/b.test.mjs', ['test/helper.mjs'], (wt) => {
    writeFileSync(join(wt, 'test/helper.mjs'), 'export const one = 1;\n');
    writeFileSync(join(wt, 'test/b.test.mjs'), "import { one } from './helper.mjs';\nif (one !== 1) process.exit(1);\n");
  });
  // Then 0: no finding names test/b.test.mjs.
  assert.equal(r.status, 0, JSON.stringify(r.findings));
  // Then 1: red_at_base keeps the failed-at-base entry.
  assert.deepEqual(r.evidence.red_at_base, [{ test: 'test/b.test.mjs', failed: true }]);
});
