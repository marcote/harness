import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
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

test('a plan approved for an earlier version of the spec fails the plan gate after an amendment (J1)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s8 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  const specFile = join(dir, 'harness/specs/s/spec.json'), planFile = join(dir, 'harness/specs/s/plan.json');
  writeFileSync(specFile, JSON.stringify({ id: 's', goal: 'g', decisions: [], requirements: [], approved: null }));
  const v1 = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1').out.approved;
  writeFileSync(planFile, JSON.stringify({ spec: { id: 's', sha256: v1 }, items: [], approved: null }));
  cli('approve', 'plan', 'harness/specs/s', '--by', 'R2.Q1');
  assert.equal(cli('gate', 'check', 'plan', 'harness/specs/s').code, 0);

  // When: the spec is amended and approved again; plan.json is untouched.
  const spec = JSON.parse(readFileSync(specFile, 'utf8'));
  spec.goal = 'amended';
  writeFileSync(specFile, JSON.stringify(spec));
  const v2 = cli('approve', 'spec', 'harness/specs/s', '--by', 'R3.Q1').out.approved;

  const r = cli('gate', 'check', 'plan', 'harness/specs/s');
  assert.deepEqual([r.code, r.out.code, r.out.data], [1, 'SPEC_CHANGED', { spec: v2, plan: v1 }]);
});

test('gate 2 gives the spec decisions and later entries the plan fence, so the next spec finds them by file (J7)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s8 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/specs/s/spec.json'), JSON.stringify({ id: 's', goal: 'g', approved: null,
    decisions: [{ id: 'D1', text: 'stats prints JSON.', source: { answer: 'R1.Q1' } }],
    requirements: [{ id: 'R1', text: 'Sort by column.', priority: 'later', add_when: 'A user asks.' }] }));
  const v1 = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1');
  assert.equal(v1.code, 0, JSON.stringify(v1.out));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ spec: { id: 's', sha256: v1.out.approved }, approved: null,
    items: [{ id: 'W1', files: { create: ['src/stats.mjs'], modify: ['src/cli.mjs'] }, tests: [{ path: 'test/stats.test.mjs' }] }] }));
  const p = cli('approve', 'plan', 'harness/specs/s', '--by', 'R2.Q1');
  assert.equal(p.out.filed.length, 2, JSON.stringify(p.out));
  const m = cli('memory', 'match', 'src/cli.mjs').out;
  assert.deepEqual(m.decisions.map((e) => e.spec.ref), ['D1']);
  assert.deepEqual(m.open.filter((e) => e.kind === 'later').map((e) => e.spec.ref), ['R1']);
});

test('approve writes the spec last: a failed memory write leaves it unapproved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s8 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  // A read-only memory dir: reading works, the first memory write fails.
  mkdirSync(join(dir, 'harness/memory'));
  chmodSync(join(dir, 'harness/memory'), 0o500);
  writeFileSync(join(dir, 'harness/specs/s/spec.json'), JSON.stringify({ id: 's', goal: 'g', decisions: [], approved: null, requirements: [{ id: 'R1', text: 't', priority: 'later', add_when: 'w' }] }));
  assert.notEqual(cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1').code, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, 'harness/specs/s/spec.json'), 'utf8')).approved, null);
});
