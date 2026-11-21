import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderReport } from '../lib/render.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'goal-summary-'));
  const spec = join(root, 'harness/specs/s'), run = join(root, '.harness/runs/r1');
  for (const d of [spec, run, join(root, 'harness/memory')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ branching: { trunk: 'main' } }));
  const q = (id, auto) => ({ id, q: `question ${id}`, answer: `answer ${id}`, ...(auto && { auto: true }) });
  writeFileSync(join(spec, 'intent.json'), JSON.stringify({ dictation: 'd', rounds: [{ n: 1, phase: 'spec', questions: [q('R1.Q1', true), q('R1.Q2', true), q('R1.Q3')] }] }));
  writeFileSync(join(run, 'git.json'), JSON.stringify({ spec: 'harness/s', slug: 's', base: 'a'.repeat(40), plan: 'b'.repeat(64), fences: [{ item: 'W2', added: ['lib/x.mjs'], by: 'R1.Q2' }] }));
  writeFileSync(join(run, 'ledger.jsonl'), JSON.stringify({ id: 'r1-W1', at: '2026-01-01T00:00:00Z', run: 'r1', item: 'W1', level: 'full', status: 'DONE', commit: 'abc1234' }) + '\n');
  writeFileSync(join(root, 'harness/memory/deviation-aaaa1111.json'), JSON.stringify({ id: 'deviation-aaaa1111', kind: 'deviation', status: 'open', text: 'the plan names a wrong file', files: [], origin: { by: 'W1', run: 'r1' }, spec: { id: 's', ref: 'R1' }, auto_amendment: true }));
  return { root, run };
}

test('S7: harness summary lists the 2 auto answer ids, the auto fence amendment and the deviation entry of a goal run', () => {
  const { root } = fixture();
  const r = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  const lines = JSON.parse(r.stdout).summary.split('\n');
  assert.ok(lines.includes('auto answers: R1.Q1, R1.Q2'), lines.join('\n'));
  assert.ok(lines.includes('auto fence amendments: W2 +lib/x.mjs by R1.Q2'), lines.join('\n'));
  assert.ok(lines.includes('deviations: deviation-aaaa1111 (R1, auto amendment)'), lines.join('\n'));
});

test('S3: a goal run whose last final record has a review stop and that delivered.json names reads \'run r1 (full): done\' with no stop text', () => {
  const { root, run } = fixture();
  const spec = join(root, 'harness/specs/s');
  writeFileSync(join(spec, 'delivered.json'), JSON.stringify({ run: 'r1', head: 'c'.repeat(40) }));
  writeFileSync(join(run, 'ledger.jsonl'), JSON.stringify({ id: 'r1-final', at: '2026-01-01T00:00:00Z', run: 'r1', item: 'final', level: 'full', status: 'DONE', stop: { class: 'review', why: 'final review found a problem' } }) + '\n');
  const r = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  const lines = JSON.parse(r.stdout).summary.split('\n');
  assert.equal(lines[0], 'run r1 (full): done', lines.join('\n'));
});

test('renderReport lists the auto answers and fence amendments of the run and marks an auto amendment deviation', () => {
  const { root, run } = fixture();
  renderReport(run);
  const html = readFileSync(join(run, 'report.html'), 'utf8');
  const section = (h) => html.split(`<h2>${h}</h2>`)[1].split('<h2>')[0];
  const goal = section('Auto decisions');
  for (const s of ['R1.Q1', 'question R1.Q2', 'answer R1.Q2', 'lib/x.mjs']) assert.ok(goal.includes(s), s);
  assert.ok(!goal.includes('R1.Q3'));
  const dev = section('Deviations');
  assert.ok(dev.includes('auto amendment</th>') && dev.includes('<td>yes</td>'));
});

test('S3: harness summary and the run report of a run without goal mode list the auto fence amendment of W2 with test/x.test.mjs and its why under Auto decisions', () => {
  const { root, run } = fixture();
  writeFileSync(join(run, 'git.json'), JSON.stringify({ spec: 'harness/s', slug: 's', base: 'a'.repeat(40), plan: 'b'.repeat(64), fences: [{ item: 'W2', added: ['test/x.test.mjs'], by: 'R1.Q2', why: 'needs test/x.test.mjs' }] }));
  const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8' });
  const s = cli('summary', 'r1');
  assert.ok(JSON.parse(s.stdout).summary.split('\n').includes('auto fence amendments: W2 +test/x.test.mjs by R1.Q2 (why: needs test/x.test.mjs)'), s.stdout);
  const r = cli('render', 'report', '.harness/runs/r1');
  assert.equal(r.status, 0, r.stdout);
  const section = readFileSync(join(run, 'report.html'), 'utf8').split('<h2>Auto decisions</h2>')[1].split('<h2>')[0];
  for (const t of ['W2', 'test/x.test.mjs', 'needs test/x.test.mjs']) assert.ok(section.includes(t), t);
});
