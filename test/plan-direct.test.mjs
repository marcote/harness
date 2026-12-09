import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync as put, readFileSync as get, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync as exec, spawnSync } from 'node:child_process';
import { validate } from '../lib/validate.mjs';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const schema = JSON.parse(get(new URL('../schemas/plan.schema.json', import.meta.url), 'utf8'));
const DIR = 'harness/specs/s';

// Temp git repo on main: constitution, intent with a plan-phase Build mode answer, and a spec (approved unless told otherwise).
function fixture({ approve = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'harness plan direct ')));
  const g = (...a) => exec('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 't@e.com'], ['config', 'user.name', 't']]) g(...a);
  mkdirSync(join(root, DIR), { recursive: true });
  put(join(root, 'harness/constitution.json'), JSON.stringify({ level: 'lite', commands: { test: 'npm test', verify: 'npm test' }, branching: { trunk: 'main' } }));
  put(join(root, DIR, 'intent.json'), JSON.stringify({ dictation: 'd', rounds: [{ n: 2, questions: [{ id: 'R2.Q1', q: 'Build mode?', answer: 'direct', phase: 'plan' }] }] }));
  put(join(root, DIR, 'spec.json'), JSON.stringify({
    id: 's', goal: { text: 'Do the thing.' }, surfaces: [{ id: 'U1', name: 'cli' }],
    requirements: [{ id: 'R1', text: 'Do a.', priority: 'must' }, { id: 'R2', text: 'Do b.', priority: 'later', add_when: 'x' }, { id: 'R3', text: 'Do c.', priority: 'must' }],
    scenarios: [{ id: 'S1', title: 't', surface: 'U1', given: [], when: 'w', then: ['a'] }, { id: 'S2', title: 't', surface: 'U1', given: [], when: 'w', then: ['b'] }],
    decisions: [{ id: 'D1', text: 'd' }], outcomes: [{ id: 'O1', text: 'o', metric: 'm' }], approved: null,
  }));
  if (approve) cli('approve', 'spec', DIR, '--by', 'R1.Q1');
  put(join(root, 'x.txt'), 'x');
  g('add', '-A'); g('commit', '-qm', 'init');
  return { root, g, cli, plan: join(root, DIR, 'plan.json') };
}

test('S1: harness plan direct writes an approved one-item plan that validates, passes gate check plan and has the trunk head as base', () => {
  const f = fixture();
  const r = f.cli('plan', 'direct', DIR, '--by', 'R2.Q1');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const plan = JSON.parse(get(f.plan, 'utf8'));
  assert.equal(r.out.plan, `${DIR}/plan.json`);
  assert.equal(r.out.approved, plan.approved.sha256);
  assert.deepEqual(plan.items, [{
    id: 'W1', deliverable: 'Do the thing.', covers: ['R1', 'R3'], scenarios: ['S1', 'S2'], depends_on: [],
    files: { create: [], modify: [] }, context: { read: [], decisions: ['D1'], outcomes: ['O1'] },
    interfaces: { produces: [], consumes: [] }, tests: [], checks: [{ kind: 'command', run: 'npm test' }], model: 'opus', tier: 'integration',
  }]);
  assert.deepEqual([plan.mode, plan.level, plan.approved.by], ['direct', 'lite', ['R2.Q1']]);
  assert.deepEqual(validate(schema, plan), []);
  assert.equal(f.cli('gate', 'check', 'plan', DIR).code, 0);
  assert.equal(plan.base, f.g('rev-parse', 'main'));
});

test('S8: harness plan direct on a spec with approved null exits 1 and writes no plan.json', () => {
  const f = fixture({ approve: false });
  const r = f.cli('plan', 'direct', DIR, '--by', 'R2.Q1');
  assert.equal(r.code, 1);
  assert.equal(existsSync(f.plan), false);
});
