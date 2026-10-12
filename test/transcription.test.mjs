import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture as baseFixture, agents, args } from './support/wf-fixture.mjs';
const fixture = (items) => baseFixture(items, 'transcription');

test('a runner that drops a field is retried with a new runner (S6)', async () => {
  const fx = fixture([['W2']]);
  const issue = { severity: 'Important', file: 'W2.mjs', line: 2, what: 'export name W2 says nothing' };
  const { log, stub } = agents(fx.dir, {
    review: () => ({ issues: [issue] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'defer: rename later', why: 'R7', cost_if_wrong: 'a vague name', deviation: false, action: 'defer', add_when: 'A spec renames exports.' })) }),
    runner: (sent, attempt) => (attempt === 1 && sent.startsWith('harness merge r1 W2 --outcome ') ? sent.replace(/,"add_when":"[^"]*"/, '') : sent),
  });

  const { result } = await runWorkflow(WF, args(fx), stub);

  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W2 --outcome '));
  assert.deepEqual(merges.map((l) => [l.exit, l.out.code]), [[2, 'TRANSCRIPTION'], [0, undefined]]);
  assert.equal(result.status, 'done', result.summary);
  assert.ok(log.length > 2 && log.every((l) => /^harness .* --fp [0-9a-f]+$/.test(l.sent)));
});

test('3 runners that change the command stop the run (S7)', async () => {
  const fx = fixture([['W2']]);
  const { log, stub } = agents(fx.dir, { runner: (sent) => sent.replace('args-check s full', 'args-check s lite') });

  const { result } = await runWorkflow(WF, args(fx), stub);

  assert.equal(log.filter((l) => l.cmd.startsWith('harness args-check')).length, 3);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /transcription failed/);
});

test('a runner that drops --fp stops the run with no new runner (S8)', async () => {
  const fx = fixture([['W2']]);
  const { log, stub } = agents(fx.dir, { runner: (sent) => sent.replace(/ --fp [0-9a-f]+$/, '') });

  const { result } = await runWorkflow(WF, args(fx), stub);

  const checks = log.filter((l) => l.cmd.startsWith('harness args-check'));
  assert.equal(checks.length, 1);
  assert.equal('fp' in checks[0].out, false);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /transcription failed/);
});
