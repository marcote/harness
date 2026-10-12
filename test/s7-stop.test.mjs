import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { runWorkflow } from './support/wf-stub.mjs';

import { BIN, WF, LEVELS, git, CLEAN, fixture as baseFixture, writeItem, agents, approve, args, ledger, memory } from './support/wf-fixture.mjs';
const fixture = (items) => baseFixture(items, 's7');

test('an irreversible stop ends the run, runs retro and resumes at W3', async () => {
  const fx = fixture([['W1'], ['W2'], ['W3', ['W1', 'W2']]]);
  const { dir } = fx;
  const stop = { class: 'irreversible', why: 'W3 drops column users.email' };
  const first = agents(dir, { implement: (d) => (d.item.id === 'W3' ? { status: 'BLOCKED', concerns: [], skipped: [], stop } : undefined) });

  const { result } = await runWorkflow(WF, args(fx), first.stub);

  // then 0: the workflow ends; ledger.jsonl marks W1 and W2 complete with their merge commit.
  assert.equal(result.status, 'stop');
  assert.deepEqual(result.stop, { item: 'W3', class: 'irreversible' });
  const recs = ledger(dir);
  assert.deepEqual(recs.filter((r) => r.commit).map((r) => r.item).sort(), ['W1', 'W2']);
  assert.deepEqual(recs.find((r) => r.item === 'W3').stop, stop);
  assert.equal(first.log.some((l) => /^harness (audit|finish)/.test(l.cmd)), false);
  // then 1: the final message names class irreversible.
  assert.match(JSON.parse(execFileSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' })).summary.split('\n')[0], /stop class irreversible at W3/);
  // then 3: the retro phase runs after the stop and renders the report (1 runner, smoke 3).
  const last = first.log.at(-1);
  assert.deepEqual([last.cmd.split(' --')[0], last.exit], ['harness retro r1', 0]);
  assert.match(last.out.report, /\.harness\/runs\/r1\/report\.html$/);
  // The report names the stop, so a later session sees why the run halted.
  const report = () => readFileSync(join(dir, '.harness/runs/r1/report.html'), 'utf8');
  assert.match(report(), /Stopped at W3: irreversible\. W3 drops column users\.email/);
  // W18: lessons.jsonl is JSON lines; merge lessons come first, the retro lesson is last.
  assert.equal(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).run).at(-1), 'r1');

  // The user resolves the stop. W3's worktree and branch stay: harness begin replaces them, since W3 stopped (no run error).
  // then 2: the next /run in the same session starts at W3; done comes from the ledger merge records.
  const second = agents(dir);
  // D13: prior holds the last record of every item, as run skill step 4 builds it; W3 reruns knowing why it stopped.
  const prior = [...new Set(recs.map((r) => r.item))].map((id) => recs.filter((r) => r.item === id).at(-1)).map(({ item, concerns, rulings, stop, findings }) => ({ item, concerns, rulings, stop, findings }));
  // J4: the user allowed the stop at resume; W3 gets that answer as its resolution.
  const resolution = { id: 'R9.Q1', text: 'Drop users.email: it is a copy of auth.email.' };
  prior.find((r) => r.item === 'W3').resolution = resolution;
  const again = await runWorkflow(WF, args(fx, { done: recs.filter((r) => r.commit).map((r) => r.item), prior }), second.stub);
  assert.equal(again.result.status, 'done');
  assert.deepEqual(second.calls.find((c) => c.label === 'implement:W3').d.previous_attempt.stop, stop);
  assert.deepEqual(second.calls.find((c) => c.label === 'implement:W3').d.previous_attempt.resolution, resolution);
  assert.equal(second.calls.find((c) => c.label === 'implement:W3').d.from_items.length, 2);
  assert.equal(second.log.find((l) => l.cmd.startsWith('harness begin')).cmd, 'harness begin r1 W3 --from harness/s');
  assert.deepEqual(second.calls.filter((c) => c.type === 'implementer').map((c) => c.d.item.id), ['W3']);
  // W3's last record has no stop, so the report no longer shows one.
  assert.doesNotMatch(report(), /Stopped at/);
});

