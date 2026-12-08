import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { validate } from '../lib/validate.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fingerprint } from '../lib/cmd/args-check.mjs';

const BIN = new URL('../bin/harness.mjs', import.meta.url).pathname;

// Smoke 3: the skills built the Workflow args with improvised python3, behind a permission prompt each time.
// harness args builds them in code; the run args must pass args-check as printed.
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'harness args '));
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  const w = (f, x) => writeFileSync(join(root, f), JSON.stringify(x));
  w('harness/constitution.json', { level: 'lite', principles: [{ id: 'P1', rule: 'r', enforced_by: 'review' }], commands: { test: 'npm test', verify: 'npm test' }, run: { max_parallel: 2 } });
  w('harness/specs/s/intent.json', { dictation: 'Sort the Columns by name.', rounds: [{ n: 1, questions: [
    { id: 'R1.Q1', q: 'Case?', answer: 'Uppercase first, please.', phase: 'spec' },
    { id: 'R2.Q1', q: 'Stop W2: irreversible', answer: 'Allow the migration.', phase: 'plan' }] }] });
  w('harness/specs/s/spec.json', {
    id: 's', goal: { text: 'Sort.' }, decisions: [{ id: 'D1', text: 'Use sort().', source: { answer: 'R1.Q1' } }],
    facts: [{ id: 'F1', claim: 'header is Object.keys(rows[0]).' }], assumptions: [{ id: 'A1', text: 'Names are ASCII.', risk: 'r', signal: 's' }],
    requirements: [
      { id: 'R1', text: 'Sorts by name.', priority: 'must', source: { quote: 'sort the columns' }, scenarios: ['S1'] },
      { id: 'R2', text: 'Uppercase first.', priority: 'must', source: { quote: 'uppercase first' }, amended_by: 'R2.Q1' },
      { id: 'R3', text: 'Keys come from the header.', priority: 'must', source: { fact: 'F1', assumption: 'A1' } },
      { id: 'R4', text: 'Uses sort().', priority: 'later', source: { decision: 'D1' } },
      { id: 'R5', text: 'Uppercase sorts first.', priority: 'must', source: { answer: 'R1.Q1' } },
    ],
    outcomes: [{ id: 'O1', text: 'o', metric: 'm' }], scenarios: [{ id: 'S1', when: 'w', then: ['t'] }], out_of_scope: [{ text: 'locale' }], approved: { sha256: '0' },
  });
  w('harness/specs/s/plan.json', { spec: { id: 's' }, items: [{ id: 'W1' }, { id: 'W2' }], review_focus: [{ input: 'i', expect: 'e', test_in: 'W1' }], approved: { sha256: '1' } });
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  return { root, w, cli };
}

