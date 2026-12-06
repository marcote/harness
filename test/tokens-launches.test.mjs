import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = fileURLToPath(new URL('../baseline/constitution.json', import.meta.url));

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'harness tokens launches '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  put('.harness/runs/r1/ledger.jsonl', JSON.stringify({ id: 'r1-W1', at: '2026-01-02T00:00:00Z', run: 'r1', item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
  put('.harness/runs/r1/git.json', { slug: 's' });
  put('harness/specs/s/plan.json', { items: [{ id: 'W1', deliverable: 'Do one.', covers: ['R1'], depends_on: [], files: { create: ['a'] } }] });
  const agent = (tx, name, agentType, description, output) => {
    put(`${tx}/agent-${name}.meta.json`, { agentType, workflowPhase: 'items', description });
    put(`${tx}/agent-${name}.jsonl`, JSON.stringify({ type: 'assistant', message: { id: `m-${name}`, usage: { output_tokens: output } } }) + '\n');
  };
  const saved = () => JSON.parse(readFileSync(join(dir, '.harness/runs/r1/tokens.json'), 'utf8'));
  return { dir, cli, agent, saved };
}

test('S1: harness tokens with tx1 then tx2 sums both launches: total output 150, implementer 100 and runner 50, 2 launches keyed by absolute dir, last tokens-per-item lesson 150', () => {
  const { dir, cli, agent, saved } = fixture();
  agent('tx1', 'a', 'harness:implementer', 'implement:W1', 100);
  agent('tx2', 'b', 'harness:runner', 'run', 50);
  assert.equal(cli('tokens', 'r1', '--transcripts', join(dir, 'tx1')).code, 0);
  assert.equal(cli('tokens', 'r1', '--transcripts', join(dir, 'tx2')).code, 0);
  const t = saved();
  assert.equal(t.total.output, 150);
  assert.equal(t.by_role.implementer.output, 100);
  assert.equal(t.by_role.runner.output, 50);
  assert.deepEqual(Object.keys(t.launches).sort(), [join(dir, 'tx1'), join(dir, 'tx2')].sort());
  const lessons = readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lessons.at(-1).signals.find((s) => s.signal === 'tokens-per-item').value, 150);
});

test('S2: harness tokens with tx1 twice counts the launch once: total output 100, 1 launch', () => {
  const { dir, cli, agent, saved } = fixture();
  agent('tx1', 'a', 'harness:implementer', 'implement:W1', 100);
  cli('tokens', 'r1', '--transcripts', join(dir, 'tx1'));
  cli('tokens', 'r1', '--transcripts', join(dir, 'tx1'));
  assert.equal(saved().total.output, 100);
  assert.equal(Object.keys(saved().launches).length, 1);
});

test('S3: harness tokens with a missing dir after tx1 keeps source transcripts and total output 100, and lists the dir with a reason under skipped', () => {
  const { dir, cli, agent, saved } = fixture();
  agent('tx1', 'a', 'harness:implementer', 'implement:W1', 100);
  cli('tokens', 'r1', '--transcripts', join(dir, 'tx1'));
  const r = cli('tokens', 'r1', '--transcripts', join(dir, 'nope'));
  assert.equal(r.code, 0);
  const t = saved();
  assert.equal(t.source, 'transcripts');
  assert.equal(t.total.output, 100);
  assert.equal(t.skipped.length, 1);
  assert.equal(t.skipped[0].dir, join(dir, 'nope'));
  assert.ok(t.skipped[0].reason);
});

test('a dir that fails twice has 1 skipped entry, and storing it later as a launch drops that entry', () => {
  const { dir, cli, agent, saved } = fixture();
  agent('tx1', 'a', 'harness:implementer', 'implement:W1', 100);
  cli('tokens', 'r1', '--transcripts', join(dir, 'tx1'));
  cli('tokens', 'r1', '--transcripts', join(dir, 'later'));
  cli('tokens', 'r1', '--transcripts', join(dir, 'later'));
  assert.equal(saved().skipped.length, 1);
  agent('later', 'b', 'harness:runner', 'run', 50);
  cli('tokens', 'r1', '--transcripts', join(dir, 'later'));
  const t = saved();
  assert.equal(t.skipped, undefined);
  assert.equal(t.total.output, 150);
});
