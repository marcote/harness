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

// A temp project with a spec of 2 uncited sentences; returns the CLI args and a workflow runner.
function project() {
  const root = mkdtempSync(join(tmpdir(), 'spec check args '));
  const dir = join(root, 'harness/specs/demo');
  mkdirSync(dir, { recursive: true });
  const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', profile: 'code' });
  w('harness/specs/demo/intent.json', { dictation: 'Validate the input. Hola a todos. Y que guarde un historial.', rounds: [] });
  w('harness/specs/demo/spec.json', {
    id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } }, requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } }],
    out_of_scope: [{ text: 'A GUI.' }],
  });
  const args = () => JSON.parse(spawnSync(process.execPath, [BIN, 'args', 'spec-check', 'demo'], { cwd: root, encoding: 'utf8' }).stdout);
  return { root, args, run: (a, agent) => runWorkflow(WF, a, { agent }) };
}

test('S4: the coverage critics read check/coverage.json by path and n, labels keep {from, sentence, label} and unlabeled names n', async () => {
  const p = project();
  const a = p.args();
  // Then 0: the file holds the 2 sentences with from, the requirement list and the out-of-scope texts.
  const file = JSON.parse(readFileSync(a.coverage, 'utf8'));
  assert.deepEqual(file, {
    uncited: [{ from: 'dictation', sentence: 'Hola a todos.' }, { from: 'dictation', sentence: 'Y que guarde un historial.' }],
    requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must' }],
    out_of_scope: ['A GUI.'],
  });
  // Then 1: the args carry the path and uncited as [{n, from}].
  assert.equal(a.coverage, join(realpathSync(p.root), '.harness/specs/demo/check/coverage.json'));
  assert.deepEqual(a.uncited, [{ n: 1, from: 'dictation' }, { n: 2, from: 'dictation' }]);
  assert.equal(a.out_of_scope, undefined);
  // Then 2: each critic prompt is one instruction line and {path, n}, with no sentence text.
  const critic = async (prompt, o) => {
    if (o.agentType === 'harness:fidelity-judge') return { id: 'R1', refuted: false, why: 'ok' };
    const { path, n } = JSON.parse(prompt.slice(prompt.indexOf('\n') + 1));
    const { sentence } = JSON.parse(readFileSync(path, 'utf8')).uncited[n - 1];
    return { sentence, label: 'noise' };
  };
  const full = await p.run(a, critic);
  const prompts = full.calls.filter((c) => c.fn === 'agent' && c.args[1].agentType === 'harness:coverage-critic').map((c) => c.args[0]);
  assert.equal(prompts.length, 2);
  prompts.forEach((pr, i) => {
    assert.equal(pr.split('\n').length, 2);
    assert.deepEqual(JSON.parse(pr.split('\n')[1]), { path: a.coverage, n: i + 1 });
    assert.ok(!/Hola|historial/.test(pr));
  });
  // Then 3: labels are {from, sentence, label}.
  assert.deepEqual(full.result.labels, [
    { from: 'dictation', sentence: 'Hola a todos.', label: 'noise' },
    { from: 'dictation', sentence: 'Y que guarde un historial.', label: 'noise' },
  ]);
  assert.deepEqual(full.result.unlabeled, []);
  // Then 4: a critic that returns nothing for sentence 2 of 2 leaves it in unlabeled as its n.
  const second = await p.run(a, async (prompt, o) => (JSON.parse(prompt.slice(prompt.indexOf('\n') + 1)).n === 2 ? null : critic(prompt, o)));
  assert.deepEqual(second.result.labels, [{ from: 'dictation', sentence: 'Hola a todos.', label: 'noise' }]);
  assert.deepEqual(second.result.unlabeled, [2]);
});
