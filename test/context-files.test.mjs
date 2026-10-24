import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, agents, approve, args } from './support/wf-fixture.mjs';

const requirements = [{ id: 'R1', text: 'W1 exports the constant one.', priority: 'must' }];
const decisions = [{ id: 'D1', text: 'Exports are constants.' }];
const principles = [{ id: 'P1', rule: 'verify rule text', enforced_by: 'verify' }, { id: 'P2', rule: 'review rule text', enforced_by: 'review' }];
const goal = 'W1 exports a constant.';

test('S3: each agent payload names its context file and carries no requirement, decision or principle text; the file holds what the agent got inline', async () => {
  const fx = fixture([['W1']], 'context-files');
  fx.plan.items[0].covers = ['R1'];
  approve(fx, 'harness/specs/s/plan.json', fx.plan);
  approve(fx, 'harness/specs/s/spec.json', { goal: { text: goal }, decisions, requirements });
  approve(fx, 'harness/constitution.json', { ...JSON.parse(readFileSync(join(fx.dir, 'harness/constitution.json'), 'utf8')), principles });
  const issue = { severity: 'Important', file: 'W1.mjs', line: 1, what: 'vague name' };
  let finals = 0;
  const { calls, stub } = agents(fx.dir, {
    implement: (d) => (d.fix_round || d.item.id === 'final' || calls.some((c) => c.type === 'explorer') ? undefined : { status: 'NEEDS_CONTEXT', concerns: ['where is X'], skipped: [] }),
    review: () => ({ issues: [issue] }),
    final: () => (finals++ ? {} : { issues: [issue] }),
  });
  const { result } = await runWorkflow(WF, args(fx, { requirements, goal, decisions, principles }), stub);
  assert.equal(result.status, 'done');
  for (const label of ['implement:W1', 'review:W1', 'W1:refute', 'adjudicate:W1', 'explore:W1', 'final:review', 'final:fix']) {
    const c = calls.find((x) => x.label.startsWith(label));
    assert.ok(c, label);
    assert.equal(c.payload.context, join(fx.dir, `.harness/runs/r1/context/${label.startsWith('final') ? 'final' : 'W1'}.json`), label);
    for (const k of ['item', 'goal', 'decisions', 'requirements', 'outcomes', 'scenarios', 'principles', 'out_of_scope', 'review_focus', 'commands']) assert.equal(k in c.payload, false, `${label} ${k}`);
    for (const text of [requirements[0].text, decisions[0].text, 'review rule text', 'verify rule text']) assert.ok(!c.prompt.includes(text), `${label} ${text}`);
    const file = JSON.parse(readFileSync(c.payload.context, 'utf8'));
    assert.deepEqual([file.goal, file.decisions, file.requirements, file.principles.map((p) => p.id)], [goal, decisions, [{ id: 'R1', text: requirements[0].text }], ['P1', 'P2']], label);
  }
});