test('S1: harness args run prints only the small run args, with no deliverable, fact, requirement, decision, scenario or principle text', () => {
  const f = fixture();
  const ids = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];
  f.w('harness/specs/s/plan.json', { spec: { id: 's' }, base: 'b0', facts: [{ id: 'F1', claim: 'Fact claim text.' }], review_focus: [], items: ids.map((id, n) => ({
    id, deliverable: `Deliverable of ${id}.`, covers: ['R1'], scenarios: ['S1'], depends_on: n ? [ids[n - 1]] : [], model: 'sonnet', tier: 'design',
    files: { create: [`${id}.mjs`], modify: [] }, context: { facts: ['F1'], decisions: ['D1'] }, tests: [{ scenario: 'S1', path: 't.mjs' }],
  })) });
  let r = f.cli('args', 'run', 's', 's-202610111955');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const a = r.out;
  const { levels, root, ...rest } = a;
  assert.deepEqual(rest, {
    run: 's-202610111955', level: 'lite', goal_mode: false, session: 1, max_parallel: 2, spec: 's', base: 'b0', mode: 'planned', done: [], prior: [],
    items: ids.map((id, n) => ({ id, depends_on: n ? [ids[n - 1]] : [], model: 'sonnet', tier: 'design' })),
  });
  assert.ok(root);
  // levels keep only this level's column.
  assert.ok(Object.values(levels).every((v) => Object.keys(v).join() === 'lite'));
  const s = JSON.stringify(a);
  for (const t of ['Deliverable of', 'Fact claim text.', 'Sorts by name.', 'Use sort().', '"rule"', '"then"', '"when"']) assert.equal(s.includes(t), false, t);
  r = f.cli('args-check', 's-202610111955', 's', 'lite', '--hashes', Object.entries(fingerprint(a, 'lite')).map(([k, v]) => `${k}=${v}`).join(','));
  assert.equal(r.code, 0, JSON.stringify(r.out));

  mkdirSync(join(f.root, '.harness/runs/s-202610111955'), { recursive: true });
  writeFileSync(join(f.root, '.harness/runs/s-202610111955/ledger.jsonl'), [
    { id: 'x1', item: 'W1', status: 'DONE', commit: 'abc', findings: [], concerns: ['c'], at: 't', run: 'r', level: 'full' },
    { id: 'x2', item: 'W2', status: 'BLOCKED', findings: [{ severity: 'Important', text: 'f' }], concerns: [], rulings: [{ id: 'f1' }], stop: { class: 'irreversible', why: 'drops a table' }, at: 't', run: 'r', level: 'full' },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  r = f.cli('args', 'run', 's', 's-202610111955', 'full', '--resolution', 'W2=R2.Q1');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.equal(r.out.level, 'full');
  assert.deepEqual(r.out.done, ['W1']);
  assert.deepEqual(r.out.prior, [{ item: 'W2', stop: { class: 'irreversible', why: 'drops a table' }, resolution: { id: 'R2.Q1', text: 'Allow the migration.' } }]);
  assert.equal(f.cli('args', 'run', 's', 's-202610111955', '--resolution', 'W2=R9.Q9').code, 2);
  assert.equal(f.cli('args', 'run', 's', '../x').code, 2);
  // Items in flight when one stops may stop too: each stopped item carries its own answer.
  r = f.cli('args', 'run', 's', 's-202610111955', '--resolution', 'W2=R2.Q1', '--resolution', 'W1=R1.Q1');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.deepEqual(r.out.prior.map((p) => p.resolution?.id), ['R1.Q1', 'R2.Q1']);
  // A mistyped level or an extra word is refused, never replaced by the constitution level.
  assert.equal(f.cli('args', 'run', 's', 's-202610111955', 'fulll').code, 2);
  assert.equal(f.cli('args', 'run', 's', 's-202610111955', 'full', 'x').code, 2);
  assert.equal(f.cli('args', 'run', 's', 's-202610111955', '--resolution').code, 2);
});

test('S2: harness args run twice for the same run prints session 1 then session 2, and args-check accepts each output', () => {
  const f = fixture();
  for (const session of [1, 2]) {
    const r = f.cli('args', 'run', 's', 's-202611200114');
    assert.equal(r.code, 0, JSON.stringify(r.out));
    assert.equal(r.out.session, session);
    const c = f.cli('args-check', 's-202611200114', 's', 'lite', '--hashes', Object.entries(fingerprint(r.out, 'lite')).map(([k, v]) => `${k}=${v}`).join(','));
    assert.equal(c.code, 0, JSON.stringify(c.out));
  }
});

test('S4: harness args run on a direct plan prints mode direct at start and on resume, and args-check fails when the args mode differs from plan.json', () => {
  const f = fixture();
  f.w('harness/specs/s/plan.json', { mode: 'direct', spec: { id: 's' }, review_focus: [], items: [{ id: 'W1', depends_on: [], model: 'opus', tier: 'integration', files: { create: [], modify: [] }, tests: [] }] });
  const check = (out) => f.cli('args-check', 's-202612082132', 's', 'lite', '--hashes', Object.entries(fingerprint(out, 'lite')).map(([k, v]) => `${k}=${v}`).join(','));
  const differ = () => JSON.parse(readFileSync(join(f.root, '.harness/runs/s-202612082132/errors.jsonl'), 'utf8').trim().split('\n').pop()).data.differ;
  // then 0: both outputs have mode direct.
  const outs = [1, 2].map(() => f.cli('args', 'run', 's', 's-202612082132'));
  assert.deepEqual(outs.map((r) => [r.code, r.out.session, r.out.mode]), [[0, 1, 'direct'], [0, 2, 'direct']]);
  assert.equal(check(outs[1].out).code, 0);
  // then 1: args-check fails naming mode when the args mode differs from plan.json.
  const r = check({ ...outs[1].out, mode: 'planned' });
  assert.equal(r.code, 1, JSON.stringify(r.out));
  assert.deepEqual(differ(), ['mode']);
  // A resume keeps the mode the run started with, so a plan.json changed since then fails args-check on mode.
  f.w('harness/specs/s/plan.json', { mode: 'planned', spec: { id: 's' }, review_focus: [], items: [{ id: 'W1', depends_on: [], model: 'opus', tier: 'integration', files: { create: [], modify: [] }, tests: [] }] });
  const resumed = f.cli('args', 'run', 's', 's-202612082132');
  assert.equal(resumed.out.mode, 'direct');
  assert.equal(check(resumed.out).code, 1);
  assert.deepEqual(differ(), ['mode']);
});

test('S2: harness args run writes a context file per item and final.json, and context/W2.json holds the failed W2 attempt', () => {
  const f = fixture();
  f.w('harness/specs/s/plan.json', { spec: { id: 's' }, facts: [{ id: 'F1', claim: 'c' }, { id: 'F9', claim: 'x' }], review_focus: [], final: { checks: ['node x'] }, items: [
    { id: 'W1', covers: ['R1'], tests: [], files: { create: ['a.mjs'], modify: [] }, context: { facts: ['F1'], decisions: [], outcomes: ['O1'] } },
    { id: 'W2', covers: ['R2', 'R4'], depends_on: ['W1'], scenarios: ['S1'], tests: [{ scenario: 'S1', path: 't.mjs' }], files: { create: [], modify: ['b.mjs'] } },
  ] });
  const run = 's-202610240000';
  mkdirSync(join(f.root, '.harness/runs', run), { recursive: true });
  writeFileSync(join(f.root, '.harness/runs', run, 'ledger.jsonl'), [
    { id: 'x1', item: 'W1', status: 'DONE', commit: 'abc', findings: [], concerns: ['c'], rulings: [{ id: 'f1' }], at: 't', run: 'r', level: 'full' },
    { id: 'x2', item: 'W2', status: 'BLOCKED', findings: [{ severity: 'Important', text: 'f' }, { severity: 'Minor', text: 'g', refuted: true }], concerns: ['w2c'], stop: { class: 'irreversible', why: 'drops a table' }, at: 't', run: 'r', level: 'full' },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const before = f.cli('args', 'run', 's', run, 'full', '--resolution', 'W2=R2.Q1').out;
  const ctx = (n) => JSON.parse(readFileSync(join(f.root, '.harness/runs', run, 'context', `${n}.json`), 'utf8'));
  const schema = JSON.parse(readFileSync(new URL('../schemas/context-file.schema.json', import.meta.url), 'utf8'));
  for (const n of ['W1', 'W2', 'final']) assert.deepEqual(validate(schema, ctx(n)), [], n);
  const w1 = ctx('W1'), w2 = ctx('W2'), fin = ctx('final');
  assert.equal(w1.item.deliverable, undefined);
  assert.deepEqual(w1.facts, [{ id: 'F1', claim: 'c' }]);
  assert.deepEqual(w1.requirements, [{ id: 'R1', text: 'Sorts by name.' }]);
  assert.deepEqual([w1.decisions, w1.outcomes, w1.scenarios], [[], [{ id: 'O1', text: 'o' }], []]);
  assert.deepEqual(w1.principles, [{ id: 'P1', rule: 'r', enforced_by: 'review' }]);
  assert.equal(w1.previous_attempt, undefined);
  assert.deepEqual(w2.requirements.map((r) => r.id), ['R2', 'R4']);
  assert.deepEqual(w2.decisions, [{ id: 'D1', text: 'Use sort().' }]);
  assert.deepEqual(w2.scenarios.map((s) => s.id), ['S1']);
  assert.deepEqual(w2.from_items, [{ id: 'W1', concerns: ['c'], rulings: [{ id: 'f1' }] }]);
  assert.deepEqual(w2.previous_attempt, { findings: [{ severity: 'Important', text: 'f' }], rulings: [], concerns: ['w2c'], stop: { class: 'irreversible', why: 'drops a table' } });
  assert.equal(fin.item.id, 'final');
  assert.deepEqual(fin.item.files.modify, ['a.mjs', 'b.mjs', 't.mjs']);
  assert.deepEqual(fin.item.checks, [{ kind: 'command', run: 'npm test' }, { kind: 'command', run: 'node x' }]);
  assert.deepEqual(fin.requirements.map((r) => r.id), ['R1', 'R2', 'R3', 'R5']);
  assert.equal(fin.scenarios.length, 1);
  assert.equal(before.run, run); // the printed args stay
  // A context file edited into invalid JSON is named in data.differ.
  const a = f.cli('args', 'run', 's', run, 'full', '--resolution', 'W2=R2.Q1').out;
  writeFileSync(join(f.root, '.harness/runs', run, 'context', 'W1.json'), '{not json');
  const r = f.cli('args-check', run, 's', 'full', '--hashes', Object.entries(fingerprint(a, 'full')).map(([k, v]) => `${k}=${v}`).join(','));
  assert.equal(r.code, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, '.harness/runs', run, 'errors.jsonl'), 'utf8').trim().split('\n').pop()).data.differ, ['context/W1.json']);
});

