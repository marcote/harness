import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = fileURLToPath(new URL('../baseline/constitution.json', import.meta.url));

test('S3: harness tokens records tokens per item with the plan measure sum', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness tokens item '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  put('.harness/runs/r1/ledger.jsonl', ['W1', 'W2', 'final'].map((item) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-02T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', findings: [] })).join('\n') + '\n');
  put('.harness/runs/r1/git.json', { slug: 's' });
  // W1: covers 2, depends_on 1, files 3, sentences 1 = 7. W2: covers 1, files 2, sentences 1 = 4. W10 must not match W1.
  put('harness/specs/s/plan.json', { items: [
    { id: 'W1', deliverable: 'Do one.', covers: ['R1', 'R2'], depends_on: ['W0'], files: { create: ['a'], modify: ['b', 'c'] } },
    { id: 'W2', deliverable: 'Do two.', covers: ['R3'], depends_on: [], files: { create: ['d', 'e'] } },
  ] });
  const agents = [['implement:W1:fix1', 100], ['review:W1', 200], ['record r1 W1', 300], ['implement:W2', 400], ['final:review', 500], ['W10:refute', 600]];
  agents.forEach(([description, output], i) => {
    put(`tx/agent-${i}.meta.json`, { agentType: 'harness:implementer', workflowPhase: 'items', description });
    put(`tx/agent-${i}.jsonl`, JSON.stringify({ type: 'assistant', message: { id: `m${i}`, usage: { output_tokens: output } } }) + '\n');
  });

  const t = cli('tokens', 'r1', '--transcripts', join(dir, 'tx'));
  assert.equal(t.code, 0, JSON.stringify(t.out));
  const saved = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/tokens.json'), 'utf8'));
  assert.deepEqual(saved.by_item, { W1: { tokens: 600, measure: 7 }, W2: { tokens: 400, measure: 4 } });
  assert.equal(saved.by_item.final, undefined);
  assert.deepEqual(saved.total, { input: 0, cache_write: 0, cache_read: 0, output: 2100 });
  assert.deepEqual(saved.by_phase.items, saved.total);
});
