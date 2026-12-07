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
  const schemas = new Set();
  const issue = { severity: 'Important', file: 'W1.mjs', line: 1, what: 'x' };
  const run = async (hooks, level) => {
    const fx = fixture([['W1']], 'schemas');
    const { calls } = await runWorkflow(WF, args(fx, { level }), agents(fx.dir, hooks).stub);
    calls.filter((c) => c.fn === 'agent' && c.args[1].schema.properties.out).forEach((c) => schemas.add(JSON.stringify(c.args[1].schema)));
  };
  let n = 0;
  await run({ implement: (d) => (!d.explorer && !d.fix_round ? { status: 'NEEDS_CONTEXT', concerns: ['where?'], skipped: [] } : undefined), review: () => (n++ === 0 ? { issues: [issue] } : {}) }, 'ultra');
  await run({ implement: () => ({ status: 'BLOCKED', concerns: ['stuck'], skipped: [] }) });
  assert.equal(schemas.size, 6);
  for (const s of schemas) assert.ok(validate(JSON.parse(s), {}).some((e) => e.message === 'missing required property out'));
});
