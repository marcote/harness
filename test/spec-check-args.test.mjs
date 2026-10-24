import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from './support/wf-stub.mjs';
const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const WF = fileURLToPath(new URL('../workflows/spec-check.mjs', import.meta.url));
test('S4: the coverage critics read check/coverage.json by path and n, labels keep {from, sentence, label} and unlabeled names n', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spec check args '));
  mkdirSync(join(root, 'harness/specs/demo'), { recursive: true });
  const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', profile: 'code' });
  w('harness/specs/demo/intent.json', { dictation: 'Validate the input. Hola a todos. Y que guarde un historial.', rounds: [] });
  w('harness/specs/demo/spec.json', { id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } }, out_of_scope: [{ text: 'A GUI.' }], requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } }] });
  const a = JSON.parse(spawnSync(process.execPath, [BIN, 'args', 'spec-check', 'demo'], { cwd: root, encoding: 'utf8' }).stdout);
  assert.deepEqual(JSON.parse(readFileSync(a.coverage, 'utf8')), { uncited: [{ from: 'dictation', sentence: 'Hola a todos.' }, { from: 'dictation', sentence: 'Y que guarde un historial.' }], requirements: [{ id: 'R1', text: 'Rejects bad input.', priority: 'must' }], out_of_scope: ['A GUI.'] });
  assert.deepEqual(a.uncited, [{ n: 1, from: 'dictation' }, { n: 2, from: 'dictation' }]);
  const full = await runWorkflow(WF, a, { agent: async (prompt, o) => (o.agentType === 'harness:fidelity-judge' ? { id: 'R1', refuted: false, why: 'ok' } : JSON.parse(prompt.split('\n')[1]).n === 1 ? { sentence: 'Hola a todos.', label: 'noise' } : null) });
  assert.deepEqual(full.result.labels, [{ from: 'dictation', sentence: 'Hola a todos.', label: 'noise' }]);
  assert.deepEqual(full.result.unlabeled, [2]);
  const prompts = full.calls.filter((c) => c.fn === 'agent' && c.args[1].agentType === 'harness:coverage-critic').map((c) => c.args[0]);
  assert.deepEqual(JSON.parse(prompts[1].split('\n')[1]), { path: a.coverage, n: 2 });
  assert.ok(a.coverage.endsWith('/specs/demo/check/coverage.json') && prompts.length === 2 && prompts.every((pr) => pr.split('\n').length === 2 && !/Hola|historial/.test(pr)));
});

function twoReqs() {
  const root = mkdtempSync(join(tmpdir(), 'spec check args '));
  mkdirSync(join(root, 'harness/specs/demo'), { recursive: true });
  const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', profile: 'code' });
  w('harness/specs/demo/intent.json', { dictation: 'Validate the input. Keep a log.', rounds: [] });
  w('harness/specs/demo/spec.json', { id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } }, requirements: [
    { id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } },
    { id: 'R2', text: 'Keeps a log.', priority: 'must', source: { quote: 'keep a log' } }] });
  const args = () => JSON.parse(spawnSync(process.execPath, [BIN, 'args', 'spec-check', 'demo'], { cwd: root, encoding: 'utf8' }).stdout);
  return { root, w, args };
}
const judge = async (prompt, o) => (o.agentType === 'harness:fidelity-judge' ? { id: JSON.parse(prompt.split('\n')[1]).id, refuted: false, why: 'ok' } : { sentence: 'x', label: 'noise' });

test('S2: each fidelity-judge prompt carries the requirement id and its context file path and no source text, and fidelity-judge.md tells the judge to read it', async () => {
  const { args } = twoReqs();
  const a = args();
  const { calls } = await runWorkflow(WF, a, { agent: judge });
  const prompts = calls.filter((c) => c.fn === 'agent' && c.args[1].agentType === 'harness:fidelity-judge').map((c) => c.args[0]);
  assert.deepEqual(prompts.map((p) => JSON.parse(p.split('\n')[1])), a.requirements.map(({ id, path }) => ({ id, path })));
  assert.ok(prompts.every((p) => p.split('\n').length === 2 && !/Rejects|Keeps|Keep a log|Validate the input/.test(p)));
  assert.match(readFileSync(fileURLToPath(new URL('../agents/fidelity-judge.md', import.meta.url)), 'utf8'), /Read the file/);
});

test('S3: a requirement whose older fidelity key matches is not sent and loses its context file, a refuted one is sent, and passed carries the args key', async () => {
  const { root, w, args } = twoReqs();
  const first = args();
  const r1 = first.requirements[0].path;
  // The key the workflow computed before this spec, written out here: FNV-1a over text, source and source text.
  let h = 0x811c9dc5;
  for (const ch of 'Rejects bad input.\0{"quote":"validate the input"}\0Validate the input. Keep a log.') h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  w('.harness/specs/demo/fidelity.json', [{ id: 'R1', refuted: false, key: h.toString(16) }, { id: 'R2', refuted: true, why: 'x' }]);
  const a = args();
  assert.deepEqual(a.requirements.map((q) => q.id), ['R2']);
  assert.equal(existsSync(r1), false);
  assert.match(a.requirements[0].key, /^[0-9a-f]+$/);
  const { result } = await runWorkflow(WF, a, { agent: judge });
  assert.deepEqual(result.passed, [{ id: 'R2', refuted: false, key: a.requirements[0].key }]);
  assert.doesNotMatch(readFileSync(WF, 'utf8'), /0x811c9dc5|codePointAt/);
});

const stdoutOf = (root, slug) => spawnSync(process.execPath, [BIN, 'args', 'spec-check', slug, 'full'], { cwd: root, encoding: 'utf8' }).stdout;

test('S6: harness args spec-check item-token-cap prints 5120 bytes or less', () => {
  const root = mkdtempSync(join(tmpdir(), 'spec check args '));
  const dir = join(root, 'harness/specs/item-token-cap');
  mkdirSync(dir, { recursive: true });
  for (const f of ['spec.json', 'intent.json']) writeFileSync(join(dir, f), readFileSync(fileURLToPath(new URL(`../harness/specs/item-token-cap/${f}`, import.meta.url))));
  const out = stdoutOf(root, 'item-token-cap');
  assert.ok(JSON.parse(out).requirements.length > 0);
  assert.ok(Buffer.byteLength(out) <= 5120, `${Buffer.byteLength(out)} bytes`);
});

test('S7: the spec-check args have the same byte count when the dictation sentences are 10 times longer', () => {
  const sizes = [1, 10].map((times) => {
    const root = mkdtempSync(join(tmpdir(), 'spec check args '));
    mkdirSync(join(root, 'harness/specs/demo'), { recursive: true });
    const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
    const filler = ' lorem ipsum dolor'.repeat(5 * times);
    w('harness/specs/demo/intent.json', { dictation: `Validate the input${filler}. Keep a log${filler}. Hola a todos${filler}. Y mas texto${filler}.`, rounds: [] });
    w('harness/specs/demo/spec.json', { id: 'demo', goal: { text: 'Validate.', source: { quote: 'validate the input' } }, requirements: [
      { id: 'R1', text: 'Rejects bad input.', priority: 'must', source: { quote: 'validate the input' } },
      { id: 'R2', text: 'Keeps a log.', priority: 'must', source: { quote: 'keep a log' } }] });
    const out = stdoutOf(root, 'demo');
    assert.equal(JSON.parse(out).uncited.length, 2);
    return Buffer.byteLength(out);
  });
  assert.equal(sizes[0], sizes[1]);
});
