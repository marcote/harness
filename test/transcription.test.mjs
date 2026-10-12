import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, agents, args } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';

const run = async (hooks) => {
  const fx = fixture([['W2']], 'transcription');
  const { log, stub } = agents(fx.dir, hooks);
  return { log, ...(await runWorkflow(WF, args(fx), stub)) };
};
const argsChecks = (log) => log.filter((l) => l.cmd.startsWith('harness args-check'));

test('S6: a runner that drops a field is retried with a new runner', async () => {
  const { log, result } = await run({
    review: () => ({ issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what: 'vague name' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'defer: later', why: 'R7', cost_if_wrong: 'a vague name', deviation: false, action: 'defer', add_when: 'A spec renames exports.' })) }),
    runner: (sent, n) => (n === 1 && sent.startsWith('harness merge r1 W2 --outcome ') ? sent.replace(/,"add_when":"[^"]*"/, '') : sent),
  });
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W2 --outcome '));
  assert.deepEqual(merges.map((l) => [l.exit, l.out.code]), [[2, 'TRANSCRIPTION'], [0, undefined]]);
  assert.equal(result.status, 'done', result.summary);
  assert.ok(log.every((l) => /^harness .* --fp [0-9a-f]+$/.test(l.sent)));
});

test('S7: 3 runners that change the command stop the run', async () => {
  const { log, result } = await run({ runner: (sent) => sent.replace('args-check s full', 'args-check s lite') });
  assert.equal(argsChecks(log).length, 3);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /transcription failed/);
});

test('S8: a runner that drops --fp stops the run with no new runner', async () => {
  const { log, result } = await run({ runner: (sent) => sent.replace(/ --fp [0-9a-f]+$/, '') });
  assert.equal(argsChecks(log).length, 1);
  assert.equal('fp' in argsChecks(log)[0].out, false);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /transcription failed/);
});

// Review focus: the runner count holds across mixed failures. The second runner types another command with its own fp.
test('a TRANSCRIPTION error, then another fp, then no fp: a new runner, another new runner, then a stop', async () => {
  const other = ['args-check', 's', 'lite', '--hashes', '{}'];
  const { log, result } = await run({
    runner: (sent, n) => (!sent.startsWith('harness args-check') ? sent
      : n === 1 ? sent.replace('args-check s full', 'args-check s lite')
        : n === 2 ? `harness args-check s lite --hashes '{}' --fp ${fnv(canon(other))}`
          : sent.replace(/ --fp [0-9a-f]+$/, '')),
  });
  assert.deepEqual(argsChecks(log).map((l) => l.out.code ?? l.out.fp ?? 'no fp'), ['TRANSCRIPTION', fnv(canon(other)), 'no fp']);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /transcription failed: .* printed no fp/);
});
