import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, git, fixture, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';

const priorOf = (dir) => ledger(dir).filter((r) => r.item === 'W1').slice(-1).map(({ item, concerns, rulings, stop, findings }) => ({ item, concerns, rulings, stop, findings }));

test('an implementer that commits then throws, then a begin that fails on a dirty root, are recorded by id and the commit survives', async () => {
  const fx = fixture([['W1']], 'run-error');
  const { dir } = fx;
  // Session 1: the implementer commits and then throws.
  const first = agents(dir, { implement: (d) => { writeItem(d); throw new Error('the model crashed: it\'s "é"'); } });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'failed');
  assert.equal(ledger(dir).at(-1).findings[0].text, 'run error: AGENT:W1');

  // Session 2: a resume whose begin fails on the untracked root file.
  const odd = join(dir, 'it\'s "é".txt');
  writeFileSync(odd, 'x\n');
  const second = agents(dir);
  const { result } = await runWorkflow(WF, args(fx, { prior: priorOf(dir) }), second.stub);
  assert.equal(result.status, 'failed');
  // then 1: begin prints only code, command and error_id; errors.jsonl holds the message under that id.
  const begin = second.log.find((l) => l.cmd.startsWith('harness begin'));
  assert.deepEqual(Object.keys(begin.out).filter((k) => !['fp', 'ofp'].includes(k)).sort(), ['code', 'command', 'error_id']);
  const errors = readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const e = errors.find((x) => x.id === begin.out.error_id);
  assert.match(e.error, /it's/);
  // then 2: the run error record cites the id and no runner command holds the message.
  const rec = ledger(dir).at(-1);
  assert.equal(rec.findings.at(-1).id, begin.out.error_id);
  assert.match(rec.findings.at(-1).text, new RegExp(`^run error: ${begin.out.error_id}`));
  const rc = second.log.find((l) => l.cmd.startsWith('harness record'));
  assert.match(rc.cmd, new RegExp(`--status BLOCKED --error ${begin.out.error_id}$`));
  assert.equal(second.log.some((l) => l.cmd.includes('é')), false);

  // then 3: a later resume without the file keeps the item's commit.
  rmSync(odd);
  const third = agents(dir, { implement: (d) => (d.fix_round ? undefined : { status: 'DONE', concerns: [], skipped: [] }) });
  const again = await runWorkflow(WF, args(fx, { prior: priorOf(dir) }), third.stub);
  assert.equal(again.result.status, 'done', JSON.stringify(again.result.retro));
  assert.equal(git(dir, 'show', 'main:W1.mjs').includes('W1'), true);
});
