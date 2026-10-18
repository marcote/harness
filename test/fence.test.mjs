import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync as put, readFileSync as get, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync as exec, spawnSync } from 'node:child_process';
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'harness fence ')));
  const g = (cwd, ...a) => exec('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [new URL('../bin/harness.mjs', import.meta.url).pathname, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 't@e.com'], ['config', 'user.name', 't']]) g(root, ...a);
  for (const d of ['harness/specs/s', 'test']) mkdirSync(join(root, d), { recursive: true });
  for (const f of ['test/x.test.mjs', 'ref.txt']) put(join(root, f), 'x\n');
  put(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  put(join(root, 'harness/specs/s/spec.json'), JSON.stringify({ id: 's', goal: { text: 'g' }, surfaces: [{ id: 'U1', name: 'cli' }], requirements: [{ id: 'R1', text: 'Do a.', priority: 'must' }],
    scenarios: [{ id: 'S1', title: 't', surface: 'U1', given: [], when: 'w', then: ['a', 'b'] }], approved: null }));
  const sha = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1').out.approved;
  const item = (id, deps, tests) => ({ id, deliverable: `Item ${id}.`, covers: ['R1'], scenarios: [], depends_on: deps, files: { create: [`lib/${id}.mjs`], modify: [] }, context: { read: [], facts: ['F1'], from_items: [] },
    interfaces: { produces: [], consumes: [] }, tests, checks: [{ kind: 'command', run: 'true' }], model: 'sonnet', tier: 'integration', rung: 'new code', rung_facts: ['F1'] });
  const planFile = join(root, 'harness/specs/s/plan.json');
  put(planFile, JSON.stringify({ spec: { id: 's', sha256: sha }, base: 'abc', level: 'full', facts: [{ id: 'F1', claim: 'c', file: 'ref.txt', blob: g(root, 'hash-object', 'ref.txt') }],
    items: [item('W1', [], [{ scenario: 'S1', path: 't', name: 'n', asserts: [0, 1] }]), item('W2', ['W1'], [{ reason: 'non_trivial_logic', path: 't', name: 'n' }])],
    review_focus: [{ input: 'i', expect: 'e', test_in: 'W1' }], approved: null }));
  cli('approve', 'plan', 'harness/specs/s', '--by', 'P.Q1');
  for (const a of [['add', '-A'], ['commit', '-qm', 'init']]) g(root, ...a);
  const w1 = cli('begin', 'r1', 'W1', '--from', 'harness/s').out.worktree;
  put(join(w1, 'w1.txt'), 'w1'); for (const a of [['add', '-A'], ['commit', '-qm', 'W1']]) g(w1, ...a);
  cli('merge', 'r1', 'W1');
  return { root, g, cli, planFile, stateFile: join(root, '.harness/runs/r1/git.json') };
}
test('S3: harness fence r1 W2 --add test/x.test.mjs amends and approves the plan, moves git.json plan, and begin starts W2 while W1 stays merged', () => {
  const f = fixture();
  const r = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  assert.deepEqual([r.code, r.out.fence, r.out.added], [0, 'W2', ['test/x.test.mjs']]);
  const plan = JSON.parse(get(f.planFile, 'utf8'));
  assert.deepEqual([plan.items[1].files.modify, plan.approved.sha256, plan.approved.by, JSON.parse(get(f.stateFile, 'utf8')).plan, f.g(f.root, 'log', '-1', '--format=%s')],
    [['test/x.test.mjs'], r.out.approved, ['P.Q1', 'R2.Q1'], r.out.approved, 'harness: fence s W2']);
  assert.equal(f.cli('begin', 'r1', 'W2', '--from', 'harness/s').code, 0);
  assert.equal(f.g(f.root, 'show', 'harness/s:w1.txt'), 'w1');
});
test('harness fence exits 1 and leaves plan.json and git.json unchanged when the run started with another plan or the amended plan fails lint', () => {
  const f = fixture();
  const before = [f.planFile, f.stateFile].map((p) => get(p, 'utf8'));
  const bad = f.cli('fence', 'r1', 'W2', '--add', 'nope/missing.mjs', '--by', 'R2.Q1');
  assert.deepEqual([bad.code, bad.out.data.length > 0, get(f.planFile, 'utf8'), get(f.stateFile, 'utf8')], [1, true, ...before]);
  for (const a of [['W2', '--add', '/etc/passwd', '--by', 'x'], ['W2', '--add', '../a', '--by', 'x'], ['W9', '--add', 'a', '--by', 'x'], ['W2', '--add', 'a']]) assert.equal(f.cli('fence', 'r1', ...a).code, 2);
  put(f.stateFile, JSON.stringify({ ...JSON.parse(before[1]), plan: 'other' }));
  const r = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  assert.deepEqual([r.code, /harness abandon r1/.test(r.out.error), get(f.planFile, 'utf8')], [1, true, before[0]]);
});
