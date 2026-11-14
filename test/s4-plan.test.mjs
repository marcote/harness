import { test } from 'node:test';
import { waves } from '../lib/lint-plan.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

// Temp git repo with an approved spec (2 requirements, 1 later; 1 scenario with 2 then items) and a plan of 3 items.
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'harness s4 '));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(root, 'ref.txt'), 'one\n');
  writeFileSync(join(root, 'package.json'), '{}\n');
  const spec = {
    id: 's', goal: { text: 'g' }, surfaces: [{ id: 'U1', name: 'cli' }],
    requirements: [{ id: 'R1', text: 'Do a.', priority: 'must' }, { id: 'R2', text: 'Do b.', priority: 'later', add_when: 'x' }],
    scenarios: [{ id: 'S1', title: 't', surface: 'U1', given: [], when: 'w', then: ['a', 'b'] }], approved: null,
  };
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec, null, 2) + '\n');
  const cli = (...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const sha = cli('approve', 'spec', 'harness/specs/s', '--by', 'R1.Q1').out.approved;
  const blob = execFileSync('git', ['hash-object', 'ref.txt'], { cwd: root, encoding: 'utf8' }).trim();
  const item = (id, deps, extra = {}) => ({
    id, deliverable: `Item ${id}.`, covers: ['R1'], scenarios: [], depends_on: deps,
    files: { create: [`lib/${id}.mjs`], modify: [] }, context: { read: [], facts: ['F1'], from_items: [] },
    interfaces: { produces: [], consumes: [] }, tests: [{ reason: 'non_trivial_logic', path: 't', name: 'n' }],
    checks: [{ kind: 'command', run: 'true' }], model: 'sonnet', tier: 'integration', rung: 'new code', rung_facts: ['F1'], ...extra,
  });
  const plan = {
    spec: { id: 's', sha256: sha }, base: 'abc', level: 'full',
    facts: [{ id: 'F1', claim: 'c', file: 'ref.txt', blob }],
    items: [
      item('W1', [], { tests: [{ scenario: 'S1', path: 't', name: 'n', asserts: [0, 1] }] }),
      item('W2', ['W1']), item('W3', ['W1'], { files: { create: ['lib/W3.mjs'], modify: ['package.json'] } }),
    ],
    review_focus: [{ input: 'i', expect: 'e', test_in: 'W1' }], approved: null,
  };
  const write = (p) => writeFileSync(join(dir, 'plan.json'), JSON.stringify(p, null, 2) + '\n');
  write(plan);
  const lint = () => cli('lint', 'plan', 'harness/specs/s');
  const hit = (rule) => lint().out.failures.filter((f) => f.rule === rule);
  const mutate = (fn) => { const p = structuredClone(plan); fn(p); write(p); };
  return { root, dir, cli, lint, hit, mutate, plan, write };
}

test('S7: a plan whose item context holds decisions ["D1"] and outcomes ["O1"] passes harness lint plan', () => {
  const f = fixture();
  f.mutate((p) => { Object.assign(p.items[0].context, { decisions: ['D1'], outcomes: ['O1'] }); });
  const r = f.lint();
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.equal(r.out.ok, true);
});

test('S1: plan lint fails directory and glob entries in files and spares a bracket path', () => {
  const f = fixture();
  mkdirSync(join(f.root, 'lib'));
  f.mutate((p) => { p.items[0].files = { create: ['assets/fonts/', 'test/*.test.mjs', 'app/[id]/page.tsx'], modify: ['lib'] }; });
  const got = f.hit('P4').map((x) => [x.pointer, x.message]);
  const msg = (kind, e) => `W1 files.${kind} entry ${e} is a directory or a glob: list the files one by one`;
  assert.deepEqual(got, [
    ['/items/0/files/create/0', msg('create', 'assets/fonts/')],
    ['/items/0/files/create/1', msg('create', 'test/*.test.mjs')],
    ['/items/0/files/modify/0', msg('modify', 'lib')],
  ]);
});

