import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
function checked(testPath, create, work, seed) {
  const root = mkdtempSync(join(tmpdir(), 'check-head-'));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
  g(root, 'init', '-q', '-b', 'main');
  for (const kv of ['user.email=t@example.com', 'user.name=t']) g(root, 'config', ...kv.split('='));
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'README.md'), 'base\n');
  if (seed) { mkdirSync(join(root, 'test')); writeFileSync(join(root, testPath), seed); }
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'init');
  const base = g(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base, items: [
    { id: 'W1', files: { create, modify: [] }, tests: [{ scenario: 'S1', path: testPath }], checks: [{ kind: 'command', run: 'true' }] },
  ] }));
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'plan');
  const wt = JSON.parse(run('begin', 'r1', 'W1', '--from', 'harness/s').stdout).worktree;
  mkdirSync(join(wt, 'test'), { recursive: true }); work(wt);
  g(wt, 'add', '-A'); g(wt, 'commit', '-qm', 'W1');
  const out = run('check', 'r1', 'W1', '--base', base);
  const read = (f) => JSON.parse(readFileSync(join(root, '.harness/runs/r1', f), 'utf8'));
  return { status: out.status, findings: out.status ? read('W1/check.json').findings : [], evidence: read('W1.check.json') };
}
test('S3: a scenario test the test command cannot run fails the item check at head', () => {
  const r = checked('test/a.test.mjs', [], (wt) => writeFileSync(join(wt, 'test/a.test.mjs'), "import './missing.mjs';\n"));
  assert.equal(r.status, 1);
  const f = r.findings.find((x) => x.text.startsWith('scenario test test/a.test.mjs exited 1 at head '));
  assert.equal(f.severity, 'Important');
  assert.deepEqual(f.files, ['test/a.test.mjs']);
  assert.deepEqual(r.evidence.red_at_base, []);
});
test('a modified scenario test that fails at head is an Important finding with no red-at-base entry', () => {
  const r = checked('test/a.test.mjs', [], (wt) => writeFileSync(join(wt, 'test/a.test.mjs'), "import './missing.mjs';\n"), 'process.exit(0);\n');
  assert.equal(r.status, 1);
  const f = r.findings.find((x) => x.text.startsWith('scenario test test/a.test.mjs exited 1 at head '));
  assert.equal(f.severity, 'Important');
  assert.deepEqual(r.evidence.red_at_base, []);
});
test('S4: a scenario test that runs at head keeps red-at-base', () => {
  const r = checked('test/b.test.mjs', ['test/helper.mjs'], (wt) => {
    writeFileSync(join(wt, 'test/helper.mjs'), 'export const one = 1;\n');
    writeFileSync(join(wt, 'test/b.test.mjs'), "import { one } from './helper.mjs';\nif (one !== 1) process.exit(1);\n");
  });
  assert.equal(r.status, 0, JSON.stringify(r.findings));
  assert.deepEqual(r.evidence.red_at_base, [{ test: 'test/b.test.mjs', failed: true }]);
});
test('S1: an item over the test ratio passes check and records lines and ratio in its check.json', () => {
  const r = checked('test/r.test.mjs', ['src.mjs'], (wt) => {
    writeFileSync(join(wt, 'src.mjs'), Array.from({ length: 10 }, (_, i) => `export const v${i} = ${i};\n`).join(''));
    writeFileSync(join(wt, 'test/r.test.mjs'), "import './../src.mjs';\n" + '// line\n'.repeat(59));
  });
  assert.equal(r.status, 0, JSON.stringify(r.findings));
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.evidence.lines, { test: 60, src: 10 });
  assert.deepEqual(r.evidence.ratio, { allowed: 40, max: 1, over: true });
});
