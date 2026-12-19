import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BIN, fixture } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';

const cli = (cwd, a, extra = []) => {
  const r = spawnSync(process.execPath, [BIN, ...a, ...extra], { encoding: 'utf8', cwd });
  return { status: r.status, stdout: r.stdout, json: JSON.parse(r.stdout) };
};
const sign = (a) => ['--fp', fnv(canon(a))];
const begun = () => {
  const { dir } = fixture([['W1']]);
  assert.equal(cli(dir, ['begin', 'r1', 'W1', '--from', 'harness/s']).status, 0);
  return dir;
};
const records = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n');
const blocked = ['record', 'r1', 'W1', '--level', 'full', '--status', 'BLOCKED', '--error', 'x'];
const bad = ['record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'nope.json'];

test('S3: the same harness record with the same --call and --fp replays its line byte for byte, a failed record replays its exit, and a call without --call runs again', () => {
  const dir = begun();
  const a = cli(dir, blocked, [...sign(blocked), '--call', 'r1.1.1']);
  const b = cli(dir, blocked, [...sign(blocked), '--call', 'r1.1.1']);
  assert.equal(b.stdout, a.stdout);
  assert.equal(a.json.code, undefined);
  assert.equal(records(dir).length, 1);
  cli(dir, blocked, sign(blocked));
  assert.equal(records(dir).length, 2);
  const f1 = cli(dir, bad, [...sign(bad), '--call', 'r1.1.2']);
  const f2 = cli(dir, bad, [...sign(bad), '--call', 'r1.1.2']);
  assert.deepEqual([f2.stdout, f2.json.exit], [f1.stdout, 2]);
});

test('--replay prints the stored line of the call and never runs the command; with no stored line it prints NOREPLAY and writes nothing', () => {
  const dir = begun();
  const a = cli(dir, blocked, [...sign(blocked), '--call', 'r1.1.4']);
  const again = cli(dir, blocked, ['--replay', ...sign(blocked), '--call', 'r1.1.4']);
  assert.equal(again.stdout, a.stdout);
  assert.equal(records(dir).length, 1);
  const none = cli(dir, blocked, ['--replay', ...sign(blocked), '--call', 'r1.1.5']);
  assert.deepEqual([none.status, none.json.code, none.json.exit], [0, 'NOREPLAY', 1]);
  assert.equal(records(dir).length, 1);
  assert.equal(cli(dir, blocked, [...sign(blocked), '--call', 'r1.1.5']).json.exit, 0);
});

test('a TRANSCRIPTION refusal with --call stores nothing, so the right command with the same call id runs and writes its ledger record', () => {
  const dir = begun();
  const refused = cli(dir, blocked, [...sign([...blocked, '--x', 'y']), '--call', 'r1.1.3']);
  assert.equal(refused.json.code, 'TRANSCRIPTION');
  cli(dir, blocked, [...sign(blocked), '--call', 'r1.1.3']);
  assert.equal(records(dir).length, 1);
  const badId = cli(dir, blocked, [...sign(blocked), '--call', '../x']);
  assert.deepEqual([badId.status, badId.json.exit, badId.json.fp], [0, 2, sign(blocked)[1]]);
});

test('debt-b3c501b2: begin drops the stored call lines of a delivered or an abandoned run and keeps those of its own run and of a run still going', () => {
  const dir = begun();
  const put = (f, o) => { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), JSON.stringify(o)); };
  for (const r of ['r0', 'r1', 'r3', 'r4']) put(`.harness/calls/${r}.1.1.json`, {});
  put('.harness/runs/r0/git.json', { slug: 's' });
  put('harness/specs/s/delivered.json', { run: 'r0' });
  put('.harness/runs/r3/abandoned.json', {});
  put('.harness/runs/r4/git.json', { slug: 's' });
  spawnSync('git', ['add', '-A'], { cwd: dir });
  spawnSync('git', ['commit', '-qm', 'delivered'], { cwd: dir });
  assert.equal(cli(dir, ['begin', 'r1', 'W1', '--from', 'harness/s']).status, 0);
  assert.deepEqual(readdirSync(join(dir, '.harness/calls')).sort(), ['r1.1.1.json', 'r4.1.1.json']);
});