test('an approved spec yields a plan that passes lint and shows waves', () => {
  const f = fixture();

  // Then 0: plan.json passes each active plan rule; failures carry a JSON pointer.
  let r = f.lint();
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.equal(r.out.ok, true);
  f.mutate((p) => { p.items[0].model = 'opus'; });
  assert.match(f.hit('P6')[0].pointer, /^\/items\/0\/tier$/);
  f.write(f.plan);

  // Then 1: each requirement has a covering item; the later one has none.
  f.mutate((p) => { p.items.forEach((i) => { i.covers = ['R2']; }); });
  assert.ok(f.hit('P2').some((x) => x.message.includes('R1')));

  // Then 2 and 4: plan.html shows waves, critical path length and max width; R59 marks the dependency.
  f.write(f.plan);
  const html = readFileSync(f.cli('render', 'plan', 'harness/specs/s').out.path, 'utf8');
  assert.match(html, /Wave 1[\s\S]*Wave 2/);
  assert.doesNotMatch(html, /Wave 3/);
  assert.match(html, /critical path 2/);
  assert.match(html, /max parallel width 2/);
  assert.match(html, /adds dependency/);

  // Then 3: a fact with a changed blob makes P4 fail.
  writeFileSync(join(f.root, 'ref.txt'), 'two\n');
  r = f.lint();
  assert.equal(r.code, 1);
  assert.ok(r.out.failures.some((x) => x.rule === 'P4' && x.pointer === '/facts/0/blob'));
  writeFileSync(join(f.root, 'ref.txt'), 'one\n');

  // Then 5: an item without a rung fails the schema at that item (the other rules wait for a valid shape).
  f.mutate((p) => { delete p.items[1].rung; });
  assert.deepEqual(f.hit('L1').map((x) => [x.pointer, x.message]), [['/items/1', 'missing required property rung']]);

  // Then 6: an item that covers a later requirement fails P10.
  f.mutate((p) => { p.items[1].covers.push('R2'); });
  assert.deepEqual(f.hit('P10').map((x) => x.pointer), ['/items/1/covers/1']);

  // Then 7: new code without facts that rule out the higher rungs fails P11.
  f.mutate((p) => { p.items[2].rung_facts = []; });
  assert.deepEqual(f.hit('P11').map((x) => x.pointer), ['/items/2/rung_facts']);

  // Then 8: a then item without a test fails P5.
  f.mutate((p) => { p.items[0].tests[0].asserts = [0]; });
  assert.ok(f.hit('P5').some((x) => x.message.includes('then 1')));

  // Then 9: a review_focus entry naming an item without a test fails P5.
  f.mutate((p) => { p.items[1].tests = []; p.review_focus[0].test_in = 'W2'; });
  assert.deepEqual(f.hit('P5').map((x) => x.pointer), ['/review_focus/0/test_in']);

  // Then 10: P12 fails a reader item whose file the producer interfaces do not name; naming the path clears it.
  f.mutate((p) => { p.items[1].files.modify = ['lib/W1.mjs']; });
  assert.deepEqual(f.hit('P12').map((x) => x.pointer), ['/items/1/files/modify/0']);
  f.mutate((p) => { p.items[1].files.modify = ['lib/W1.mjs']; p.items[0].interfaces.produces = ['lib/W1.mjs: w1()']; });
  assert.deepEqual(f.hit('P12'), []);

  // P1: a plan hash that is not the spec's approved hash fails.
  f.mutate((p) => { p.spec.sha256 = '0'.repeat(64); });
  assert.deepEqual(f.hit('P1').map((x) => x.pointer), ['/spec/sha256']);
  // P3: a dependency cycle, and 2 items touching 1 file with no dependency path.
  f.mutate((p) => { p.items[0].depends_on = ['W2']; });
  assert.ok(f.hit('P3').some((x) => /depends on itself through a cycle/.test(x.message)));
  f.mutate((p) => { p.items[1].files.modify = ['package.json']; });
  assert.ok(f.hit('P3').some((x) => x.message === 'W2 and W3 both touch package.json with no dependency path'));
  // P9: a test needs a scenario or a reason (R41).
  f.mutate((p) => { delete p.items[1].tests[0].reason; });
  assert.deepEqual(f.hit('P9').map((x) => x.pointer), ['/items/1/tests/0']);
  // P11 (R76): a regression item lists a caller fact.
  f.mutate((p) => { p.items[1].tests[0].reason = 'regression'; p.items[1].context.facts = []; });
  assert.deepEqual(f.hit('P11').map((x) => x.pointer), ['/items/1/context/facts']);
  // waves(): W1 first, then W2 and W3 in parallel; the critical path has 2 items.
  assert.deepEqual(waves(f.plan), { waves: [['W1'], ['W2', 'W3']], criticalPath: ['W1', 'W2'], maxWidth: 2 });

  // Then 11: P13 fails a plan-phase answer that plan.approved.by does not name.
  f.write(f.plan);
  f.cli('intent', 'init', 'harness/specs/s', '--dictation', 'd');
  f.cli('intent', 'append', 'harness/specs/s', '--phase', 'plan', '--q', 'q', '--answer', 'a');
  const id = JSON.parse(readFileSync(join(f.dir, 'intent.json'), 'utf8')).rounds.at(-1).questions[0].id;
  f.cli('approve', 'plan', 'harness/specs/s', '--by', 'R9.Q9');
  assert.deepEqual(f.hit('P13').map((x) => x.pointer), ['/approved/by']);
  f.cli('approve', 'plan', 'harness/specs/s', '--by', `R9.Q9,${id}`);
  assert.deepEqual(f.hit('P13'), []);
  // An item may name the plan-phase answer that changed it instead (amended_by passes the schema and satisfies P13).
  const amended = structuredClone(f.plan);
  amended.items[1].amended_by = id;
  f.write(amended);
  f.cli('approve', 'plan', 'harness/specs/s', '--by', 'R9.Q9');
  assert.deepEqual(f.lint().out.failures, []);
});

