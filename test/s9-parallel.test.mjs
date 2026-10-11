import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runWorkflow } from './support/wf-stub.mjs';

import { BIN, WF, LEVELS, git, CLEAN, fixture as baseFixture, writeItem, agents, approve, args, ledger, memory } from './support/wf-fixture.mjs';
const fixture = (items) => baseFixture(items, 's9');
const lessons = (dir) => readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').flatMap((l) => JSON.parse(l).signals);

test('independent items run in parallel worktrees and merge one at a time', async () => {
  const fx = fixture([['W1'], ['W2'], ['W3', ['W1', 'W2']]]);
  const { dir } = fx;
  // W1 and W2 each wait until both implementers are in flight; a serial scheduler times out here.
  const inFlight = new Set();
  let release;
  const both = new Promise((r) => { release = r; });
  const { log, calls, stub } = agents(dir, {
    implement: async (d) => {
      if (d.item.id === 'W3') return;
      inFlight.add(d.item.id);
      if (inFlight.size === 2) release();
      await Promise.race([both, new Promise((_, no) => setTimeout(() => no(new Error(`${d.item.id} ran alone`)), 20_000))]);
    },
  });

  const { result } = await runWorkflow(WF, args(fx, { max_parallel: 4 }), stub);
  assert.equal(result.status, 'done', result.summary);

  // then 0: W1 and W2 ran at the same time in 2 worktrees.
  assert.deepEqual([...inFlight].sort(), ['W1', 'W2']);
  const begins = log.filter((l) => l.cmd.startsWith('harness begin'));
  const wt = (p) => p.slice(p.indexOf('/.harness/wt/')); // tmpdir may resolve through /private
  assert.deepEqual(begins.slice(0, 2).map((b) => wt(b.out.worktree)).sort(), ['/.harness/wt/s-W1', '/.harness/wt/s-W2']);
  assert.deepEqual(calls.filter((c) => c.type === 'implementer').slice(0, 2).map((c) => wt(c.d.worktree)).sort(), ['/.harness/wt/s-W1', '/.harness/wt/s-W2']);
  // then 1: W3 starts after the W1 and W2 merges passed their checks.
  const at = (cmd) => log.findIndex((l) => l.cmd === cmd || l.cmd.startsWith(`${cmd} `));
  for (const id of ['W1', 'W2']) {
    const m = log[at(`harness merge r1 ${id}`)];
    assert.deepEqual([m.exit, m.out.merged, m.out.checks.every((c) => c.exit === 0)], [0, true, true]);
    assert.ok(at(`harness merge r1 ${id}`) < at('harness begin r1 W3 --from harness/s'));
  }
  // then 2: ledger.jsonl has 1 merge record per item.
  assert.deepEqual(ledger(dir).filter((r) => r.commit).map((r) => r.item).sort(), ['W1', 'W2', 'W3']);
  // then 3: item branches start with harness-wt/.
  assert.deepEqual(begins.map((b) => b.out.branch).sort(), ['harness-wt/s-W1', 'harness-wt/s-W2', 'harness-wt/s-W3']);
  // then 4: each merge reports verify seconds, and lessons.jsonl holds one verify-seconds signal per merge.
  for (const id of ['W1', 'W2', 'W3']) assert.equal(typeof log[at(`harness merge r1 ${id}`)].out.verify.seconds, 'number');
  assert.equal(lessons(dir).filter((s) => s.signal === 'verify-seconds').length, 3);
});

test('a last verify time over merge.verify_max_seconds is skipped and recorded with both times', async () => {
  const fx = fixture([['W1']]);
  const { dir } = fx;
  writeFileSync(join(dir, 'harness/lessons.jsonl'), JSON.stringify({ run: 'old', at: 'x', signals: [{ signal: 'verify-seconds', value: 99, threshold: 60, crossed: false }] }) + '\n');
  const { log, stub } = agents(dir);
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  assert.deepEqual(log.find((l) => l.cmd.startsWith('harness merge r1 W1 ')).out.verify, { skipped: true, measured: 99, max: 60 });
  assert.deepEqual(lessons(dir).filter((s) => s.signal === 'verify-skipped').map((s) => [s.value, s.threshold]), [[99, 60]]);
});
