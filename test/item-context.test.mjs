import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture as baseFixture, agents, approve, args } from './support/wf-fixture.mjs';

const fixture = (items) => baseFixture(items, 'item-context');
const decisions = [{ id: 'D1', text: 'one' }, { id: 'D2', text: 'two' }, { id: 'D3', text: 'three' }];
const outcomes = [{ id: 'O1', text: 'first' }, { id: 'O2', text: 'second' }];
const out_of_scope = [{ text: 'not this' }, { text: 'nor that' }];
const goal = 'The goal.';
const principles = [{ id: 'P2', rule: 'review rule', enforced_by: 'review', check: 'reviewer' }];

test('S1: at level ultra, W1 with context decisions [D2] and outcomes [O1] and 1 Important finding in round 0 sends decisions [D2] and outcomes [O1], both out_of_scope entries, the goal, the commands and the principles of before to implement:W1, implement:W1:fix1, review:W1 and ponytail:W1', async () => {
  const fx = fixture([['W1']]);
  Object.assign(fx.plan.items[0].context, { decisions: ['D2'], outcomes: ['O1'] });
  approve(fx, 'harness/specs/s/plan.json', fx.plan);
  approve(fx, 'harness/specs/s/spec.json', { goal: { text: goal }, decisions, outcomes, out_of_scope });
  approve(fx, 'harness/constitution.json', { commands: fx.commands, branching: { trunk: 'main' }, run: { max_parallel: 4 }, principles });
  let reviews = 0;
  const { calls, stub } = agents(fx.dir, {
    review: () => (reviews++ ? {} : { issues: [{ severity: 'Important', file: 'W1.mjs', line: 2, what: 'vague' }] }),
  });
  const { result } = await runWorkflow(WF, args(fx, { level: 'ultra', goal, decisions, outcomes, out_of_scope, principles }), stub);
  assert.equal(result.status, 'done');
  for (const label of ['implement:W1', 'implement:W1:fix1', 'review:W1', 'ponytail:W1']) {
    const { d } = calls.find((c) => c.label === label);
    assert.deepEqual(d.decisions, [decisions[1]], label);
    assert.deepEqual(d.outcomes, [outcomes[0]], label);
    assert.deepEqual(d.out_of_scope, out_of_scope, label);
    assert.equal(d.goal, goal, label);
    assert.deepEqual(d.commands, fx.commands, label);
    assert.deepEqual(d.principles, principles, label);
  }
});

test('S2: W1 without context lists gets decisions D1, D2 and outcome O1; W2 with empty lists gets no decision and no outcome', async () => {
  const fx = fixture([['W1'], ['W2']]);
  Object.assign(fx.plan.items[1].context, { decisions: [], outcomes: [] });
  approve(fx, 'harness/specs/s/plan.json', fx.plan);
  approve(fx, 'harness/specs/s/spec.json', { decisions: decisions.slice(0, 2), outcomes: outcomes.slice(0, 1) });
  const { calls, stub } = agents(fx.dir);
  const { result } = await runWorkflow(WF, args(fx, { decisions: decisions.slice(0, 2), outcomes: outcomes.slice(0, 1) }), stub);
  assert.equal(result.status, 'done');
  const w1 = calls.find((c) => c.label === 'implement:W1').d;
  assert.deepEqual([w1.decisions, w1.outcomes], [decisions.slice(0, 2), outcomes.slice(0, 1)]);
  const w2 = calls.find((c) => c.label === 'implement:W2').d;
  assert.deepEqual([w2.decisions, w2.outcomes], [[], []]);
});
