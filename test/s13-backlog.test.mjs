import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const cli = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, json: JSON.parse(r.stdout) };
};

test('an out-of-fence finding becomes an observation entry that the next spec sees', () => {
  const root = mkdtempSync(join(tmpdir(), 's13-'));
  spawnSync('git', ['init', '-q'], { cwd: root });
  const what = 'Rounding drops the last cent when a refund splits across 3 invoices.';
  const outcome = {
    level: 'full', status: 'DONE',
    findings: [],
    outside_fence: [{ file: 'src/billing.ts', what }],
  };

  // When: harness record W2 runs with the W2 reviewer output.
  const rec = cli(root, 'record', 'r1', 'W2', '--outcome', JSON.stringify(outcome));
  assert.equal(rec.status, 0, JSON.stringify(rec.json));

  // Then 0: harness/memory has 1 observation entry with files src/billing.ts.
  const dir = join(root, 'harness/memory');
  const entries = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const obs = entries.filter((e) => e.kind === 'observation');
  assert.equal(obs.length, 1);
  assert.deepEqual(obs[0].files, ['src/billing.ts']);
  assert.equal(obs[0].status, 'open');
  const ledger = readFileSync(join(root, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n');
  assert.equal(ledger.length, 1);
  assert.deepEqual(JSON.parse(ledger[0]).memory, [obs[0].id]);

  // Then 1: a spec with a fact in src/billing.ts lists the entry in round 1 (harness memory match).
  const m = cli(root, 'memory', 'match', 'src/billing.ts');
  assert.equal(m.status, 0);
  assert.deepEqual(m.json.open.map((e) => e.id), [obs[0].id]);

  // Then 2: /spec <id> uses the entry text as dictation (harness memory show).
  const s = cli(root, 'memory', 'show', obs[0].id);
  assert.equal(s.status, 0);
  assert.equal(s.json.dictation, what);
});