test('S6: harness args run writes empty requirements, scenarios and facts for a bare item and a spec dir without spec.json', () => {
  const f = fixture();
  rmSync(join(f.root, 'harness/specs/s/spec.json'));
  f.w('harness/specs/s/plan.json', { spec: { id: 's' }, review_focus: [], items: [{ id: 'W1' }] });
  const run = 's-202610240001';
  const r = f.cli('args', 'run', 's', run, 'full');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const w1 = JSON.parse(readFileSync(join(f.root, '.harness/runs', run, 'context/W1.json'), 'utf8'));
  assert.deepEqual([w1.requirements, w1.scenarios, w1.facts], [[], [], []]);
});

test('S7: harness args-check exits 1 and names context/W1.json when that file is deleted', () => {
  const f = fixture();
  const run = 's-202610240002';
  const a = f.cli('args', 'run', 's', run, 'full').out;
  rmSync(join(f.root, '.harness/runs', run, 'context/W1.json'));
  const r = f.cli('args-check', run, 's', 'full', '--hashes', Object.entries(fingerprint(a, 'full')).map(([k, v]) => `${k}=${v}`).join(','));
  assert.equal(r.code, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, '.harness/runs', run, 'errors.jsonl'), 'utf8').trim().split('\n').pop()).data.differ, ['context/W1.json']);
});

