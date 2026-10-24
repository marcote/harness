import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S11: lint and coverage read idea rounds', () => {
  const root = mkdtempSync(join(tmpdir(), 'idea lint '));
  const dir = join(root, 'harness/specs/demo');
  mkdirSync(dir, { recursive: true });
  const h = (...a) => spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8' });
  const w = (f, x) => writeFileSync(join(root, f), typeof x === 'string' ? x : JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', profile: 'code' });
  assert.equal(h('intent', 'init', dir, '--dictation', 'Validate the input.').status, 0);
  assert.equal(h('intent', 'append', dir, '--phase', 'idea', '--kind', 'assumption', '--q', 'What can go wrong?', '--answer', 'Risk: approvals need identity. Signal: a second author commits.', '--destination', 'accept').status, 0);
  w('pass.json', { challenges: [{ kind: 'cheaper', challenge: 'c1', evidence: [{ file: 'lib/a.mjs', lines: '1-5' }], question: 'q1?', recommended: 'r1' }] });
  const pass = h('intent', 'append', dir, '--phase', 'idea', '--kind', 'challenge', '--pass-file', 'pass.json');
  assert.deepEqual(JSON.parse(pass.stdout), { ids: ['R2.Q1'] });
  w('harness/specs/demo/spec.json', {
    id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } },
    assumptions: [{ id: 'A1', text: 'One user.', risk: 'Approvals need identity.', signal: 'A second author commits.', source: { answer: 'R1.Q1' } }],
    requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } }],
  });

  const lint = h('lint', 'spec', dir);
  assert.ok(lint.status <= 1, lint.stderr);
  const out = JSON.parse(lint.stdout);
  assert.deepEqual(JSON.stringify(out).match(/uncited sentence in R1\.Q1/), null);
  assert.deepEqual(JSON.stringify(out).match(/R2\.Q1|\/assumptions\/0\/source/), null);

  const cov = h('coverage', 'uncited', dir);
  assert.equal(cov.status, 0, cov.stderr);
  assert.deepEqual(JSON.stringify(JSON.parse(cov.stdout)).match(/R1\.Q1/), null);

  const args = h('args', 'spec-check', 'demo');
  assert.equal(args.status, 0, args.stderr);
  assert.deepEqual(JSON.parse(args.stdout).uncited, []);
});