// Accepted proposal gate-csv-stats-202610111837-1.1 (smoke 3): a plan cites the requirement each behavior implements and flags
// where it departs from that requirement, so gate 2 shows the conflict instead of the user finding it.
test('P14: a cited requirement is covered by its item; flags cite a spec requirement and show at gate 2', () => {
  const f = fixture();
  // An intent answer id (R3.Q1) is not a requirement citation.
  f.mutate((p) => { p.items[1].deliverable = 'Item W2 keeps header order (R1), as answer R3.Q1 says.'; p.flags = [{ kind: 'gap', text: 'No spec answer for empty input (R12.Q1); W2 prints nothing.' }]; });
  assert.equal(f.lint().out.ok, true, JSON.stringify(f.lint().out));

  f.mutate((p) => { p.items[1].deliverable = 'Item W2 sorts (R2).'; });
  assert.deepEqual(f.hit('P14').map((x) => [x.pointer, x.message]), [['/items/1', 'W2 cites R2, which is not in its covers']]);
  f.mutate((p) => { p.review_focus[0].expect = 'per R9'; p.flags = [{ kind: 'conflict', requirement: 'R7', text: 'x' }]; });
  assert.deepEqual(f.hit('P14').map((x) => x.pointer), ['/review_focus', '/flags/0']);
  // A conflict without its requirement fails the schema.
  f.mutate((p) => { p.flags = [{ kind: 'conflict', text: 'x' }]; });
  assert.ok(f.hit('L1').some((x) => x.pointer === '/flags/0'));

  f.mutate((p) => { p.flags = [{ kind: 'conflict', requirement: 'R1', text: 'Plan keeps --columns order; R1 says header order.' }]; });
  assert.equal(f.cli('render', 'plan', 'harness/specs/s').code, 0);
  const html = readFileSync(join(f.dir, 'plan.html'), 'utf8');
  assert.match(html, /Flags[\s\S]*conflict[\s\S]*R1[\s\S]*Plan keeps --columns order/);
});

const ids = (n) => Array.from({ length: n }, (_, k) => `R${k + 1}`);
const sentences = (n) => Array.from({ length: n }, (_, k) => `Step ${k + 1} runs.`).join(' ');
const sized = (id, covers, deps, files, n) => ({
  deliverable: sentences(n), covers: ids(covers), depends_on: ids(deps),
  files: { create: Array.from({ length: files }, (_, k) => `lib/${id}-${k}.mjs`), modify: [] },
});

