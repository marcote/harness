import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { validate } from "../lib/validate.mjs";
import { WF, fixture, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';

const refusals = (log) => log.filter((l) => l.exit === 2 && l.out.file).map((l) => l.out);

test('S3: a reviewer whose first file has no issues is asked again once and W1 merges', async () => {
  const fx = fixture([['W1']], 'retry');
  const raw = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, cannot_verify: [], outside_fence: [] };
  const { log, calls, stub } = agents(fx.dir, { review: (d) => (d.retry ? {} : { raw }) });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const reviews = calls.filter((c) => c.label === 'review:W1');
  const [refused] = refusals(log);
  assert.equal(refused.file, 'review-0.json');
  assert.deepEqual(reviews.map((c) => c.d.retry), [undefined, { file: 'review-0.json', error_id: refused.error_id }]);
  assert.deepEqual(log.filter((l) => l.cmd.startsWith('harness merge r1 W1')).map((l) => l.exit), [2, 0]);
  assert.equal(result.status, 'done');
  assert.deepEqual(calls.filter((c) => c.label.includes('W1') && c.label !== 'review:W1').map((c) => c.label), ['implement:W1']);
});

test('S4: an implementer file refused twice fails W1 with a BLOCKED record', async () => {
  const fx = fixture([['W1']], 'retry');
  const { log, calls, stub } = agents(fx.dir, {
    implement: (d) => (d.retry || writeItem(d), { status: 'DONE', concerns: [] }),
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(calls.filter((c) => c.label === 'implement:W1').length, 2);
  const refused = refusals(log);
  assert.equal(refused.length, 2);
  const rec = ledger(fx.dir).filter((r) => r.item === 'W1').at(-1);
  assert.equal(rec.status, 'BLOCKED');
  assert.match(rec.findings.at(-1).text, new RegExp(`^run error: ${refused[1].error_id}: merge `));
  assert.equal(result.status, 'failed');
});

test('S1: a reviewer whose first result has no out and writes no file is asked again with NOOUT before any merge runner, and W1 merges with no refusal', async () => {
  const fx = fixture([['W1']], 'retry');
  const { log, calls, stub } = agents(fx.dir, { review: (d) => (d.retry ? {} : { skip: true }) });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const reviews = calls.filter((c) => c.label === 'review:W1');
  assert.deepEqual(reviews.map((c) => c.d.retry), [undefined, { file: 'review-0.json', error_id: 'NOOUT' }]);
  assert.equal(log.findIndex((l) => l.cmd.startsWith('harness merge r1 W1')) > -1, true);
  assert.deepEqual(refusals(log), []);
  assert.equal(result.status, 'done');
});

test('S2: IMPL, REVIEW, FINAL, VERDICTS, RULINGS and EXPLORE each reject a result without out', async () => {
  const schemas = {};
  const NAME = { implementer: 'IMPL', reviewer: 'REVIEW', refuter: 'VERDICTS', adjudicator: 'RULINGS', explorer: 'EXPLORE' };
  const collect = (calls) => calls.filter((c) => c.fn === 'agent' && c.args[1].schema.properties.out).forEach((c) => {
    const o = c.args[1];
    schemas[o.label === 'final:review' ? 'FINAL' : NAME[o.agentType.replace('harness:', '')]] = o.schema;
  });
  const issue = { severity: 'Important', file: 'W1.mjs', line: 1, what: 'x' };
  const a = fixture([['W1']], 'schemas');
  let n = 0;
  const sa = agents(a.dir, {
    implement: (d) => (!d.explorer && !d.fix_round ? { status: 'NEEDS_CONTEXT', concerns: ['where?'], skipped: [] } : undefined),
    review: () => (n++ === 0 ? { issues: [issue] } : {}),
  });
  collect((await runWorkflow(WF, args(a), sa.stub)).calls);
  const b = fixture([['W1']], 'schemas');
  const sb = agents(b.dir, { implement: () => ({ status: 'BLOCKED', concerns: ['stuck'], skipped: [] }) });
  collect((await runWorkflow(WF, args(b), sb.stub)).calls);
  assert.deepEqual(Object.keys(schemas).sort(), ['EXPLORE', 'FINAL', 'IMPL', 'REVIEW', 'RULINGS', 'VERDICTS']);
  const body = { status: 'DONE', findings: [], minor: [], verdicts: 0, rulings: [{ id: 'a', action: 'accept' }], facts: 0, missing: 0 };
  for (const [name, schema] of Object.entries(schemas)) {
    const v = Object.fromEntries(Object.keys(schema.properties).filter((k) => k !== 'out' && k in body).map((k) => [k, body[k]]));
    assert.deepEqual(validate(schema, { ...v, out: 'f.json' }), [], name);
    assert.deepEqual(validate(schema, v).map((e) => e.message), ['missing required property out'], name);
  }
});
