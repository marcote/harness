import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, chmodSync, writeFileSync as put, readFileSync as get, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync as exec, spawnSync } from 'node:child_process';
import { lastError } from './support/last-error.mjs';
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
  put(join(root, '.harness/runs/r1/W1.check.json'), JSON.stringify({ head: g(w1, 'rev-parse', 'HEAD') }));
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
test('S2: harness fence r1 W2 exits non-zero and leaves plan.json, git.json and the index as they were when the git commit fails', () => {
  const f = fixture();
  const before = [f.planFile, f.stateFile].map((p) => get(p, 'utf8'));
  const hook = join(f.root, '.git/hooks/pre-commit');
  put(hook, '#!/bin/sh\nexit 1\n');
  chmodSync(hook, 0o755);
  const r = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  assert.notEqual(r.code, 0);
  assert.deepEqual([get(f.planFile, 'utf8'), get(f.stateFile, 'utf8'), f.g(f.root, 'status', '--porcelain', '--', 'harness/specs/s/plan.json')], [...before, '']);
});
test('S3: harness begin r1 W1 and harness fence r1 W1 fail with the same \'was started with another plan\' error text', () => {
  const f = fixture();
  put(f.stateFile, JSON.stringify({ ...JSON.parse(get(f.stateFile, 'utf8')), plan: 'other' }));
  f.cli('begin', 'r1', 'W1', '--from', 'harness/s');
  const fence = f.cli('fence', 'r1', 'W1', '--add', 'test/x.test.mjs', '--by', 'R2.Q1');
  const begin = lastError(f.root, 'r1');
  assert.match(begin.error, /was started with another plan/);
  assert.equal(fence.out.error, begin.error);
});
test('an auto fence amendment over 3 files per item in a run exits 1 with FENCE_CAP and writes nothing; a user fence has no cap', () => {
  const f = fixture();
  const q = (id, auto) => ({ id, q: 'q', answer: 'a', ...(auto && { auto: true }) });
  put(join(f.root, 'harness/specs/s/intent.json'), JSON.stringify({ dictation: 'd', rounds: [{ n: 1, phase: 'spec', questions: [q('A.Q1', true), q('A.Q2', true), q('U.Q1')] }] }));
  for (const n of ['a', 'b', 'c', 'd']) put(join(f.root, `test/${n}.test.mjs`), 'x\n');
  const ok = f.cli('fence', 'r1', 'W2', '--add', 'test/a.test.mjs', 'test/b.test.mjs', 'test/c.test.mjs', '--by', 'A.Q1');
  assert.equal(ok.code, 0, JSON.stringify(ok.out));
  assert.deepEqual(JSON.parse(get(f.stateFile, 'utf8')).fences, [{ item: 'W2', added: ['test/a.test.mjs', 'test/b.test.mjs', 'test/c.test.mjs'], by: 'A.Q1' }]);
  const before = [f.planFile, f.stateFile].map((p) => get(p, 'utf8'));
  const over = f.cli('fence', 'r1', 'W2', '--add', 'test/d.test.mjs', '--by', 'A.Q2');
  assert.deepEqual([over.code, over.out.code, over.out.data, ...[f.planFile, f.stateFile].map((p) => get(p, 'utf8'))], [1, 'FENCE_CAP', { item: 'W2', cap: 3, auto_added: 3, added: 1 }, ...before]);
  assert.equal(f.cli('fence', 'r1', 'W2', '--add', 'test/d.test.mjs', '--by', 'U.Q1').code, 0);
});
const autoIntent = (f) => put(join(f.root, 'harness/specs/s/intent.json'), JSON.stringify({ dictation: 'd', rounds: [{ n: 1, phase: 'spec', questions: [{ id: 'A.Q1', q: 'q', answer: 'a', auto: true }, { id: 'U.Q1', q: 'q', answer: 'a' }] }] }));
test('S2: harness fence refuses auto amendments for harness/specs/s/plan.json and .env, stores the stop why with the auto amendment for test/x.test.mjs, refuses a second auto amendment for test/x.test.mjs that adds no file, and passes a user amendment for .env', () => {
  const f = fixture();
  autoIntent(f);
  put(join(f.root, '.harness/runs/r1/ledger.jsonl'), JSON.stringify({ id: 'r1-W2', at: '2026-01-01T00:00:00Z', run: 'r1', item: 'W2', level: 'full', status: 'BLOCKED', stop: { class: 'broken_plan', why: 'needs test/x.test.mjs', files: ['test/x.test.mjs'] } }) + '\n');
  put(join(f.root, '.env'), 'x\n');
  const snap = () => [f.planFile, f.stateFile].map((p) => get(p, 'utf8'));
  const before = snap();
  for (const file of ['harness/specs/s/plan.json', '.env']) {
    const r = f.cli('fence', 'r1', 'W2', '--add', file, '--by', 'A.Q1');
    assert.deepEqual([r.code, r.out.code, ...snap()], [1, 'FENCE_PATH', ...before]);
  }
  const ok = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'A.Q1');
  assert.equal(ok.code, 0, JSON.stringify(ok.out));
  assert.deepEqual(JSON.parse(get(f.stateFile, 'utf8')).fences, [{ item: 'W2', added: ['test/x.test.mjs'], by: 'A.Q1', why: 'needs test/x.test.mjs' }]);
  const mid = snap();
  const again = f.cli('fence', 'r1', 'W2', '--add', 'test/x.test.mjs', '--by', 'A.Q1');
  assert.deepEqual([again.code, again.out.code, ...snap()], [1, 'FENCE_EMPTY', ...mid]);
  assert.equal(f.cli('fence', 'r1', 'W2', '--add', '.env', '--by', 'U.Q1').code, 0);
});
test('S6: harness fence on a direct plan exits 1 and leaves plan.json unchanged', () => {
  const f = fixture();
  put(f.planFile, JSON.stringify({ ...JSON.parse(get(f.planFile, 'utf8')), mode: 'direct' }));
  const before = [f.planFile, f.stateFile].map((p) => get(p, 'utf8'));
  const r = f.cli('fence', 'r1', 'W1', '--add', 'lib/b.mjs', '--by', 'R1.Q1');
  assert.deepEqual([r.code, r.out.code, get(f.planFile, 'utf8'), get(f.stateFile, 'utf8')], [1, 'FENCE_DIRECT', ...before]);
});
test('an auto fence amendment refuses .harness/, idea/, ./harness/, .env.local, .pem, .key, SECRET and credential names with FENCE_PATH and accepts test/env.test.mjs', () => {
  const f = fixture();
  autoIntent(f);
  put(join(f.root, 'test/env.test.mjs'), 'x\n');
  for (const file of ['.harness/a', 'idea/a', './harness/x', 'a/.env.local', 'a/b.pem', 'a/b.key', 'a/MY_SECRET.txt', 'a/Credentials.json']) {
    const r = f.cli('fence', 'r1', 'W2', '--add', file, '--by', 'A.Q1');
    assert.deepEqual([r.code, r.out.code, r.out.data], [1, 'FENCE_PATH', { item: 'W2', files: [file] }], file);
  }
  assert.equal(f.cli('fence', 'r1', 'W2', '--add', 'test/env.test.mjs', '--by', 'A.Q1').code, 0);
});
