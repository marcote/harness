// S4: the coverage critics read check/coverage.json by path and n.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from './support/wf-stub.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const WF = fileURLToPath(new URL('../workflows/spec-check.mjs', import.meta.url));
const SENTENCES = [{ from: 'dictation', sentence: 'Hola a todos.' }, { from: 'dictation', sentence: 'Y que guarde un historial.' }];

test('S4: the coverage critics read check/coverage.json by path and n, labels keep {from, sentence, label} and unlabeled names n', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spec check args '));
  mkdirSync(join(root, 'harness/specs/demo'), { recursive: true });
  const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', profile: 'code' });
  w('harness/specs/demo/intent.json', { dictation: 'Validate the input. Hola a todos. Y que guarde un historial.', rounds: [] });
  w('harness/specs/demo/spec.json', {
    id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } }, out_of_scope: [{ text: 'A GUI.' }],
    requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } }],
  });
  const a = JSON.parse(spawnSync(process.execPath, [BIN, 'args', 'spec-check', 'demo'], { cwd: root, encoding: 'utf8' }).stdout);
  assert.deepEqual(JSON.parse(readFileSync(a.coverage, 'utf8')), {
    uncited: SENTENCES, requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must' }], out_of_scope: ['A GUI.'],
  });
  assert.equal(a.coverage, join(realpathSync(root), '.harness/specs/demo/check/coverage.json'));
  assert.deepEqual(a.uncited, [{ n: 1, from: 'dictation' }, { n: 2, from: 'dictation' }]);
  assert.equal(a.out_of_scope, undefined);
  const critic = async (prompt, o) => {
    if (o.agentType === 'harness:fidelity-judge') return { id: 'R1', refuted: false, why: 'ok' };
    const { path, n } = JSON.parse(prompt.slice(prompt.indexOf('\n') + 1));
    return n === 3 ? null : { sentence: JSON.parse(readFileSync(path, 'utf8')).uncited[n - 1].sentence, label: 'noise' };
  };
  const full = await runWorkflow(WF, a, { agent: critic });
  const prompts = full.calls.filter((c) => c.fn === 'agent' && c.args[1].agentType === 'harness:coverage-critic').map((c) => c.args[0]);
  prompts.forEach((pr, i) => {
    assert.equal(pr.split('\n').length, 2);
    assert.deepEqual(JSON.parse(pr.split('\n')[1]), { path: a.coverage, n: i + 1 });
    assert.ok(!/Hola|historial/.test(pr));
  });
  assert.equal(prompts.length, 2);
  assert.deepEqual(full.result.labels, SENTENCES.map((s) => ({ ...s, label: 'noise' })));
  assert.deepEqual(full.result.unlabeled, []);
  const second = await runWorkflow(WF, a, { agent: async (prompt, o) => (JSON.parse(prompt.slice(prompt.indexOf('\n') + 1)).n === 2 ? null : critic(prompt, o)) });
  assert.deepEqual(second.result.labels, [{ ...SENTENCES[0], label: 'noise' }]);
  assert.deepEqual(second.result.unlabeled, [2]);
});
