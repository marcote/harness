import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('a spec changed after approval blocks the plan gate', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s8 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  const specFile = join(dir, 'harness/specs/s/spec.json');
  writeFileSync(specFile, JSON.stringify({ id: 's', goal: 'g', decisions: [], requirements: [], approved: null }));

  assert.equal(cli('gate', 'check', 'spec', 'harness/specs/s').out.code, 'UNAPPROVED');
  const ok = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1');
  assert.equal(ok.code, 0, JSON.stringify(ok.out));
  assert.equal(cli('gate', 'check', 'spec', 'harness/specs/s').code, 0);

  const spec = JSON.parse(readFileSync(specFile, 'utf8'));
  spec.goal = 'changed';
  writeFileSync(specFile, JSON.stringify(spec, null, 2) + '\n');

  // then[0]: the gate refuses, so /plan writes no plan.json. then[1]: output shows both hashes.
  const r = cli('gate', 'check', 'spec', 'harness/specs/s');
  assert.equal(r.code, 1);
  assert.equal(r.out.code, 'CHANGED');
  assert.equal(r.out.data.approved, ok.out.approved);
  assert.match(r.out.data.current, /^[0-9a-f]{64}$/);
  assert.notEqual(r.out.data.current, r.out.data.approved);
  assert.ok(!existsSync(join(dir, 'harness/specs/s/plan.json')));
});
