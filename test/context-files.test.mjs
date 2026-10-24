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
    // The first implementer asks for context (explorer); the review never converges (adjudicator); the final review finds one issue (final fix wave).
    implement: (d) => (d.fix_round || d.item.id === 'final' || calls.some((c) => c.type === 'explorer') ? undefined : { status: 'NEEDS_CONTEXT', concerns: ['where is X'], skipped: [] }),
    review: () => ({ issues: [issue] }),
    final: () => (finals++ ? {} : { issues: [issue] }),
  });
  const { result } = await runWorkflow(WF, args(fx, { requirements, goal, decisions, principles }), stub);
  assert.equal(result.status, 'done');
  const labels = { implement: 'implement:W1', reviewer: 'review:W1', refuter: 'W1:refute', adjudicator: 'adjudicate:W1', explorer: 'explore:W1', finalReviewer: 'final:review', finalFix: 'final:fix' };
  for (const label of Object.values(labels)) {
    const c = calls.find((x) => x.label === label || x.label.startsWith(label));
    assert.ok(c, label);
    // then 0: the payload names the file and holds no spec text.
    assert.equal(c.payload.context, join(fx.dir, `.harness/runs/r1/context/${label.endsWith('final:review') || label === 'final:fix' ? 'final' : 'W1'}.json`), label);
    for (const k of ['item', 'goal', 'decisions', 'requirements', 'outcomes', 'scenarios', 'principles', 'out_of_scope', 'review_focus', 'commands']) assert.equal(k in c.payload, false, `${label} ${k}`);
    for (const text of [requirements[0].text, decisions[0].text, 'review rule text', 'verify rule text']) assert.ok(!c.prompt.includes(text), `${label} ${text}`);
    // then 1: the file holds the spec text the agent got inline before.
    const file = JSON.parse(readFileSync(c.payload.context, 'utf8'));
    assert.equal(file.goal, goal, label);
    assert.deepEqual(file.decisions, decisions, label);
    assert.deepEqual(file.requirements, [{ id: 'R1', text: requirements[0].text }], label);
    assert.deepEqual(file.principles.map((p) => p.id), ['P1', 'P2'], label);
  }
});
