// R6: a direct run takes W1 through begin, implement, check and merge with no item review, then the final phase as today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, git, fixture, writeItem, agents, args } from './support/wf-fixture.mjs';

const REVIEWERS = ['reviewer', 'refuter'];
const itemReview = (calls) => calls.filter((c) => REVIEWERS.includes(c.type) && !c.label.startsWith('final:'));

test('S3: a direct run takes W1 through implement, check and merge with no reviewer or refuter, then the final review and finish; in goal mode it stops at the final gate', async () => {
  const fx = fixture([['W1']], 's16', 'direct');
  const a = agents(fx.dir);
  const { result } = await runWorkflow(WF, args(fx), a.stub);
  assert.equal(result.status, 'done', JSON.stringify(result));
  // then 0: implement, check and merge, with no item reviewer, ponytail reviewer or refuter.
  assert.deepEqual(a.calls.filter((c) => c.d.item?.id === 'W1').map((c) => c.type), ['implementer']);
  assert.deepEqual(itemReview(a.calls), []);
  assert.equal(a.log.find((l) => l.cmd.startsWith('harness check r1 W1 ')).exit, 0);
  assert.equal(a.log.find((l) => l.cmd.startsWith('harness merge r1 W1 ')).exit, 0);
  // then 1: the final review and finish run.
  assert.ok(a.calls.some((c) => c.label === 'final:review'));
  const finish = a.log.find((l) => l.cmd === 'harness finish r1');
  assert.equal(finish.exit, 0, JSON.stringify(finish.out));
  assert.equal(git(fx.dir, 'rev-parse', 'main'), finish.out.head);
  // then 2: in goal mode the run stops at the final gate.
  const goal = fixture([['W1']], 's16', 'direct');
  const g = agents(goal.dir);
  const stop = await runWorkflow(WF, args(goal, { goal_mode: true }), g.stub);
  assert.equal(stop.result.status, 'stop');
  assert.deepEqual(stop.result.stop, { item: 'final', class: 'review' });
  assert.deepEqual(itemReview(g.calls), []);
});

test('a direct W1 whose first check fails merges after 1 fix round with no reviewer and no empty --round', async () => {
  const fx = fixture([['W1']], 's16', 'direct');
  const a = agents(fx.dir, {
    implement: (d) => {
      writeItem(d);
      // Round 0 commits a failing test; fix round 1 commits the passing one writeItem wrote.
      if (d.fix_round) return;
      writeFileSync(join(d.worktree, 'test/W1.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('W1', () => assert.equal(1, 2));\n");
      git(d.worktree, 'commit', '-qam', 'W1: failing test');
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), a.stub);
  assert.equal(result.status, 'done', JSON.stringify(result));
  assert.deepEqual(a.calls.filter((c) => c.type === 'implementer').map((c) => c.d.fix_round), [undefined, 1]);
  assert.deepEqual(a.log.filter((l) => l.cmd.startsWith('harness check r1 W1 ')).map((l) => l.exit), [1, 0]);
  const merges = a.log.filter((l) => l.cmd.startsWith('harness merge r1 W1 '));
  assert.deepEqual(merges.map((l) => l.exit), [1, 0]);
  // The merge after round 1 names no stale check.json as the current round.
  assert.equal(merges[1].cmd.includes('--round'), false);
  assert.deepEqual(itemReview(a.calls), []);
  assert.equal(JSON.stringify(result).includes('UNSAFE'), false);
});
