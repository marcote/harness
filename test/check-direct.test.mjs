import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
function checked(work) {
  const root = mkdtempSync(join(tmpdir(), 'check-direct-'));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
  g(root, 'init', '-q', '-b', 'main');
  for (const kv of ['user.email=t@example.com', 'user.name=t']) g(root, 'config', ...kv.split('='));
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'README.md'), 'base\n');
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'init');
  const base = g(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base, mode: 'direct', items: [
    { id: 'W1', files: { create: [], modify: [] }, tests: [], checks: [{ kind: 'command', run: 'true' }] },
  ] }));
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'plan');
  const planned = g(root, 'rev-parse', 'HEAD');
  const wt = JSON.parse(run('begin', 'r1', 'W1', '--from', 'harness/s').stdout).worktree;
  for (const f of work) { mkdirSync(join(wt, f, '..'), { recursive: true }); writeFileSync(join(wt, f), 'x\n'); }
  g(wt, 'add', '-A'); g(wt, 'commit', '-qm', 'W1');
  const out = run('check', 'r1', 'W1', '--base', planned);
  return { status: out.status, fence_outside: JSON.parse(readFileSync(join(root, '.harness/runs/r1/W1.check.json'), 'utf8')).fence_outside };
}
test('S2: check on a direct W1 lists only harness/x.json as fence_outside, and a change only to lib/a.mjs and test/a.test.mjs has no fence finding', () => {
  const r = checked(['lib/a.mjs', 'test/a.test.mjs', 'harness/x.json']);
  assert.deepEqual([r.status, r.fence_outside], [1, ['harness/x.json']]);
  const ok = checked(['lib/a.mjs', 'test/a.test.mjs']);
  assert.deepEqual([ok.status, ok.fence_outside], [0, []]);
});