test('S4: the goal word puts the run in goal mode, a resume without it stays there, and another run is not', () => {
  const f = fixture();
  assert.equal(f.cli('args', 'run', 's', 'r-goal', 'full', 'goal').out.goal_mode, true);
  assert.equal(f.cli('args', 'run', 's', 'r-goal', 'full').out.goal_mode, true);
  assert.equal(f.cli('args', 'run', 's', 'r-plain', 'full').out.goal_mode, false);
  assert.equal(f.cli('args', 'spec-check', 's', 'full', 'goal').code, 2);
  assert.equal(f.cli('args', 'run', 's', 'r-x', 'goal', 'full').code, 2);
});

test('S1: harness args spec-check writes check/<id>.json per requirement with its source text, and the args carry only id, path and key', () => {
  const f = fixture();
  assert.equal(f.cli('args', 'spec-check', 's', 'fulll').code, 2);
  const r = f.cli('args', 'spec-check', 's');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const a = r.out;
  assert.equal(a.level, 'lite');
  assert.equal(a.requirements.length, 5);
  const texts = Object.fromEntries(a.requirements.map((q) => [q.id, JSON.parse(readFileSync(q.path, 'utf8')).source_text]));
  assert.deepEqual(texts, {
    R1: 'Sort the Columns by name.', // a quote names the text it comes from: the dictation...
    R2: 'Uppercase first, please.\nAmended by R2.Q1:\nQ: Stop W2: irreversible\nA: Allow the migration.', // ...or the answer that holds it
    R3: 'header is Object.keys(rows[0]).\nNames are ASCII.',
    R4: 'Use sort().',
    // An answer carries its question: "agree with the recommendations" means nothing without it (a spec in proto, 2026-10-11).
    R5: 'Q: Case?\nA: Uppercase first, please.',
  });
  const r1 = JSON.parse(readFileSync(a.requirements[0].path, 'utf8'));
  assert.deepEqual([r1.id, r1.text, r1.source], ['R1', 'Sorts by name.', { quote: 'sort the columns' }]);
  assert.ok(a.requirements.every((q) => Object.keys(q).join() === 'id,path,key' && q.path.startsWith('/') && q.path.endsWith(`/check/${q.id}.json`)));
  assert.equal(a.sources, undefined);
  assert.equal(a.previous, undefined);
  assert.equal(a.out_of_scope, undefined);
  assert.deepEqual(JSON.parse(readFileSync(a.coverage, 'utf8')).out_of_scope, ['locale']);
  assert.ok(Array.isArray(a.uncited));
  assert.ok(Object.values(a.levels).every((v) => Object.keys(v).join() === 'lite'));
});

