import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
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
  assert.deepEqual(calls.filter((c) => c.label.endsWith(':W1') && c.label !== 'review:W1').map((c) => c.label), ['implement:W1']);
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
