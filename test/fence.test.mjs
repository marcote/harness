import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

// Temp repo with an approved spec and plan (W1, W2), a run r1 begun on W1, W1 committed and merged.
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'harness fence ')));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.com');
  g(root, 'config', 'user.name', 't');
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'test'));
  writeFileSync(join(root, 'test/x.test.mjs'), 'x\n');
  writeFileSync(join(root, 'ref.txt'), 'one\n');
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  const spec = {
    id: 's', goal: { text: 'g' }, surfaces: [{ id: 'U1', name: 'cli' }],
    requirements: [{ id: 'R1', text: 'Do a.', priority: 'must' }],
    scenarios: [{ id: 'S1', title: 't', surface: 'U1', given: [], when: 'w', then: ['a', 'b'] }], approved: null,
  };
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec, null, 2) + '\n');
  const sha = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1').out.approved;
  const blob = g(root, 'hash-object', 'ref.txt');
  const item = (id, deps, extra = {}) => ({
    id, deliverable: `Item ${id}.`, covers: ['R1'], scenarios: [], depends_on: deps,
    files: { create: [`lib/${id}.mjs`], modify: [] }, context: { read: [], facts: ['F1'], from_items: [] },
    interfaces: { produces: [], consumes: [] }, tests: [{ reason: 'non_trivial_logic', path: 't', name: 'n' }],
    checks: [{ kind: 'command', run: 'true' }], model: 'sonnet', tier: 'integration', rung: 'new code', rung_facts: ['F1'], ...extra,
  });
  const plan = {
    spec: { id: 's', sha256: sha }, base: 'abc', level: 'full',
    facts: [{ id: 'F1', claim: 'c', file: 'ref.txt', blob }],
    items: [item('W1', [], { tests: [{ scenario: 'S1', path: 't', name: 'n', asserts: [0, 1] }] }), item('W2', ['W1'])],
    review_focus: [{ input: 'i', expect: 'e', test_in: 'W1' }], approved: null,
  };
  const planFile = join(dir, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan, null, 2) + '\n');
  assert.equal(cli('lint', 'plan', 'harness/specs/s').code, 0);
  cli('approve', 'plan', 'harness/specs/s', '--by', 'P.Q1');
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'init');
  const w1 = cli('begin', 'r1', 'W1', '--from', 'harness/s').out;
  writeFileSync(join(w1.worktree, 'w1.txt'), 'w1');
  g(w1.worktree, 'add', '-A');
  g(w1.worktree, 'commit', '-qm', 'W1');
  assert.equal(cli('merge', 'r1', 'W1').code, 0);
  return { root, g, cli, planFile, plan };
}

test('S3: harness fence r1 W2 --add test/x.test.mjs amends and approves the plan, moves git.json plan, and begin starts W2 while W1 stays merged', () => {
  const f = fixture();
  const r = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.deepEqual([r.out.fence, r.out.added], ['W2', ['test/x.test.mjs']]);

  // Then 0: files.modify holds the file and the plan is approved again.
  const plan = JSON.parse(readFileSync(f.planFile, 'utf8'));
  assert.deepEqual(plan.items[1].files.modify, ['test/x.test.mjs']);
  assert.equal(plan.approved.sha256, r.out.approved);
  assert.deepEqual(plan.approved.by, ['P.Q1', 'R2.Q1']);

  // Then 1: git.json holds the new sha and begin starts W2; the fence commit leaves a clean tree.
  const state = JSON.parse(readFileSync(join(f.root, '.harness/runs/r1/git.json'), 'utf8'));
  assert.equal(state.plan, r.out.approved);
  assert.equal(f.g(f.root, 'log', '-1', '--format=%s'), 'harness: fence s W2');
  const b = f.cli('begin', 'r1', 'W2', '--from', 'harness/s');
  assert.equal(b.code, 0, JSON.stringify(b.out));

  // Then 2: W1 stays merged.
  assert.equal(f.g(f.root, 'show', 'harness/s:w1.txt'), 'w1');
});

test('harness fence exits 1 and leaves plan.json and git.json unchanged when the run started with another plan or the amended plan fails lint', () => {
  const f = fixture();
  const state = () => readFileSync(join(f.root, '.harness/runs/r1/git.json'), 'utf8');
  const before = [readFileSync(f.planFile, 'utf8'), state()];
  // Lint failure: the path exists nowhere (P4).
  const bad = f.cli('fence', 'r1', 'W2', '--add', 'nope/missing.mjs', '--by', 'R2.Q1');
  assert.equal(bad.code, 1);
  assert.ok(bad.out.data.length > 0);
  assert.deepEqual([readFileSync(f.planFile, 'utf8'), state()], before);
  // Usage: absolute path, '..', unknown item, missing --by.
  for (const a of [['W2', '--add', '/etc/passwd', '--by', 'x'], ['W2', '--add', '../a', '--by', 'x'], ['W9', '--add', 'a', '--by', 'x'], ['W2', '--add', 'a']]) {
    assert.equal(f.cli('fence', 'r1', ...a).code, 2, a.join(' '));
  }
  // Another plan: git.json plan differs from the approved sha.
  writeFileSync(join(f.root, '.harness/runs/r1/git.json'), JSON.stringify({ ...JSON.parse(state()), plan: 'other' }));
  const r = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  assert.equal(r.code, 1);
  assert.match(r.out.error, /harness abandon r1/);
  assert.equal(readFileSync(f.planFile, 'utf8'), before[0]);
});
