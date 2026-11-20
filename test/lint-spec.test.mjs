import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintSpec } from '../lib/lint-spec.mjs';
import { vague, weakModal, sentenceWarnings } from '../lib/ste.mjs';
import { sentences, uncited } from '../lib/coverage.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const DICT = 'El sistema debe validar la entrada. ¿Qué pasa con los errores? ¡Quiero algo rápido! Ahí va la última frase.';

const good = () => ({
  id: 'demo', profile: 'code', constitution_version: null,
  goal: { text: 'Validate input.', source: { quote: 'validar la entrada' } },
  outcomes: [{ id: 'O1', text: 'Input errors drop to 0.', source: { quote: 'validar la entrada' } }],
  decisions: [{ id: 'D1', text: 'The CLI prints JSON.', source: { answer: 'R1.Q1' } }],
  assumptions: [{ id: 'A1', text: 'One user.', risk: 'Approvals need identity.', signal: 'A second author commits' }],
  facts: [], surfaces: [{ id: 'U1', name: 'cli' }],
  requirements: [{ id: 'R1', area: 'core', text: 'The CLI rejects bad input with exit 2.', source: { quote: '¿QUÉ  pasa con los errores?' }, scenarios: ['S1'], serves: ['O1'], priority: 'must' }],
  scenarios: [{ id: 'S1', title: 'Bad input', surface: 'U1', given: ['A bad file.'], when: 'The user runs the CLI.', then: ['Exit code is 2.'] }],
  out_of_scope: [{ text: 'A GUI.', source: { quote: 'algo rápido' } }],
  approved: null,
  coverage: [{ from: 'dictation', sentence: 'Ahí va la última frase.', label: 'noise' }],
});
const intent = () => ({ dictation: DICT, rounds: [{ n: 1, questions: [{ id: 'R1.Q1', q: 'Output?', answer: 'JSON por stdout' }] }] });

function fixture(mut = () => {}, { glossary, ignore } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lint-'));
  const dir = join(root, 'harness', 'specs', 'demo');
  mkdirSync(dir, { recursive: true });
  const spec = good(), it = intent();
  mut(spec, it);
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec));
  writeFileSync(join(dir, 'intent.json'), JSON.stringify(it));
  if (glossary) writeFileSync(join(root, 'harness', 'glossary.json'), JSON.stringify(glossary));
  if (ignore) writeFileSync(join(dir, 'lint-ignore.json'), JSON.stringify(ignore));
  return { root, dir };
}
const fails = (mut, o) => lintSpec(fixture(mut, o).dir).failures;

test('good fixture passes and Spanish accents, quotes with odd spacing and case match', () => {
  const r = lintSpec(fixture().dir);
  assert.deepEqual(r.failures, []);
  assert.equal(r.ok, true);
});

