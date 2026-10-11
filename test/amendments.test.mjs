// R23: an amendment names a principle; approve applies it to the constitution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintSpec } from '../lib/lint-spec.mjs';
import { renderSpec } from '../lib/render.mjs';
import { validate } from '../lib/validate.mjs';
import { readJson } from '../lib/io.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('L9 fails an amendment with an unknown principle; approve applies a valid amendment and raises the constitution version', () => {
  const root = mkdtempSync(join(tmpdir(), 'amend '));
  const rel = 'harness/specs/demo', dir = join(root, rel);
  mkdirSync(dir, { recursive: true });
  const cfile = join(root, 'harness', 'constitution.json');
  const readC = () => JSON.parse(readFileSync(cfile, 'utf8'));
  writeFileSync(cfile, JSON.stringify({ version: 3, principles: [{ id: 'P1', rule: 'Stdlib only.', enforced_by: 'review', check: 'reviewer' }] }));
  const src = { quote: 'q' };
  const spec = (principle, cite) => ({
    id: 'demo', profile: 'code', goal: { text: 'g', source: src }, decisions: [], assumptions: [], out_of_scope: [], scenarios: [],
    amendments: [{ id: 'M1', principle, change: 'One dependency is allowed.', source: src }],
    requirements: [{ id: 'R1', area: 'a', text: 'The CLI parses flags.', source: src, priority: 'must', amendment: cite }], approved: null,
  });
  const write = (s) => writeFileSync(join(dir, 'spec.json'), JSON.stringify(s));
  const l9 = () => lintSpec(dir).failures.filter((f) => f.rule === 'L9').map((f) => f.pointer);

  write(spec('P9', 'M1'));
  assert.deepEqual(l9(), ['/amendments/0/principle']);
  write(spec('P1', 'M7'));
  assert.deepEqual(l9(), ['/requirements/0/amendment']);
  // Unknown principle: approve refuses and leaves the constitution alone.
  write(spec('P9', 'M1'));
  const refused = spawnSync(process.execPath, [BIN, 'approve', 'spec', rel, '--by', 'R1.Q1'], { cwd: root, encoding: 'utf8' });
  assert.equal(refused.status, 1);
  assert.equal(readC().version, 3);

  write(spec('P1', 'M1'));
  assert.deepEqual(l9(), []);
  assert.match(readFileSync(renderSpec(dir), 'utf8'), /This spec breaks P1/);
  const ok = spawnSync(process.execPath, [BIN, 'approve', 'spec', rel, '--by', 'R1.Q1'], { cwd: root, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const c = readC();
  assert.equal(c.version, 4);
  assert.equal(c.principles[0].rule, 'One dependency is allowed.');
  assert.deepEqual(c.changelog.map((x) => [x.amendment, x.spec]), [['M1', 'demo']]);
  assert.ok(c.changelog[0].at);
  // The amended constitution still passes its own schema (changelog is part of it).
  assert.deepEqual(validate(readJson(new URL('../schemas/constitution.schema.json', import.meta.url)), c).filter((e) => e.pointer.startsWith('/changelog')), []);
});
