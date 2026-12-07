// R7, R8: a goal run stops for review on final before harness finish; an approved resume finishes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, git, fixture, agents, args, ledger } from './support/wf-fixture.mjs';

test('S5: a goal run stops for review on final before harness finish and leaves the trunk head; without goal mode it finishes', async () => {
  const goal = fixture([['W1']], 'goal');
  const before = git(goal.dir, 'rev-parse', 'main');
  const a = agents(goal.dir);
  const { result } = await runWorkflow(WF, args(goal, { goal_mode: true }), a.stub);
  assert.equal(result.status, 'stop');
  assert.deepEqual(result.stop, { item: 'final', class: 'review' });
  assert.equal(git(goal.dir, 'rev-parse', 'main'), before);
  assert.deepEqual(ledger(goal.dir).filter((r) => r.item === 'final').at(-1).stop, { class: 'review', why: 'goal mode: the final gate approves or reverts the run before harness finish' });
  assert.equal(a.log.some((l) => l.cmd.startsWith('harness finish')), false);
  // then 2: the same run without goal mode finishes and moves the trunk.
  const plain = fixture([['W1']], 'goal');
  const start = git(plain.dir, 'rev-parse', 'main');
  const b = agents(plain.dir);
  const done = await runWorkflow(WF, args(plain, { goal_mode: false }), b.stub);
  assert.equal(done.result.status, 'done');
  assert.notEqual(git(plain.dir, 'rev-parse', 'main'), start);
  const finish = b.log.find((l) => l.cmd === 'harness finish r1');
  assert.equal(finish.exit, 0);
  assert.equal(git(plain.dir, 'rev-parse', 'main'), finish.out.head);
});

test('a goal run resumed with a resolution on its review stop skips the final review and finishes', async () => {
  const fx = fixture([['W1']], 'goal');
  const before = git(fx.dir, 'rev-parse', 'main');
  await runWorkflow(WF, args(fx, { goal_mode: true }), agents(fx.dir).stub);
  // As run skill step 4 builds them: done from the commit records, prior the last record of each item, the approve answer on final.
  const recs = ledger(fx.dir);
  const prior = [...new Set(recs.map((r) => r.item))].map((id) => recs.filter((r) => r.item === id).at(-1)).map(({ item, concerns, rulings, stop, findings }) => ({ item, concerns, rulings, stop, findings }));
  prior.find((r) => r.item === 'final').resolution = { id: 'P1.Q1', text: 'approve' };
  const second = agents(fx.dir);
  const { result } = await runWorkflow(WF, args(fx, { goal_mode: true, done: recs.filter((r) => r.commit).map((r) => r.item), prior }), second.stub);
  assert.equal(result.status, 'done');
  assert.equal(second.calls.some((c) => c.label === 'final:review'), false);
  assert.notEqual(git(fx.dir, 'rev-parse', 'main'), before);
  const finish = second.log.find((l) => l.cmd === 'harness finish r1');
  assert.equal(finish.exit, 0);
  assert.equal(git(fx.dir, 'rev-parse', 'main'), finish.out.head);
});

test('record --stop and --mode exit 2 on a bad value or the wrong item', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
  const dir = mkdtempSync(join(tmpdir(), 'harness usage '));
  for (const extra of [['W1', '--stop', 'review'], ['final', '--stop', 'other'], ['final', '--mode', 'other']]) {
    const r = spawnSync(process.execPath, [bin, 'record', 'r1', extra[0], '--status', 'DONE', ...extra.slice(1)], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 2, r.stdout + r.stderr);
  }
});
