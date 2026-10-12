import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';

// The error ids the CLI printed for a refused file, in order.
const refusals = (log) => log.filter((l) => l.exit === 2 && l.out.file).map((l) => l.out);

test('S3: a reviewer whose first file has no issues is asked again once and W1 merges', async () => {
  const fx = fixture([['W1']], 'retry');
  const { log, calls, stub } = agents(fx.dir, {
    review: (d) => (d.retry ? {} : { raw: { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, cannot_verify: [], outside_fence: [] } }),
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const reviews = calls.filter((c) => c.label === 'review:W1');
  const [refused] = refusals(log);
  assert.equal(reviews.length, 2);
  assert.equal(reviews[0].d.retry, undefined);
  assert.equal(refused.file, 'review-0.json');
  assert.deepEqual(reviews[1].d.retry, { file: 'review-0.json', error_id: refused.error_id });
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W1'));
  assert.deepEqual(merges.map((l) => l.exit), [2, 0]);
  assert.equal(merges[1].out.merged, true);
  assert.ok(ledger(fx.dir).find((r) => r.item === 'W1').commit);
  assert.equal(result.status, 'done');
  const w1 = calls.filter((c) => c.label.endsWith(':W1') && c.label !== 'review:W1');
  assert.deepEqual(w1.map((c) => c.label), ['implement:W1']);
});

test('S4: an implementer file refused twice fails W1 with a BLOCKED record', async () => {
  const fx = fixture([['W1']], 'retry');
  const { log, calls, stub } = agents(fx.dir, {
    implement: (d) => {
      if (!d.retry) writeItem(d);
      return { status: 'DONE', concerns: [] };
    },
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
