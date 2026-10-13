import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runWorkflow } from './support/wf-stub.mjs';
import { BIN, WF, fixture, writeItem, agents, args, ledger } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';

// A run dir whose W1 dir holds a review-0.json without issues.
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
  assert.equal(body.exit, 2);
  assert.equal(body.code, 'USAGE');
  assert.equal(body.file, 'review-0.json');
  assert.match(body.error_id, /^E-/);
  assert.equal(body.fp, fnv(canon(rec)));
  assert.equal(ofp, fnv(canon(body)));
  const m = cli(cwd, 'memory', 'counts', ...sign(['memory', 'counts']));
  assert.equal(m.status, 0);
  assert.equal(m.json.exit, 0);
});

test('S2: a record whose --fp was computed for other arguments and harness nope with a matching --fp both exit 0, with exit 2 and code TRANSCRIPTION, and exit 2 and error unknown command: nope', () => {
  const cwd = project();
  const a = cli(cwd, ...rec, ...sign([...rec, '--fixed', 'x']));
  assert.equal(a.status, 0);
  assert.equal(a.json.exit, 2);
  assert.equal(a.json.code, 'TRANSCRIPTION');
  const b = cli(cwd, 'nope', ...sign(['nope']));
  assert.equal(b.status, 0);
  assert.equal(b.json.exit, 2);
  assert.equal(b.json.error, 'unknown command: nope');
});

test('S3: the same record without --fp exits 2 and prints no exit field', () => {
  const r = cli(project(), ...rec);
  assert.equal(r.status, 2);
  assert.equal('exit' in r.json, false);
});

test('S5: a merge output for W1 re-signed without exit fails W1 with a BLOCKED record citing NOEXIT:merge and the run fails', async () => {
  const fx = fixture([['W1']], 'noexit');
  const { stub } = agents(fx.dir, {
    reply: (stdout, sent) => {
      if (!sent.startsWith('harness merge r1 W1 ')) return stdout;
      const { ofp, exit, ...body } = JSON.parse(stdout);
      return JSON.stringify({ ...body, ofp: fnv(canon(body)) });
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const last = ledger(fx.dir).filter((r) => r.item === 'W1').at(-1);
  assert.equal(last.status, 'BLOCKED');
  assert.match(last.findings.at(-1).text, /NOEXIT:merge/);
  assert.equal(result.status, 'failed');
});

test('S6: a first check body with exit 1 and findings starts a fix round and the item merges', async () => {
  const fx = fixture([['W1']], 'fixround');
  const testFile = (d) => join(d.worktree, 'test/W1.test.mjs');
  const { log, calls, stub } = agents(fx.dir, {
    implement: (d) => {
      if (d.fix_round) writeFileSync(testFile(d), readFileSync(testFile(d), 'utf8').replace(/(\/\/ pad\n)+/, ''));
      else { writeItem(d); writeFileSync(testFile(d), readFileSync(testFile(d), 'utf8') + '// pad\n'.repeat(45)); }
      spawnSync('git', ['commit', '-qam', 'W1: edit'], { cwd: d.worktree });
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  const checks = log.filter((l) => l.cmd.startsWith('harness check r1 W1'));
  assert.equal(checks[0].exit, 1);
  assert.ok(checks[0].out.findings.length);
  assert.ok(calls.some((c) => c.label === 'implement:W1:fix1'));
  assert.equal(result.status, 'done');
});
