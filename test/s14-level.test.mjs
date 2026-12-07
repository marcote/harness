import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { runWorkflow } from './support/wf-stub.mjs';

import { BIN, WF, LEVELS, git, CLEAN, fixture as baseFixture, writeItem, agents, approve, args, ledger, memory } from './support/wf-fixture.mjs';
const fixture = (items) => baseFixture(items, 's14');

test('level lite lowers effort and rounds and keeps the same audit', async () => {
  // Given: the constitution level is full; the run passes level lite. W1's open findings drop each round (4, 3, 2, 1) but never reach 0.
  let n = 0;
  const review = () => ({ issues: Array.from({ length: Math.max(1, 4 - n++) }, (_, i) => ({ severity: 'Important', file: 'W1.mjs', line: 2 + i, what: 'export name W1 says nothing' })) });
  const lite = fixture([['W1']]);
  const l = agents(lite.dir, { review });
  // The args come from harness args run, as /harness:run passes them: its slim levels pass the workflow's own args-check.
  const printed = JSON.parse(execFileSync(process.execPath, [BIN, 'args', 'run', 's', 'r1', 'lite'], { cwd: lite.dir, encoding: 'utf8' }));
  const { result } = await runWorkflow(WF, printed, l.stub);
  assert.equal(result.status, 'done');

  // then 0: item reviewers run with effort low (the final review at lite is sonnet, agent default effort).
  const reviewers = l.calls.filter((c) => c.label.startsWith('review:'));
  assert.ok(reviewers.length > 1);
  for (const c of reviewers) assert.equal(c.effort, 'low', c.label);
  // then 1: the fix loop stops after 3 rounds, then the breaker rules.
  assert.deepEqual(l.calls.filter((c) => c.type === 'implementer').map((c) => c.label), ['implement:W1', 'implement:W1:fix1', 'implement:W1:fix2', 'implement:W1:fix3']);
  assert.equal(l.calls.filter((c) => c.type === 'adjudicator').length, 1);
  assert.equal(l.calls.some((c) => c.type === 'refuter'), false); // R126: no refuter at lite
  // then 3: ledger.jsonl records level lite.
  assert.deepEqual([...new Set(ledger(lite.dir).map((r) => r.level))], ['lite']);

  // then 2: harness finish audits first and runs the same command and checks as at level full.
  const full = fixture([['W1']]);
  const f = agents(full.dir);
  assert.equal((await runWorkflow(WF, args(full), f.stub)).result.status, 'done');
  const audit = (log) => log.filter((x) => x.cmd.startsWith('harness finish')).map((x) => [x.cmd, x.exit, x.out.audit.scenarios, x.out.audit.problems]);
  assert.deepEqual(audit(l.log), audit(f.log));
  assert.deepEqual(audit(l.log), [['harness finish r1', 0, [{ test: 'test/W1.test.mjs', exit: 0 }], []]]);
});

test('S1: a review with 1 Important finding starts no refuter at full and 1 refuter at ultra', async () => {
  const refuters = async (extra) => {
    const fx = fixture([['W1']]);
    let n = 0;
    const { calls, stub } = agents(fx.dir, { review: () => (n++ === 0 ? { issues: [{ severity: 'Important', file: 'W1.mjs', line: 2, what: 'export name W1 says nothing' }] } : {}) });
    assert.equal((await runWorkflow(WF, args(fx, extra), stub)).result.status, 'done');
    return calls.filter((c) => c.type === 'refuter').map((c) => c.label);
  };
  assert.deepEqual(await refuters({}), []);
  assert.deepEqual(await refuters({ level: 'ultra' }), ['W1:refute']);
});
