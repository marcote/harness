import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = fileURLToPath(new URL('../baseline/constitution.json', import.meta.url));

test('S5: harness tokens and harness summary of a finished direct run name mode direct in tokens.json, the tokens lesson and a summary line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness direct tokens '));
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' });
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  put('.harness/runs/r1/ledger.jsonl', JSON.stringify({ id: 'r1-W1', at: '2026-01-02T00:00:00Z', run: 'r1', item: 'W1', level: 'full', status: 'DONE', commit: 'abc1234', findings: [] }) + '\n');
  put('.harness/runs/r1/git.json', { slug: 's' });
  put('.harness/runs/r1/mode.json', { mode: 'direct' });
  put('harness/specs/s/plan.json', { items: [{ id: 'W1', deliverable: 'Do one.', covers: ['R1'], depends_on: [], files: { create: ['a'] } }] });
  put('tx/agent-a.meta.json', { agentType: 'harness:implementer', workflowPhase: 'items', description: 'implement:W1' });
  put('tx/agent-a.jsonl', JSON.stringify({ type: 'assistant', message: { id: 'm-a', usage: { output_tokens: 100 } } }) + '\n');

  assert.equal(cli('tokens', 'r1', '--transcripts', join(dir, 'tx')).status, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, '.harness/runs/r1/tokens.json'), 'utf8')).mode, 'direct');
  const lessons = readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lessons.at(-1).mode, 'direct');
  const lines = JSON.parse(cli('summary', 'r1').stdout).summary.split('\n');
  assert.equal(lines[2], 'mode: direct');
});