test('S1: harness lint plan fails the item that breaches 4 plan.slice limits and spares W4', () => {
  const f = fixture();
  f.mutate((p) => {
    Object.assign(p.items[1], { id: 'W9', ...sized('W9', 11, 5, 9, 26) });
    Object.assign(p.items[2], { id: 'W4', ...sized('W4', 5, 2, 6, 36), depends_on: ['W1', 'W9'] });
  });
  const hits = f.hit('P15');
  assert.equal(f.lint().code, 1);
  assert.deepEqual(hits.map((x) => [x.pointer, x.message]), [['/items/1', 'W9 breaches 4 plan.slice limits: covers 11 over 6, depends_on 5 over 3, files 9 over 8, sentences 26 over 20']]);
});

test('S2: an item with 2 breaches gets no P15 failure', () => {
  const f = fixture();
  f.mutate((p) => { Object.assign(p.items[1], sized('W2', 22, 5, 6, 1)); });
  assert.deepEqual(f.hit('P15'), []);
});

test('S3: constitution plan.slice breach 2 makes the 2-breach item fail; a partial slice keeps baseline limits', () => {
  const f = fixture();
  f.mutate((p) => { Object.assign(p.items[1], sized('W2', 22, 5, 6, 1)); });
  writeFileSync(join(f.root, 'harness/constitution.json'), JSON.stringify({ plan: { slice: { breach: 2 } } }));
  assert.equal(f.lint().code, 1);
  assert.deepEqual(f.hit('P15').map((x) => x.message), ['W2 breaches 2 plan.slice limits: covers 22 over 6, depends_on 5 over 3']);
  // Each measure exactly at its limit, and covers 2 alone: other limits stay at baseline.
  f.mutate((p) => { Object.assign(p.items[1], sized('W2', 6, 3, 8, 20)); });
  assert.deepEqual(f.hit('P15'), []);
  writeFileSync(join(f.root, 'harness/constitution.json'), JSON.stringify({ plan: { slice: { covers: 2, breach: 1 } } }));
  assert.deepEqual(f.hit('P15').map((x) => x.message), ['W2 breaches 1 plan.slice limits: covers 6 over 2']);
});

test('S4: a lint-ignore.json entry drops the W9 P15 failure, lists it under ignored and logs it', () => {
  const f = fixture();
  f.mutate((p) => { Object.assign(p.items[1], { id: 'W9', ...sized('W9', 11, 5, 9, 26) }); });
  assert.equal(f.hit('P15').length, 1);
  const entry = { rule: 'P15', pointer: '/items/1', reason: 'R3.Q1' };
  writeFileSync(join(f.dir, 'lint-ignore.json'), JSON.stringify([entry]));
  const r = f.lint();
  assert.deepEqual(r.out.failures.filter((x) => x.rule === 'P15'), []);
  assert.deepEqual(r.out.ignored.map(({ rule, pointer }) => ({ rule, pointer })), [{ rule: 'P15', pointer: '/items/1' }]);
  const last = readFileSync(join(f.root, '.harness/lint.jsonl'), 'utf8').trim().split('\n').at(-1);
  assert.deepEqual(JSON.parse(last).ignored.map((x) => x.pointer), ['/items/1']);
  // An incomplete entry is an L1 failure at /ignore/0.
  writeFileSync(join(f.dir, 'lint-ignore.json'), JSON.stringify([{ rule: 'P15', pointer: '/items/1' }]));
  assert.ok(f.hit('L1').some((x) => x.pointer === '/ignore/0'));
});

test('S1: a plan with a note flag and no requirement passes lint and plan.html lists the note in its flags table', () => {
  const f = fixture();
  f.mutate((p) => { p.flags = [{ kind: 'note', text: 'W2 reuses the W1 parser.' }]; });
  assert.equal(f.lint().out.ok, true, JSON.stringify(f.lint().out));
  assert.equal(f.cli('render', 'plan', 'harness/specs/s').code, 0);
  const html = readFileSync(join(f.dir, 'plan.html'), 'utf8');
  assert.match(html, /Flags[\s\S]*note[\s\S]*W2 reuses the W1 parser/);
});