test('S6: harness retro r1 --tokens a=1=2, harness retro r1 --tokens \'a= \' and harness args-check r1 s lite --hashes k=ab=zz each exit 2', () => {
  const f = fixture();
  assert.equal(f.cli('retro', 'r1', '--tokens', 'a=1=2').code, 2);
  assert.equal(f.cli('retro', 'r1', '--tokens', 'a= ').code, 2);
  assert.equal(f.cli('args-check', 'r1', 's', 'lite', '--hashes', 'k=ab=zz').code, 2);
});

test('args-check --hashes and retro --tokens refuse a pair without =, with an empty key or a non-number', () => {
  const f = fixture();
  for (const h of ['a', '=ab', 'a=xyz', 'a=']) assert.equal(f.cli('args-check', 'r1', 's', 'lite', '--hashes', h).code, 2, h);
  for (const t of ['a', '=1', 'a=x', 'a=', 'a=Infinity']) assert.equal(f.cli('retro', 'r1', '--tokens', t).code, 2, t);
});

test('a resumed run takes its base from git.json, where begin recorded the fork, not from plan.base', () => {
  // Run investing-datalake-202611140434: a resume with every item merged ran no begin, so the final check diffed from
  // the stale plan.base and counted the trunk commits before the fork as outside the fence.
  const f = fixture();
  f.w('harness/specs/s/plan.json', { spec: { id: 's' }, base: 'b0', review_focus: [], items: [{ id: 'W1' }], approved: { sha256: '1' } });
  mkdirSync(join(f.root, '.harness/runs/s-202610111955'), { recursive: true });
  f.w('.harness/runs/s-202610111955/git.json', { spec: 'harness/s', slug: 's', base: 'fork1', plan: '1' });
  const r = f.cli('args', 'run', 's', 's-202610111955');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.equal(r.out.base, 'fork1');
  const c = f.cli('args-check', 's-202610111955', 's', 'lite', '--hashes', Object.entries(fingerprint(r.out, 'lite')).map(([k, v]) => `${k}=${v}`).join(','));
  assert.equal(c.code, 0, JSON.stringify(c.out));
});
