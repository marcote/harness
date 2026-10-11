// S3: dictation becomes an approved spec through lint, judges, render and approve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from './support/wf-stub.mjs';
import { lintSpec } from '../lib/lint-spec.mjs';
import { uncited } from '../lib/coverage.mjs';
import { sha256Artifact } from '../lib/io.mjs';
import { writeEntry, all } from '../lib/memory.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const WF = fileURLToPath(new URL('../workflows/spec-check.mjs', import.meta.url));
const LEVELS = JSON.parse(readFileSync(new URL('../baseline/levels.json', import.meta.url), 'utf8'));
const DICT = 'El sistema debe validar la entrada. ¿Qué pasa con los errores?  ¡Quiero algo rápido! Hola a todos. Y que guarde un historial.';
const GATE = 'Apruebo. Los errores también en JSON.';

const spec = () => ({
  id: 'demo', profile: 'code', constitution_version: null,
  goal: { text: 'Validate input.', source: { quote: 'validar la entrada' } },
  outcomes: [{ id: 'O1', text: 'Input errors drop to 0.', source: { quote: 'validar la entrada' } }],
  decisions: [
    { id: 'D1', text: 'The CLI prints JSON.', source: { answer: 'R1.Q1' } },
    { id: 'D2', text: 'The CLI prints errors as JSON.', source: { answer: 'R2.Q1' }, supersedes: ['old-spec:D1'] },
  ],
  assumptions: [{ id: 'A1', text: 'One user runs the CLI.', risk: 'Runs need an author.', signal: 'A second author commits' }],
  facts: [], surfaces: [{ id: 'U1', name: 'cli' }],
  requirements: [
    { id: 'R1', area: 'core', text: 'The CLI rejects bad input with exit 2.', source: { quote: '¿Qué pasa con los errores?' }, scenarios: ['S1'], serves: ['O1'], priority: 'must' },
    { id: 'R2', area: 'core', text: 'The CLI records the author of each run.', source: { assumption: 'A1' }, scenarios: ['S1'], serves: ['O1'], priority: 'later', add_when: 'A second author commits' },
  ],
  scenarios: [{ id: 'S1', title: 'Bad input', surface: 'U1', given: ['A bad file.'], when: 'The user runs the CLI.', then: ['Exit code is 2.'] }],
  out_of_scope: [{ text: 'A GUI.', source: { quote: 'algo rápido' } }],
  figures: ['figures/f.json'], approved: null,
});