test('each L rule fails on its bad fixture and passes on the good one, including quoted modals, hyphen compounds and Spanish accents', () => {
  const bad = {
    L1: [(s) => { s.requirements[0].serves = ['O9']; }, '/requirements/0/serves/0'],
    L2: [(s) => { s.requirements[0].source = { quote: 'no existe en el dictado' }; }, '/requirements/0/source/quote'],
    L3: [(s) => { s.scenarios.push({ id: 'S2', title: 't', given: ['g'], when: 'w', then: ['t 1'] }); }, '/scenarios/1'],
    L6: [(s) => { s.requirements[0].text = 'The CLI should reject bad input.'; }, '/requirements/0/text'],
    L10: [(s) => { s.requirements[0].priority = 'later'; }, '/requirements/0/add_when'],
    L11: [(s) => { s.requirements[0].priority = 'later'; s.requirements[0].add_when = 'After launch'; }, '/requirements/0/priority'],
    L12: [(s, i) => { i.dictation += ' Esta frase nadie la cita.'; }, '/coverage'],
    L13: [(s) => { s.assumptions[0].signal = ''; }, '/assumptions/0/signal'],
  };
  for (const [rule, [mut, pointer]] of Object.entries(bad)) {
    const f = fails(mut);
    assert.ok(f.some((x) => x.rule === rule && x.pointer.startsWith(pointer)), `${rule}: ${JSON.stringify(f)}`);
  }
  // L1 also: every scenario names a surface, and the spec has surfaces (plan lint P5 needs both).
  assert.ok(fails((s) => { delete s.scenarios[0].surface; }).some((x) => x.rule === 'L1' && x.pointer === '/scenarios/0'));
  assert.ok(fails((s) => { delete s.surfaces; s.scenarios[0].surface = 'U1'; }).some((x) => x.rule === 'L1' && /surface U1 does not exist/.test(x.message)));
  assert.ok(fails((s) => { s.surfaces = []; }).some((x) => x.rule === 'L1' && x.pointer === '/surfaces'));
  // L2 and L1 cover amendments too: exactly 1 source, and an answer source must exist.
  const amend = (source) => (s) => { s.amendments = [{ id: 'M1', principle: 'P1', change: 'One dependency is allowed.', source }]; };
  assert.ok(fails(amend({ answer: 'R1.Q1', quote: 'validar' })).some((x) => x.rule === 'L2' && x.pointer === '/amendments/0/source'));
  assert.ok(fails(amend({ answer: 'R7.Q7' })).some((x) => x.rule === 'L1' && x.pointer === '/amendments/0/source/answer'));
  assert.ok(!fails(amend({ answer: 'R1.Q1' })).some((x) => x.pointer.startsWith('/amendments/0/source')));
  // L1: a requirement or decision source that names a missing answer, decision or assumption fails (it never ran before).
  assert.ok(fails((s) => { s.requirements[0].source = { answer: 'R9.Q9' }; }).some((x) => x.rule === 'L1' && x.pointer === '/requirements/0/source/answer'));
  assert.ok(fails((s) => { s.decisions[0].source = { decision: 'D9' }; }).some((x) => x.rule === 'L1' && x.pointer === '/decisions/0/source/decision'));
  // L2 also: a second source key breaks "one source".
  assert.ok(fails((s) => { s.decisions[0].source = { answer: 'R1.Q1', quote: 'validar' }; }).some((x) => x.rule === 'L2'));
  // L10 assumption source must be later.
  assert.ok(fails((s) => { s.requirements[0].source = { assumption: 'A1' }; }).some((x) => x.rule === 'L10' && x.pointer === '/requirements/0/priority'));
  // L7 avoid term fails; same term quoted or inside a hyphenated compound passes.
  const gl = { glossary: [{ term: 'Gate', avoid: ['checkpoint'] }] };
  assert.ok(fails((s) => { s.requirements[0].text = 'The CLI rejects a checkpoint.'; }, gl).some((x) => x.rule === 'L7'));
  assert.deepEqual(fails((s) => { s.requirements[0].text = 'The CLI rejects a "checkpoint" and a pre-checkpoint.'; }, gl), []);
  // L4 stale blob.
  // Fact files are repo-relative (F1): resolved against the git toplevel, not the spec dir.
  const f4 = fixture((s) => { s.facts = [{ id: 'F1', claim: 'c', file: 'src/a.js', blob: '0'.repeat(40) }]; });
  spawnSync('git', ['init', '-q'], { cwd: f4.root });
  mkdirSync(join(f4.root, 'src'));
  writeFileSync(join(f4.root, 'src', 'a.js'), 'export {};\n');
  assert.ok(lintSpec(f4.dir).failures.some((x) => x.rule === 'L4' && x.pointer === '/facts/0/blob'));
  const spec4 = JSON.parse(readFileSync(join(f4.dir, 'spec.json'), 'utf8'));
  spec4.facts[0].blob = spawnSync('git', ['hash-object', 'src/a.js'], { cwd: f4.root, encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(f4.dir, 'spec.json'), JSON.stringify(spec4));
  assert.ok(!lintSpec(f4.dir).failures.some((x) => x.rule === 'L4'));
});

test('STE helpers: quoted terms and hyphen compounds are exempt, a number clears vague words', () => {
  assert.deepEqual(weakModal('It should stop'), ['should']);
  assert.deepEqual(weakModal('The word "should" is banned. A may-fly and a could-be-name.'), []);
  assert.deepEqual(vague('A fast cache'), ['fast']);
  assert.deepEqual(vague('A fast cache under 5 ms'), []);
  assert.deepEqual(vague('A fast-path and a "robust" term'), []);
  const w = sentenceWarnings('Files are written to disk. Second sentence here.');
  assert.ok(w.some((x) => /passive/.test(x)) && w.some((x) => /2 sentences/.test(x)));
  assert.ok(sentenceWarnings(Array(30).fill('word').join(' ') + '.').some((x) => /25 words/.test(x)));
});

test('Spanish dictation splits at ¿ ¡ marks and uncited() reports unlabeled sentences', () => {
  assert.deepEqual(sentences(DICT), ['El sistema debe validar la entrada.', '¿Qué pasa con los errores?', '¡Quiero algo rápido!', 'Ahí va la última frase.']);
  const u = uncited(intent(), good());
  assert.ok(!u.some((x) => /errores|rápido|última|entrada/.test(x.sentence)), JSON.stringify(u));
  const s = good(); s.coverage = [];
  assert.deepEqual(uncited(intent(), s).map((x) => x.sentence), ['Ahí va la última frase.']);
});

test('ignore entry with rule, pointer and reason silences one failure; no reason fails', () => {
  const mut = (s) => { s.requirements[0].text = 'The CLI should reject bad input.'; };
  const ign = { rule: 'L6', pointer: '/requirements/0/text', reason: 'quoted from the user' };
  const r = lintSpec(fixture(mut, { ignore: [ign] }).dir);
  assert.equal(r.ok, true);
  assert.equal(r.ignored.length, 1);
  assert.equal(lintSpec(fixture(mut, { ignore: [{ ...ign, reason: '' }] }).dir).ok, false);
});

test('harness lint spec prints JSON, appends to .harness/lint.jsonl and exits 1 on failure, 2 on bad usage', () => {
  const run = (cwd, ...a) => spawnSync('node', [BIN, 'lint', ...a], { cwd, encoding: 'utf8' });
  const ok = fixture();
  const r = run(ok.root, 'spec', 'harness/specs/demo');
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).ok, true);
  const bad = fixture((s) => { s.requirements[0].serves = []; });
  const r2 = run(bad.root, 'spec', 'harness/specs/demo/spec.json');
  assert.equal(r2.status, 1);
  const log = readFileSync(join(bad.root, '.harness', 'lint.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.equal(log[0].ok, false);
  assert.equal(log[0].scope, 'spec');
  assert.equal(run(ok.root, 'bogus', 'x').status, 2);
  assert.equal(run(ok.root, 'spec').status, 2); // bad usage: no path (lint plan exists since W7)
});

test('an active rule with no check fails; an ignore entry needs rule, pointer and reason, and silences a warning too', () => {
  const table = [{ id: 'L1', scope: 'spec', status: 'active' }, { id: 'L99', scope: 'spec', status: 'active' }];
  assert.ok(lintSpec(fixture().dir, { table }).failures.some((x) => x.rule === 'L99' && /has no check/.test(x.message)));
  const passive = (s) => { s.requirements[0].text = 'Bad input is rejected by the CLI with exit 2.'; };
  const warned = lintSpec(fixture(passive).dir);
  const w = warned.warnings.find((x) => x.rule === 'L5' && x.pointer === '/requirements/0/text');
  assert.ok(w, JSON.stringify(warned.warnings));
  const r = lintSpec(fixture(passive, { ignore: [{ rule: 'L5', pointer: '/requirements/0/text', reason: 'R1.Q1' }, { rule: 'L5', reason: 'no pointer' }] }).dir);
  assert.ok(!r.warnings.some((x) => x.rule === 'L5' && x.pointer === '/requirements/0/text'));
  assert.ok(r.ignored.some((x) => x.pointer === '/requirements/0/text'));
  assert.ok(r.failures.some((x) => x.pointer === '/ignore/1'));
});

test('S3: harness lint spec gives an L9 warning at /amendments/0/change for \'Without --fp P3 holds as written\' and none for a full rule', () => {
  const run = (change) => {
    const { root } = fixture((s) => { s.amendments = [{ id: 'A1', principle: 'P3', change }]; });
    writeFileSync(join(root, 'harness', 'constitution.json'), JSON.stringify({ principles: [{ id: 'P3', rule: 'Old rule.' }] }));
    const r = spawnSync('node', [BIN, 'lint', 'spec', 'harness/specs/demo'], { cwd: root, encoding: 'utf8' });
    return JSON.parse(r.stdout).warnings.filter((w) => w.rule === 'L9');
  };
  const w = run('Without --fp P3 holds as written');
  assert.equal(w.length, 1);
  assert.equal(w[0].pointer, '/amendments/0/change');
  assert.deepEqual(run('Each CLI command prints 1 JSON object on stdout and exits 0 or 1.'), []);
});

test('S5: L3 fails only the must requirement without scenarios, not the one with no_scenario nor the later one', () => {
  const f = fails((s) => {
    const r = s.requirements[0];
    s.requirements = [
      { ...r, id: 'R1', scenarios: [], no_scenario: 'R1.Q1: no test possible' },
      { ...r, id: 'R2', scenarios: [], priority: 'later', add_when: 'After launch' },
      { ...r, id: 'R3', scenarios: [] },
    ];
    s.scenarios[0].id = 'S1';
    s.requirements[2].scenarios = [];
  }).filter((x) => x.message === 'requirement has no scenario');
  assert.deepEqual(f.map((x) => x.pointer), ['/requirements/2/scenarios']);
});

test('S1: harness lint spec fails an out-of-scope item sourced by an assumption or by a fact-sourced decision, and passes one sourced by an answer-sourced decision or a fact', () => {
  const { root } = fixture((s) => {
    s.facts = [{ id: 'F1', claim: 'The CLI exists.' }];
    s.decisions.push({ id: 'D2', text: 'The CLI is a script.', source: { fact: 'F1' } });
    s.out_of_scope = [
      { text: 'A GUI.', source: { assumption: 'A1' } },
      { text: 'A web app.', source: { decision: 'D2' } },
      { text: 'A mobile app.', source: { decision: 'D1' } },
      { text: 'A daemon.', source: { fact: 'F1' } },
    ];
  });
  const r = spawnSync('node', [BIN, 'lint', 'spec', 'harness/specs/demo'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1);
  const l15 = JSON.parse(r.stdout).failures.filter((x) => x.rule === 'L15');
  assert.deepEqual(l15.map((x) => x.pointer), ['/out_of_scope/0/source/assumption', '/out_of_scope/1/source/decision']);
  assert.ok(l15.every((x) => /ask the user/.test(x.message)));
  const rules = JSON.parse(readFileSync(new URL('../baseline/lint-rules.json', import.meta.url), 'utf8'));
  assert.equal(rules.find((x) => x.id === 'L15').scope, 'spec');
});
