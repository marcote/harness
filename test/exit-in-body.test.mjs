import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runWorkflow } from './support/wf-stub.mjs';
import { BIN, WF, fixture, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';
import { validate } from '../lib/validate.mjs';
const project = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'exit-'));
  mkdirSync(join(cwd, '.harness/runs/r1/W1'), { recursive: true });
  writeFileSync(join(cwd, '.harness/runs/r1/W1/review-0.json'), JSON.stringify({ concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, cannot_verify: [], outside_fence: [] }));
  return cwd;
};
const rec = ['record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json'];
const cli = (cwd, ...a) => {
  const r = spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8', cwd });
  return { status: r.status, json: JSON.parse(r.stdout) };
};
const sign = (a) => ['--fp', fnv(canon(a))];

test('S1: record of a review-0.json without issues with a matching --fp exits 0 with exit 2, code USAGE, file, error_id and fp signed by ofp; memory counts with --fp exits 0 with exit 0', () => {
  const cwd = project();
  const r = cli(cwd, ...rec, ...sign(rec));
  assert.equal(r.status, 0);
  const { ofp, ...body } = r.json;
  assert.deepEqual([body.exit, body.code, body.file, body.fp, ofp], [2, 'USAGE', 'review-0.json', fnv(canon(rec)), fnv(canon(body))]);
  assert.match(body.error_id, /^E-/);
  const m = cli(cwd, 'memory', 'counts', ...sign(['memory', 'counts']));
  assert.deepEqual([m.status, m.json.exit], [0, 0]);
});

test('S2: a record whose --fp was computed for other arguments and harness nope with a matching --fp both exit 0, with exit 2 and code TRANSCRIPTION, and exit 2 and error unknown command: nope', () => {
  const a = cli(project(), ...rec, ...sign([...rec, '--fixed', 'x']));
  const b = cli(project(), 'nope', ...sign(['nope']));
  assert.deepEqual([a.status, a.json.exit, a.json.code], [0, 2, 'TRANSCRIPTION']);
  assert.deepEqual([b.status, b.json.exit, b.json.error], [0, 2, 'unknown command: nope']);
});

test('S3: the same record without --fp exits 2 and prints no exit field', () => {
  const r = cli(project(), ...rec);
  assert.deepEqual([r.status, 'exit' in r.json], [2, false]);
});

test('S5: a merge output for W1 re-signed without exit fails W1 with a BLOCKED record citing NOEXIT:merge and the run fails', async () => {
  const fx = fixture([['W1']], 'noexit');
  const { stub } = agents(fx.dir, { reply: (stdout, sent) => {
    if (!sent.startsWith('harness merge r1 W1 ')) return stdout;
    const { ofp, exit, ...body } = JSON.parse(stdout);
    return JSON.stringify({ ...body, ofp: fnv(canon(body)) });
  } });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const last = ledger(fx.dir).filter((r) => r.item === 'W1').at(-1);
  assert.deepEqual([last.status, /NOEXIT:merge/.test(last.findings.at(-1).text)], ['BLOCKED', true]);
  assert.equal(result.status, 'failed');
});

test('S6: a first check body with exit 1 and findings starts a fix round and the item merges', async () => {
  const fx = fixture([['W1']], 'fixround');
  const tf = (d) => join(d.worktree, 'test/W1.test.mjs');
  const { log, calls, stub } = agents(fx.dir, {
    implement: (d) => {
      if (!d.fix_round) writeItem(d);
      const t = readFileSync(tf(d), 'utf8');
      writeFileSync(tf(d), d.fix_round ? t.replace(/(\/\/ pad\n)+/, '') : t + '// pad\n'.repeat(45));
      spawnSync('git', ['commit', '-qam', 'W1: edit'], { cwd: d.worktree });
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const checks = log.filter((l) => l.cmd.startsWith('harness check r1 W1'));
  assert.equal(checks[0].exit, 1);
  assert.ok(checks[0].out.findings.length && calls.some((c) => c.label === 'implement:W1:fix1'));
  assert.equal(result.status, 'done');
});

test('S4: a reviewer whose first W1 file is missing gets retry after a merge body with exit 2 and file review-0.json, W1 merges, and every runner result validates against runner.schema.json with no exit', async () => {
  const fx = fixture([['W1']], 'retry-body');
  const { log, calls, stub } = agents(fx.dir, { review: (d) => (d.retry ? {} : { raw: {} }) });
  const results = [];
  const wrapped = { ...stub, agent: async (p, o) => { const r = await stub.agent(p, o); if (o.agentType === 'harness:runner') results.push(r); return r; } };
  const { result } = await runWorkflow(WF, args(fx), wrapped);
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W1'));
  assert.deepEqual([merges[0].exit, merges[0].out.file, JSON.parse(merges[0].stdout).exit], [2, 'review-0.json', 2]);
  assert.deepEqual(calls.filter((c) => c.label === 'review:W1').map((c) => c.d.retry?.file), [undefined, 'review-0.json']);
  assert.equal(result.status, 'done');
  const schema = JSON.parse(readFileSync(new URL('../schemas/agents/runner.schema.json', import.meta.url), 'utf8'));
  assert.ok(results.length > 0);
  for (const r of results) assert.deepEqual([validate(schema, r), 'exit' in r], [[], false]);
});
