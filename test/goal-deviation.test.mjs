// R12, D3: in goal mode a deviation ruling gets 2 extra fix rounds toward its requirement; still open, it merges as an auto amendment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, agents, approve, args, ledger, memory } from './support/wf-fixture.mjs';

const requirements = [{ id: 'R1', text: 'W1 exports a descriptive name.' }];
async function deviate(goal_mode, ref = 'R1') {
  const fx = fixture([['W1']], 'goal-dev');
  fx.plan.items[0].covers = ['R1'];
  approve(fx, 'harness/specs/s/plan.json', fx.plan);
  approve(fx, 'harness/specs/s/spec.json', { requirements });
  const a = agents(fx.dir, {
    review: () => ({ issues: [{ severity: 'Important', file: 'W1.mjs', line: 2, what: 'export name W1 says nothing' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'accept the name W1', why: 'R1 asks for a descriptive name', cost_if_wrong: 'a vague name', deviation: true, ...(ref && { ref }), action: 'accept' })) }),
  });
  await runWorkflow(WF, args(fx, { requirements, goal_mode }), a.stub);
  const after = a.calls.slice(a.calls.findIndex((c) => c.type === 'adjudicator') + 1);
  return { fx, a, after, dev: memory(fx.dir).filter((e) => e.kind === 'deviation') };
}

test('S8: a deviation ruling gets 2 extra fix rounds toward its requirement in goal mode and merges as an auto amendment; without goal mode it merges at once', async () => {
  // then 0: in goal mode 2 more fix rounds with a finding toward R1, then the adjudicator rules again.
  const goal = await deviate(true);
  const extra = goal.after.filter((c) => c.type === 'implementer');
  assert.equal(extra.length, 2);
  for (const c of extra) assert.deepEqual(c.d.toward.map((t) => t.requirement), ['R1']);
  assert.equal(goal.a.calls.filter((c) => c.type === 'adjudicator').length, 2);
  // then 1: the deviation still open merges W1, and its entry is marked as an auto amendment.
  assert.ok(ledger(goal.fx.dir).some((r) => r.item === 'W1' && r.commit));
  assert.ok(goal.dev.length >= 1);
  for (const e of goal.dev) assert.equal(e.auto_amendment, true);

  // then 2: without goal mode the breaker merges at once, with no extra round and no auto amendment.
  const plain = await deviate(false);
  assert.equal(plain.a.calls.filter((c) => c.type === 'adjudicator').length, 1);
  assert.equal(plain.after.some((c) => c.type === 'implementer'), false);
  assert.ok(plain.dev.length >= 1);
  for (const e of plain.dev) assert.equal(e.auto_amendment, undefined);
});

test('S8: a goal-mode deviation ruling without ref merges the item with no extra fix round', async () => {
  const r = await deviate(true, null);
  assert.equal(r.a.calls.filter((c) => c.type === 'adjudicator').length, 1);
  assert.equal(r.after.some((c) => c.type === 'implementer'), false);
  assert.ok(ledger(r.fx.dir).some((x) => x.item === 'W1' && x.commit));
});
