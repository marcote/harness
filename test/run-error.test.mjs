import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { runWorkflow } from './support/wf-stub.mjs';
import { WF, fixture, git, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';

test('an implementer that commits then throws, then a begin that fails on a dirty root, are recorded by id and the commit survives', async () => {
  const fx = fixture([['W1']], 'run-error'), { dir } = fx, prior = () => ledger(dir).slice(-1);
  await runWorkflow(WF, args(fx), agents(dir, { implement: (d) => { writeItem(d); throw new Error('crash'); } }).stub);
  assert.equal(ledger(dir).at(-1).findings.at(-1).text, 'run error: AGENT:W1');
  const odd = `${dir}/it's "é".txt`; writeFileSync(odd, 'x\n');
  const second = agents(dir);
  await runWorkflow(WF, args(fx, { prior: prior() }), second.stub);
  const begin = second.log.find((l) => l.cmd.startsWith('harness begin')).out, id = begin.error_id;
  assert.deepEqual(Object.keys(begin).filter((k) => !/^o?fp$/.test(k)).sort(), ['code', 'command', 'error_id']);
  assert.match(readFileSync(`${dir}/.harness/runs/r1/errors.jsonl`, 'utf8').split('\n').find((l) => l.includes(id)), /it's/);
  assert.equal(ledger(dir).at(-1).findings.at(-1).id, id);
  assert.equal(second.log.some((l) => l.cmd.includes('é')), false);
  rmSync(odd);
  const { result } = await runWorkflow(WF, args(fx, { prior: prior() }), agents(dir, { implement: (d) => (d.fix_round ? undefined : { status: 'DONE', concerns: [], skipped: [] }) }).stub);
  assert.deepEqual([result.status, git(dir, 'show', 'main:W1.mjs').includes('W1')], ['done', true]);
});

test('S7: test/run-error.test.mjs holds no empty statement', () => {
  assert.doesNotMatch(readFileSync(new URL(import.meta.url), 'utf8'), /;{2}/);
});