test('a resumed run starts from the ledger: rulings reach the report and dependent items, Minor findings reach the final triage (C6)', async () => {
  const fx = fixture([['W1'], ['W2', ['W1']]]);
  const { dir } = fx;
  const stop = { class: 'irreversible', why: 'W2 drops column users.email' };
  // Session 1: W1 merges through the breaker with a ruling, a concern and a Minor finding; W2 stops.
  const first = agents(dir, {
    implement: (d) => {
      if (d.item.id === 'W2') return { status: 'BLOCKED', concerns: [], skipped: [], stop };
      if (!d.fix_round) { writeItem(d); return { status: 'DONE', concerns: ['W1 concern'], skipped: [] }; }
      return undefined;
    },
    review: () => ({ issues: [{ severity: 'Important', file: 'W1.mjs', line: 1, what: 'vague name' }, { severity: 'Minor', file: 'W1.mjs', line: 1, what: 'W1 wording' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'keep W1', why: 'session 1 ruling', cost_if_wrong: 'a vague name', deviation: false })) }),
  });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'stop');
  git(dir, 'worktree', 'remove', '--force', join(dir, '.harness/wt/s-W2'));
  git(dir, 'branch', '-D', 'harness-wt/s-W2');

  // Session 2: done and prior come from the ledger, as run skill step 4 builds them.
  const recs = ledger(dir);
  const done = recs.filter((r) => r.commit).map((r) => r.item);
  const prior = done.map((id) => {
    const r = recs.filter((x) => x.item === id).at(-1);
    return { item: r.item, concerns: r.concerns, rulings: r.rulings, findings: r.findings.filter((f) => f.severity === 'Minor') };
  });
  const second = agents(dir);
  const again = await runWorkflow(WF, args(fx, { done, prior }), second.stub);
  assert.equal(again.result.status, 'done');
  const w1 = second.calls.find((c) => c.label === 'implement:W2').d.from_items.find((x) => x.id === 'W1');
  assert.deepEqual(w1.concerns, ['W1 concern']);
  assert.equal(w1.rulings[0].why, 'session 1 ruling');
  assert.ok(second.calls.find((c) => c.label === 'final:review').d.minor.some((m) => /W1 wording/.test(readFileSync(m.file, 'utf8'))));
  assert.ok(readFileSync(join(dir, '.harness/runs/r1/report.html'), 'utf8').split('<h2>Rulings</h2>')[1].includes('session 1 ruling'));
});

// Smoke 3 fusion: retro renders the report. A retro that throws still leaves a report, rendered by its own runner.
test('a failed retro still renders the report', async () => {
  const fx = fixture([['W1']]);
  mkdirSync(join(fx.dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(fx.dir, '.harness/runs/r1/corrections.json'), '{"not": "an array"}');
  const l = agents(fx.dir);
  const { result } = await runWorkflow(WF, args(fx), l.stub);
  assert.equal(result.status, 'done');
  assert.ok(result.retro.error, JSON.stringify(result.retro));
  assert.equal(l.log.at(-1).cmd, 'harness render report .harness/runs/r1');
  assert.ok(existsSync(join(fx.dir, '.harness/runs/r1/report.html')));
});

// Run trainer-report W6: the item was done when its merge failed on a run error, and the resume redid the whole item.
test('an item whose merge failed on a run error resumes from its branch: begin keeps its commits', async () => {
  const fx = fixture([['W2']]);
  const { dir } = fx;
  const first = agents(dir, { runner: (sent) => (sent.startsWith('harness merge r1 W2 ') ? sent.replace('--status DONE', '--status BLOCKED') : sent) });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'failed');
  const recs = ledger(dir);
  assert.equal(recs.some((r) => r.commit), false);
  assert.match(recs.at(-1).findings[0].text, /^run error: TRANSCRIPTION:merge/);

  // Session 2: the implementer commits nothing, so W2.mjs on trunk can only come from the kept branch.
  const second = agents(dir, { implement: (d) => (d.fix_round ? undefined : { status: 'DONE', concerns: [], skipped: [] }) });
  const prior = [recs.at(-1)].map(({ item, concerns, rulings, stop, findings }) => ({ item, concerns, rulings, stop, findings }));
  const again = await runWorkflow(WF, args(fx, { prior }), second.stub);
  assert.equal(again.result.status, 'done');
  assert.equal(second.calls.find((c) => c.label === 'implement:W2').d.kept, 1);
  assert.equal(git(dir, 'show', 'main:W2.mjs').includes('export const W2 = 1;'), true);
});

test('a 0.2.3 ledger resumes: W2 gets previous_attempt with the old finding texts and merges with a commit record', async () => {
  const fx = fixture([['W1'], ['W2', ['W1']]]);
  const { dir } = fx;
  const stop = { class: 'irreversible', why: 'W2 drops a column' };
  await runWorkflow(WF, args(fx), agents(dir, { implement: (d) => (d.item.id === 'W2' ? { status: 'BLOCKED', concerns: [], skipped: [], stop } : undefined) }).stub);
  // The 0.2.3 shape: W1 merged with a commit; W2's last record holds findings with text and no ids, and no skipped.
  const w1 = ledger(dir).find((r) => r.item === 'W1' && r.commit);
  const old = [{ severity: 'Important', text: 'W2.mjs:2 "old" finding — text' }, { severity: 'Minor', text: 'W2.mjs:1 old wording' }];
  const w2 = { id: 'r1-W2-0000beef', at: w1.at, run: 'r1', item: 'W2', level: 'full', status: 'DONE', findings: old, concerns: [] };
  writeFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), [{ ...w1, skipped: undefined }, w2].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const printed = JSON.parse(execFileSync(process.execPath, [BIN, 'args', 'run', 's', 'r1'], { cwd: dir, encoding: 'utf8' }));
  const second = agents(dir);
  assert.equal((await runWorkflow(WF, printed, second.stub)).result.status, 'done');
  assert.deepEqual(second.calls.find((c) => c.label === 'implement:W2').d.previous_attempt.findings, old);
  assert.ok(ledger(dir).some((r) => r.item === 'W2' && r.commit));
});
