import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, git, fixture as baseFixture, agents, writeItem, args, ledger, memory } from './support/wf-fixture.mjs';

test('S8: a resumed final phase does not triage the backlog or final-origin minors again', async () => {
  const fx = baseFixture([['W1']], 'final-backlog');
  const { dir } = fx;
  const minor = (what) => ({ severity: 'Minor', file: 'W1.mjs', line: 1, what });
  let trunk = false;
  const first = agents(dir, {
    // Trunk moves once the item is done, so finish conflicts and the fixer leaves it, which fails the final.
    implement: (d) => {
      if (d.item.id === 'final' || trunk) return;
      trunk = true;
      writeFileSync(join(dir, 'W1.mjs'), 'export const W1 = 2;\n');
      git(dir, 'add', 'W1.mjs');
      git(dir, 'commit', '-qm', 'trunk moved');
    },
    review: () => ({ issues: [minor('W1 wording')] }),
    final: (d) => ({ issues: [minor('final wording')], minor: d.minor.map(({ id }) => ({ id, to: 'backlog' })) }),
  });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'failed');
  const m1 = memory(dir).find((e) => e.kind === 'minor' && e.origin.item === 'W1').id;
  // then 0: the first final record passed --backlog with M1.
  assert.deepEqual(first.log.find((l) => l.cmd.startsWith('harness record r1 final') && l.cmd.includes('--round')).cmd.match(/--backlog (\S+)/)[1], m1);
  assert.deepEqual(ledger(dir).find((r) => r.item === 'final' && r.backlog).backlog, [m1]);

  // then 1: the second final reviewer prompt lists neither M1 nor the final-origin minor entry.
  const second = agents(dir);
  await runWorkflow(WF, args(fx, { done: ['W1'] }), second.stub);
  assert.deepEqual(second.calls.find((c) => c.label === 'final:review').d.minor, []);
});

test('a skipped entry sent to backlog is accepted by record --backlog and not triaged again on resume', async () => {
  const fx = baseFixture([['W1']], 'final-skipped-backlog');
  const { dir } = fx;
  let trunk = false;
  const first = agents(dir, {
    // Trunk moves once the item is done, so finish conflicts and the fixer leaves it, which fails the final.
    implement: (d) => {
      if (d.item.id === 'final') return;
      if (trunk) return;
      trunk = true;
      writeItem(d);
      writeFileSync(join(dir, 'W1.mjs'), 'export const W1 = 2;\n');
      git(dir, 'add', 'W1.mjs');
      git(dir, 'commit', '-qm', 'trunk moved');
      return { status: 'DONE', concerns: [], skipped: [{ what: 'left out X', add_when: 'X is needed' }] };
    },
    final: (d) => ({ issues: [], minor: d.minor.map(({ id }) => ({ id, to: 'backlog' })) }),
  });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'failed');
  const entry = memory(dir).find((e) => e.kind === 'skipped');
  assert.deepEqual(ledger(dir).find((r) => r.item === 'final' && r.backlog).backlog, [entry.id]);

  const second = agents(dir);
  await runWorkflow(WF, args(fx, { done: ['W1'] }), second.stub);
  assert.deepEqual(second.calls.find((c) => c.label === 'final:review').d.minor, []);
});

test('resume: a final-origin minor left open by a failed final wave goes to the resumed final fix wave without triage and is closed', async () => {
  const fx = baseFixture([['W1']], 'final-resume');
  const first = agents(fx.dir, {
    implement: (d) => (d.item.id === 'final' ? { status: 'BLOCKED', concerns: [], skipped: [] } : undefined),
    final: () => ({ issues: [{ severity: 'Minor', file: 'W1.mjs', line: 1, what: 'final wording' }], minor: [] }),
  });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'failed');
  const entry = memory(fx.dir).find((e) => e.kind === 'minor' && e.origin.item === 'final');
  assert.equal(entry.status, 'open');

  const second = agents(fx.dir);
  assert.equal((await runWorkflow(WF, args(fx, { done: ['W1'] }), second.stub)).result.status, 'done');
  assert.deepEqual(second.calls.find((c) => c.label === 'final:review').d.minor, []);
  assert.ok(second.calls.find((c) => c.label === 'final:fix').d.minor.some((m) => m.id === entry.id));
  assert.equal(memory(fx.dir).find((e) => e.id === entry.id).status, 'done');
});

test('S1: a final review Minor is fixed in a minor-tier final fix wave and its minor entry is closed', async () => {
  const fx = baseFixture([['W1']], 'final-minor-fix');
  const a = agents(fx.dir, { final: () => ({ issues: [{ severity: 'Minor', file: 'W1.mjs', line: 1, what: 'final wording' }], minor: [] }) });
  assert.equal((await runWorkflow(WF, args(fx), a.stub)).result.status, 'done');
  const call = a.calls.find((c) => c.label === 'final:fix');
  // then 0: the wave runs with tier minor (sonnet at level full) and gets the final-origin minor entry.
  assert.equal(call.model, 'sonnet');
  const entry = memory(fx.dir).find((e) => e.kind === 'minor' && e.origin.item === 'final');
  assert.deepEqual(call.d.minor.map((m) => m.id), [entry.id]);
  // then 1: that entry is done.
  assert.equal(entry.status, 'done');
});

test('S4: the final wave closes a skipped entry filed by W1 that the final reviewer triages to fix', async () => {
  const fx = baseFixture([['W1']], 'final-skipped-fix');
  const a = agents(fx.dir, {
    implement: (d) => {
      if (d.item.id !== 'W1') return;
      writeItem(d);
      return { status: 'DONE', concerns: [], skipped: [{ what: 'left out X', add_when: 'X is needed' }] };
    },
    final: (d) => ({ issues: [], minor: d.minor.map(({ id }) => ({ id, to: 'fix' })) }),
  });
  assert.equal((await runWorkflow(WF, args(fx), a.stub)).result.status, 'done');
  const entry = memory(fx.dir).find((e) => e.kind === 'skipped');
  assert.deepEqual(a.calls.find((c) => c.label === 'final:fix').d.minor.map((m) => m.id), [entry.id]);
  assert.equal(entry.status, 'done');
});

test('S3: the final reviewer rules concern X resolved and gives Y no verdict, so X is done and Y stays open', async () => {
  const fx = baseFixture([['W1']], 'final-concerns');
  const a = agents(fx.dir, {
    implement: (d) => {
      if (d.item.id !== 'W1') return;
      writeItem(d);
      return { status: 'DONE_WITH_CONCERNS', concerns: ['concern X', 'concern Y'], skipped: [] };
    },
    final: (d) => ({ issues: [], concerns: [{ id: d.concerns.find((c) => memory(fx.dir).find((e) => e.id === c.id).text === 'concern X').id, verdict: 'resolved' }, { id: 'concern-notsent', verdict: 'resolved' }] }),
  });
  assert.equal((await runWorkflow(WF, args(fx), a.stub)).result.status, 'done');
  const [x, y] = ['concern X', 'concern Y'].map((t) => memory(fx.dir).find((e) => e.kind === 'concern' && e.text === t));
  assert.equal(x.status, 'done');
  assert.equal(y.status, 'open');
});
