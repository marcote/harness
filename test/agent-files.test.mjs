import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, agents, args, ledger } from './support/wf-fixture.mjs';

test('W1 with a round 0 review issue and a clean round 1 merges with the text in its ledger record and file flags on every record and merge', async () => {
  const fx = fixture([['W1']], 'agent-files');
  let n = 0;
  const { log, stub } = agents(fx.dir, { review: () => (n++ === 0 ? { issues: [{ severity: 'Important', file: 'W1.mjs', line: 2, what: 'export name W1 says nothing' }] } : {}) });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done');
  const recs = ledger(fx.dir).filter((r) => r.item === 'W1');
  assert.ok(recs.some((r) => r.commit));
  assert.ok(recs.some((r) => r.findings.some((f) => f.id === 'W1-r0-1' && f.text === 'W1.mjs:2 export name W1 says nothing')));
  const calls = log.filter((l) => /^harness (record|merge) /.test(l.cmd));
  assert.ok(calls.some((l) => l.cmd.startsWith('harness merge r1 W1 ')));
  for (const l of calls) {
    assert.match(l.cmd, / --level full --status [A-Z_]+ /, l.cmd);
    assert.doesNotMatch(l.cmd, /--outcome/, l.cmd);
  }
  assert.match(calls.find((l) => l.cmd.startsWith('harness merge r1 W1 ') && l.exit === 0).cmd, / --impl impl-0\.json,impl-1\.json --round review-0\.json,refute-0-1\.json --round review-1\.json$/);
});