test('dictation becomes an approved spec through lint, judges, render and approve', async (t) => {
  // Given: constitution.json exists with profile code.
  const root = mkdtempSync(join(tmpdir(), 's3 spec '));
  mkdirSync(join(root, 'harness'), { recursive: true });
  writeFileSync(join(root, 'harness', 'constitution.json'), JSON.stringify({ profile: 'code' }));
  const rel = 'harness/specs/demo', dir = join(root, rel);
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8' }); return { status: r.status, json: JSON.parse(r.stdout) }; };
  const readSpec = () => JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8'));
  const readIntent = () => JSON.parse(readFileSync(join(dir, 'intent.json'), 'utf8'));
  const writeSpec = (s) => writeFileSync(join(dir, 'spec.json'), JSON.stringify(s, null, 2) + '\n');

  // Then 0: intent.json contains the dictation verbatim.
  assert.equal(cli('intent', 'init', rel, '--dictation', DICT).status, 0);
  assert.equal(readIntent().dictation, DICT);
  assert.equal(cli('intent', 'init', rel, '--dictation', 'again').status, 1, 'intent.json is append only');
  assert.equal(cli('intent', 'append', rel, '--phase', 'review', '--q', 'q', '--answer', 'a').status, 2);

  // Grilling answer and gate message, both phase spec.
  assert.equal(cli('intent', 'append', rel, '--phase', 'spec', '--q', 'Output?', '--answer', 'JSON por stdout').json.id, 'R1.Q1');
  const gate = cli('intent', 'append', rel, '--phase', 'spec', '--q', 'Gate 1: approve?', '--answer', GATE);
  // Then 11: each gate message is appended verbatim to intent.json.
  assert.equal(gate.json.id, 'R2.Q1');
  assert.deepEqual(readIntent().rounds[1], { n: 2, questions: [{ id: 'R2.Q1', q: 'Gate 1: approve?', answer: GATE, phase: 'spec' }] });
  // F4: free text through a file stays verbatim, even a markdown list or shell syntax.
  const RAW = '- keep $(rm -rf x) and `id` as $HOME\n';
  mkdirSync(join(root, '.harness'), { recursive: true });
  writeFileSync(join(root, '.harness', 'answer.txt'), RAW);
  assert.equal(cli('intent', 'append', rel, '--phase', 'spec', '--q', 'Raw?', '--answer-file', '.harness/answer.txt').json.id, 'R3.Q1');
  assert.equal(readIntent().rounds[2].questions[0].answer, RAW);
  const it3 = readIntent(); it3.rounds.pop(); writeFileSync(join(dir, 'intent.json'), JSON.stringify(it3)); // keep the fixture below as it was

  mkdirSync(join(dir, 'figures'), { recursive: true });
  writeFileSync(join(dir, 'figures', 'f.json'), JSON.stringify({ props: { steps: [{ id: 'S1' }] } }));
  let s = spec();
  writeSpec(s);

  // Then 9 and 10: fidelity judge per requirement, coverage critic per uncited sentence.
  // The skill gets them from harness coverage uncited (same phase filter as lint L12).
  const todo = cli('coverage', 'uncited', rel).json;
  assert.deepEqual(todo, [{ from: 'dictation', sentence: 'Hola a todos.' }, { from: 'dictation', sentence: 'Y que guarde un historial.' }]);
  assert.deepEqual(todo, uncited(readIntent(), s));
  const agent = async (prompt, o) => {
    const data = JSON.parse(prompt.slice(prompt.indexOf('\n') + 1));
    if (o.agentType === 'harness:fidelity-judge') return { id: data.id, refuted: data.id === 'R2', why: data.id === 'R2' ? 'The assumption names no author.' : 'Source asks about errors.' };
    return { sentence: data.sentence, label: /historial/.test(data.sentence) ? 'lost_intent' : 'noise', ref: 'ignored' };
  };
  const sources = { R1: 'qué pasa con los errores', R2: s.assumptions[0].text };
  const { result, calls } = await runWorkflow(WF, { requirements: s.requirements, sources, uncited: todo, level: 'full', levels: LEVELS }, { agent });
  assert.deepEqual(result.refuted, [{ id: 'R2', why: 'The assumption names no author.' }], 'a refuted requirement returns to /spec');
  const agents = calls.filter((c) => c.fn === 'agent').map((c) => c.args[1]);
  assert.equal(agents.filter((o) => o.agentType === 'harness:fidelity-judge' && o.model === 'sonnet').length, 2);
  assert.equal(agents.filter((o) => o.agentType === 'harness:coverage-critic').length, 2);
  assert.deepEqual(result.labels, [
    { from: 'dictation', sentence: 'Hola a todos.', label: 'noise' },
    { from: 'dictation', sentence: 'Y que guarde un historial.', label: 'lost_intent' },
  ]);

  // /spec rewrites the refuted requirement and turns lost intent into an out-of-scope item (R120, R123).
  s.requirements[1].text = 'The CLI records the user name of each run.';
  s.out_of_scope.push({ text: 'A run history.', source: { quote: 'guarde un historial' } });
  // T2: the next pass judges only the rewritten R2, since R1 passed unchanged. T6: the critic sees out_of_scope.
  assert.deepEqual(result.passed.map((p) => p.id), ['R1']);
  const again = await runWorkflow(WF, { requirements: s.requirements, sources, out_of_scope: s.out_of_scope, uncited: [todo[1]], previous: result.passed, level: 'full', levels: LEVELS }, { agent });
  const sent = (type) => again.calls.filter((c) => c.fn === 'agent' && c.args[1].agentType === type).map((c) => JSON.parse(c.args[0].slice(c.args[0].indexOf('\n') + 1)));
  assert.deepEqual(sent('harness:fidelity-judge').map((d) => d.id), ['R2']);
  assert.deepEqual(sent('harness:coverage-critic')[0].out_of_scope.at(-1), 'A run history.');
  // A judge or critic that returns nothing leaves its item for the next pass instead of failing the workflow.
  const silent = async (prompt, o) => (o.agentType === 'harness:fidelity-judge' || o.agentType === 'harness:coverage-critic' ? null : agent(prompt, o));
  const none = await runWorkflow(WF, { requirements: s.requirements, sources, out_of_scope: s.out_of_scope, uncited: [todo[1]], previous: [...result.passed, ...again.result.passed], level: 'full', levels: LEVELS }, { agent: silent });
  // R1 passed before and is skipped; R2 was refuted, so its judge runs again and returns nothing.
  assert.deepEqual([none.result.unjudged, none.result.labels, none.result.unlabeled], [['R2'], [], ['Y que guarde un historial.']]);
  const none2 = await runWorkflow(WF, { requirements: s.requirements, sources, uncited: [], previous: [], level: 'full', levels: LEVELS }, { agent: silent });
  assert.deepEqual(none2.result.unjudged, ['R1', 'R2']);
  writeSpec(s);
  const labels = join(root, 'labels.json');
  writeFileSync(labels, JSON.stringify(result.labels));
  const refused = cli('coverage', 'set', rel, 'labels.json');
  assert.equal(refused.status, 1, 'lost_intent without the item it became is refused');
  // /spec names the item the sentence became; noise needs no ref.
  assert.equal(refused.json.data[0].pointer, '/1/ref');
  writeFileSync(labels, JSON.stringify(result.labels.map((l) => (l.label === 'lost_intent' ? { ...l, ref: '/out_of_scope/1' } : l))));
  assert.equal(cli('coverage', 'set', rel, 'labels.json').status, 0);

  // Then 12: coverage labels persist in spec.coverage.
  s = readSpec();
  assert.deepEqual(s.coverage.map((c) => [c.sentence, c.label, c.ref]), [['Hola a todos.', 'noise', undefined], ['Y que guarde un historial.', 'lost_intent', '/out_of_scope/1']]);
  // Then 10: each uncited sentence has a coverage label.
  assert.deepEqual(uncited(readIntent(), s), []);

  // A plan-phase answer is covered by the plan, not the spec (L12).
  assert.equal(cli('intent', 'append', rel, '--phase', 'plan', '--q', 'Runtime?', '--answer', 'Node 22. Sin dependencias.').json.id, 'R3.Q1');

  // Then 1: spec.json passes each active spec rule.
  const lint = cli('lint', 'spec', rel);
  assert.equal(lint.status, 0, JSON.stringify(lint.json.failures));

  // Then 5: each must requirement serves 1 or more outcomes.
  writeSpec({ ...s, requirements: s.requirements.map((r) => ({ ...r, serves: [] })) });
  assert.ok(lintSpec(dir).failures.some((f) => f.rule === 'L10' && f.pointer === '/requirements/0/serves'));
  // R130: supersedes takes <spec>:<Dn>, not a free string. L11: a later requirement cut by the user passes.
  writeSpec({ ...s, decisions: [s.decisions[0], { ...s.decisions[1], supersedes: ['Old Spec:D1'] }] });
  assert.ok(lintSpec(dir).failures.some((f) => f.rule === 'L1' && f.pointer === '/decisions/1/supersedes/0'));
  writeSpec({ ...s, requirements: [{ ...s.requirements[0], priority: 'later', add_when: 'A user asks', cut_by: 'R2.Q1' }, s.requirements[1]] });
  assert.ok(!lintSpec(dir).failures.some((f) => f.rule === 'L11'));
  writeSpec(s);
  assert.equal(lintSpec(dir).ok, true);

  const rendered = cli('render', 'spec', rel);
  assert.equal(rendered.status, 0);
  const html = readFileSync(rendered.json.path, 'utf8');
  const section = (h) => html.slice(html.indexOf(`<h2>${h}`), html.indexOf('<h2>', html.indexOf(`<h2>${h}`) + 1));
  // Then 3: spec.html shows assumptions before requirements.
  assert.ok(html.indexOf('<h2>Assumptions') > -1 && html.indexOf('<h2>Assumptions') < html.indexOf('<h2>Requirements'));
  // Then 6: spec.html lists later requirements with add_when.
  assert.match(section('Later'), /R2.*A second author commits/s);
  // Then 4: spec.approved stays null until the user approves.
  assert.equal(readSpec().approved, null);

  // Then 2: spec.html shows the source of each requirement.
  await t.test('spec.html shows the source of each requirement', () => {
    assert.match(section('Requirements'), /quote/);
    assert.match(section('Later'), /assumption/);
  });
  // Then 7: a guard requirement has priority must.
  await t.test('a guard requirement has priority must', () => {
    writeSpec({ ...s, requirements: [{ ...s.requirements[0], guard: true, priority: 'later', add_when: 'A user asks' }, s.requirements[1]] });
    assert.ok(lintSpec(dir).failures.some((f) => f.rule === 'L14' && f.pointer === '/requirements/0/priority'));
    writeSpec({ ...s, requirements: [{ ...s.requirements[0], guard: true }, s.requirements[1]] });
    assert.ok(!lintSpec(dir).failures.some((f) => f.rule === 'L14'));
    writeSpec(s);
  });

  // Then 13 and 8: after the user confirms, approve writes the sha256 and each later requirement to the backlog.
  const old = writeEntry(root, { kind: 'decision', status: 'active', spec: { id: 'old-spec', ref: 'D1' }, evidence: [], files: [], origin: { by: 'R1.Q1', spec: 'old-spec' } });
  const approved = cli('approve', 'spec', rel, '--by', 'R2.Q1');
  assert.equal(approved.status, 0, JSON.stringify(approved.json));
  const final = readSpec();
  assert.equal(final.approved.sha256, sha256Artifact(final));
  assert.deepEqual(final.approved.by, ['R2.Q1']);
  const mem = all(root);
  assert.deepEqual(mem.filter((e) => e.kind === 'later').map((e) => [e.spec.id, e.spec.ref, e.add_when]), [['demo', 'R2', 'A second author commits']]);
  // R130: the decision named as old-spec:D1 is superseded at gate 1.
  assert.equal(mem.find((e) => e.id === old).status, 'superseded');
});
