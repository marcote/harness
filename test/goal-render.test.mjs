import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S2: approve spec passes with an auto round id and spec.html marks only the auto source', () => {
  const root = mkdtempSync(join(tmpdir(), 'goal-render-'));
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'harness/memory'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ version: 1 }));
  const q = (id, auto) => ({ id, q: 'q', answer: 'a', ...(auto && { auto: true }) });
  writeFileSync(join(dir, 'intent.json'), JSON.stringify({ dictation: 'd', rounds: [
    { n: 1, phase: 'spec', questions: [q('R1.Q1', true)] },
    { n: 2, phase: 'spec', questions: [q('R2.Q1')] },
    { n: 3, phase: 'spec', questions: [q('R3.Q1', true)] }] }));
  writeFileSync(join(dir, 'spec.json'), JSON.stringify({ id: 's', goal: { text: 'G' }, requirements: [
    { id: 'R1', area: 'cli', priority: 'must', text: 'first', source: { answer: 'R1.Q1' } },
    { id: 'R2', area: 'cli', priority: 'must', text: 'second', source: { answer: 'R2.Q1' } }] }));
  const h = (...a) => spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8' });
  const ap = h('approve', 'spec', 'harness/specs/s', '--by', 'R3.Q1');
  assert.equal(ap.status, 0, ap.stdout + ap.stderr);
  const r = h('render', 'spec', 'harness/specs/s');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const html = readFileSync(join(dir, 'spec.html'), 'utf8');
  const row = (t) => html.split('<tr>').find((x) => x.includes(`>${t}<`));
  assert.match(row('first'), /class="pill">auto</);
  assert.doesNotMatch(row('second'), /pill/);
});
