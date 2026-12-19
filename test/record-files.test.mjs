import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const cli = (dir, ...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
const put = (dir, files) => {
  mkdirSync(join(dir, '.harness/runs/r1/W1'), { recursive: true });
  for (const [name, v] of Object.entries(files)) writeFileSync(join(dir, '.harness/runs/r1/W1', name), typeof v === 'string' ? v : JSON.stringify(v));
};
const review = (issues) => ({ concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues, cannot_verify: [], outside_fence: [] });
const important = { id: 'W1-r0-1', severity: 'Important', file: 'a.mjs', line: 3, what: 'bad name' };
const minor = { id: 'W1-p0-1', severity: 'Minor', file: 'b.mjs', line: 1, what: 'drop the helper' };
const impl = { status: 'DONE', concerns: ['c1'], skipped: [{ what: 's1', add_when: 'a1' }] };
const ledger = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const memoryOf = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));

test('record builds the outcome from the named files only and prints only ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record files '));
  put(dir, {
    'impl-0-1.json': impl,
    'review-0.json': review([important]),
    'ponytail-0.json': review([minor]),
    'refute-0-1.json': { verdicts: [{ id: 'W1-r0-1', refuted: false, why: 'it is real' }] },
    'rulings-0.json': { rulings: [{ id: 'W1-r0-1', ruling: 'later', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'defer' }] },
    'review-1.json': 'not json',
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json',
    '--round', 'review-0.json,ponytail-0.json,refute-0-1.json', '--rulings', 'rulings-0.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(Object.keys(out).sort(), ['ledger', 'memory', 'open']);
  assert.match(out.ledger, /^r1-W1-[0-9a-f]{8}$/);
  assert.ok(out.memory.every((id) => /^[a-z]+-[0-9a-f]{8}$/.test(id)), out.memory.join());
  assert.deepEqual(out.open, []);
  assert.deepEqual(ledger(dir)[0].findings, [
    { id: 'W1-r0-1', severity: 'Important', text: 'a.mjs:3 bad name', files: ['a.mjs'], refuted: false, refutation: 'it is real', ruling: 'later' },
    { id: 'W1-p0-1', severity: 'Minor', text: 'b.mjs:1 drop the helper', files: ['b.mjs'] },
  ]);
  const mem = readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));
  assert.deepEqual(mem.map((e) => e.kind).sort(), ['concern', 'minor', 'parked', 'skipped']);
});

test('a tie of 2 refuters does not refute and joins both whys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record tie '));
  put(dir, {
    'impl-0-1.json': impl,
    'review-0.json': review([important]),
    'refute-0-1.json': { verdicts: [{ id: 'W1-r0-1', refuted: true, why: 'yes' }] },
    'refute-0-2.json': { verdicts: [{ id: 'W1-r0-1', refuted: false, why: 'no' }] },
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json',
    '--round', 'review-0.json,refute-0-1.json,refute-0-2.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(out.open, ['W1-r0-1']);
  assert.deepEqual(ledger(dir)[0].findings, [
    { id: 'W1-r0-1', severity: 'Important', text: 'a.mjs:3 bad name', files: ['a.mjs'], refuted: false, refutation: 'yes | no' },
  ]);
});

test('S3: with an Important review finding, an Important check finding and 1 refuter that refutes the review finding, only the review finding gets refuted and a refutation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record s3 '));
  put(dir, {
    'review-0.json': review([important]),
    'check.json': { findings: [{ id: 'W1-check', severity: 'Important', text: 'check failed', files: [] }] },
    'refute-0-1.json': { verdicts: [{ id: 'W1-r0-1', refuted: true, why: 'not real' }] },
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json,check.json,refute-0-1.json');
  assert.equal(code, 0, JSON.stringify(out));
  const [r, c] = ledger(dir)[0].findings;
  assert.deepEqual([r.id, r.refuted, r.refutation], ['W1-r0-1', true, 'not real']);
  assert.deepEqual([c.id, 'refuted' in c, 'refutation' in c], ['W1-check', false, false]);
  assert.deepEqual(out.open, ['W1-check']);
});

test('S2: a BLOCKED implementer stop with files keeps files [\'test/x.test.mjs\'] in the ledger stop', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record stop files '));
  put(dir, { 'impl-0-1.json': { status: 'BLOCKED', concerns: [], skipped: [], stop: { class: 'broken_plan', why: 'fence', files: ['test/x.test.mjs'] } } });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'BLOCKED', '--impl', 'impl-0-1.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(ledger(dir)[0].stop.files, ['test/x.test.mjs']);
});

test('an adjudicator stop ruling with files puts those files in the ledger stop', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record ruling files '));
  put(dir, {
    'review-0.json': review([important]),
    'rulings-0.json': { rulings: [{ id: 'W1-r0-1', ruling: 'amend the fence', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'stop', files: ['test/x.test.mjs'] }] },
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json', '--rulings', 'rulings-0.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(ledger(dir)[0].stop, { class: 'broken_plan', why: 'W1-r0-1: amend the fence', files: ['test/x.test.mjs'] });
});

test('S1: an impl file with a status note and no concerns gives a ledger record that keeps the note and no concern entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record notes '));
  put(dir, { 'impl-0-1.json': { status: 'DONE', concerns: [], skipped: [], notes: ['Committed as abc1234, full suite passes'] } });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(ledger(dir)[0].notes, ['Committed as abc1234, full suite passes']);
  assert.deepEqual(out.memory, []);
});

test('S10: lib/cmd/record.mjs exports no isOpen', async () => {
  const m = await import('../lib/cmd/record.mjs');
  assert.equal('isOpen' in m, false);
});

const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const begun = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');
  const b = cli(dir, 'begin', 'r1', 'W1', '--from', 'harness/s');
  writeFileSync(join(b.out.worktree, 'a.mjs'), 'x\n');
  g(b.out.worktree, 'add', '-A');
  g(b.out.worktree, 'commit', '-qm', 'W1');
  writeFileSync(join(dir, '.harness/runs/r1/W1.check.json'), JSON.stringify({ head: g(b.out.worktree, 'rev-parse', 'HEAD') }));
  return dir;
};

test('merge with an unrefuted Important finding records the round, writes no memory and does not merge', () => {
  const dir = begun('harness merge files ');
  const head = g(dir, 'rev-parse', 'harness/s');
  put(dir, { 'impl-0-1.json': impl, 'review-0.json': review([important, { ...minor, id: 'W1-r0-2' }]) });

  const { code, out } = cli(dir, 'merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json', '--round', 'review-0.json');
  assert.equal(code, 1, JSON.stringify(out));
  assert.deepEqual(out, { merged: false, open: ['W1-r0-1'], ledger: out.ledger });
  const rec = ledger(dir)[0];
  assert.equal(rec.id, out.ledger);
  assert.equal(rec.commit, undefined);
  assert.deepEqual(rec.findings.map((f) => f.id), ['W1-r0-1']);
  assert.equal(existsSync(join(dir, 'harness/memory')), false);
  assert.equal(g(dir, 'rev-parse', 'harness/s'), head);
});

test('merge whose current round holds only a refuted Important and a Minor finding merges and records both', () => {
  const dir = begun('harness merge refuted ');
  put(dir, {
    'impl-0-1.json': { status: 'DONE', concerns: [], skipped: [] },
    'review-0.json': review([important, { ...minor, id: 'W1-r0-2' }]),
    'refute-0-1.json': { verdicts: [{ id: 'W1-r0-1', refuted: true, why: 'not real' }] },
  });
  const { code, out } = cli(dir, 'merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json',
    '--round', 'review-0.json,refute-0-1.json');
  assert.equal(code, 0, JSON.stringify(out));
  assert.equal(out.merged, true);
  const rec = ledger(dir)[0];
  assert.equal(rec.commit, g(dir, 'rev-parse', 'harness/s'));
  assert.deepEqual(rec.findings.map((f) => [f.id, f.refuted]), [['W1-r0-1', true], ['W1-r0-2', undefined]]);
  const mem = readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));
  assert.deepEqual(mem.map((e) => [e.kind, e.text]), [['minor', 'b.mjs:1 drop the helper']]);
});

test('record final with --round finish.json and --fixed <minor id> records final-finish and closes the minor entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record final '));
  put(dir, { 'ponytail-0.json': review([minor]) });
  const first = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'ponytail-0.json');
  assert.equal(first.code, 0, JSON.stringify(first.out));
  const { out: m } = cli(dir, 'memory', 'minors', 'r1');
  assert.equal(m.ids.length, 1);
  mkdirSync(join(dir, '.harness/runs/r1/final'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/final/finish.json'), JSON.stringify({ findings: [{ id: 'final-finish', severity: 'Important', text: 'finish failed', files: [] }] }));
  const { code, out } = cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--round', 'finish.json', '--fixed', m.ids[0]);
  assert.equal(code, 0, JSON.stringify(out));
  assert.deepEqual(out.closed, m.ids);
  assert.deepEqual(ledger(dir).at(-1).findings.map((f) => f.id), ['final-finish']);
  assert.deepEqual(cli(dir, 'memory', 'minors', 'r1').out.ids, []);
});

test('S2: a minor recorded for W1 keeps the triage add_when and a minor recorded for final says the final fix wave fixes it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record minor add_when '));
  put(dir, { 'ponytail-0.json': review([minor]) });
  mkdirSync(join(dir, '.harness/runs/r1/final'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/final/ponytail-0.json'), JSON.stringify(review([{ ...minor, id: 'final-p0-1' }])));
  assert.equal(cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'ponytail-0.json').code, 0);
  assert.equal(cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--round', 'ponytail-0.json').code, 0);
  const addWhen = Object.fromEntries(readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8'))).map((e) => [e.origin.item, e.add_when]));
  assert.deepEqual(addWhen, { W1: 'The final review triages it: fix in the final wave or keep in backlog.', final: 'The final fix wave fixes it.' });
});

test('later-db8d7be1: a fix round that files a Minor at the file:line of an open minor of the same item joins its evidence; another line files a new minor', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record minor dedupe '));
  put(dir, { 'ponytail-0.json': review([minor]), 'ponytail-1.json': review([{ ...minor, id: 'W1-p1-1', what: 'still open' }, { ...minor, id: 'W1-p1-2', line: 9 }]) });
  assert.equal(cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'ponytail-0.json').code, 0);
  assert.equal(cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'ponytail-1.json').code, 0);
  const minors = memoryOf(dir).filter((e) => e.kind === 'minor').sort((a, b) => a.text.localeCompare(b.text));
  assert.deepEqual(minors.map((e) => e.text), ['b.mjs:1 drop the helper', 'b.mjs:9 drop the helper']);
  assert.deepEqual(minors[0].evidence, ['ledger r1/W1', 'ledger r1/W1: b.mjs:1 still open']);
});

// S10, R10: the outcome only comes from files.
test('record with --outcome and a JSON object exits 2 and writes no ledger record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record outcome '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  const { code } = cli(dir, 'record', 'r1', 'W1', '--outcome', JSON.stringify({ level: 'full', status: 'DONE' }));
  assert.equal(code, 2);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/ledger.jsonl')), false);
});

test('S1: a reviewer file without issues exits 2 with file review-0.json and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record s1 '));
  const { issues, ...noIssues } = review([]);
  put(dir, { 'review-0.json': noIssues });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json');
  assert.equal(code, 2);
  assert.equal(out.file, 'review-0.json');
  assert.equal(out.code, 'USAGE');
  assert.match(out.error_id, /^E-[0-9a-f]{8}$/);
  const errs = readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.match(errs.find((e) => e.id === out.error_id).error, /review-0\.json is invalid: .*issues/);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/ledger.jsonl')), false);
  assert.equal(existsSync(join(dir, 'harness/memory')), false);
});

test('S2: a ruling for no finding id blames rulings.json and a repeated id blames the later file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record s2 '));
  put(dir, {
    'review-0.json': review([important]),
    'ponytail-0.json': review([{ ...minor, id: 'W1-r0-1' }]),
    'rulings.json': { rulings: [{ id: 'W1-r0-9', ruling: 'later', why: 'w', cost_if_wrong: 'c', deviation: false, action: 'defer' }] },
  });
  const a = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json', '--rulings', 'rulings.json');
  assert.equal(a.code, 2);
  assert.equal(a.out.file, 'rulings.json');
  const b = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json,ponytail-0.json');
  assert.equal(b.code, 2);
  assert.equal(b.out.file, 'ponytail-0.json');
});

test('S4: a review finding id repeated by an added --error finding exits 2 and names the id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record s4 '));
  put(dir, { 'review-0.json': review([important]) });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json', '--error', 'W1-r0-1');
  assert.equal(code, 2);
  const errs = readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.match(errs.find((e) => e.id === out.error_id).error, /W1-r0-1/);
});

test('S7: memory minors leaves out entries the final triaged and final-origin entries, and --backlog refuses a minor of another run or a non-open minor', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record s7 '));
  mkdirSync(join(dir, 'harness/memory'), { recursive: true });
  for (const [id, item, run, status] of [['minor-m1', 'W1', 'r1', 'open'], ['minor-m2', 'W1', 'r1', 'open'], ['minor-m3', 'final', 'r1', 'open'], ['minor-m4', 'W1', 'r2', 'open'], ['minor-m5', 'W1', 'r1', 'done']]) {
    writeFileSync(join(dir, `harness/memory/${id}.json`), JSON.stringify({ id, kind: 'minor', status, text: id, files: ['a.mjs'], add_when: 'w', origin: { by: 'x', run, item }, evidence: ['e'] }));
  }
  assert.equal(cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--backlog', 'minor-m4').code, 2);
  assert.equal(cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--backlog', 'minor-m5').code, 2);
  const bad = cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--backlog', 'minor-m9');
  assert.equal(bad.code, 2);
  assert.equal(cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--backlog', 'minor-m2').code, 2);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/ledger.jsonl')), false);
  const r = cli(dir, 'record', 'r1', 'final', '--level', 'full', '--status', 'DONE', '--backlog', 'minor-m2');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.deepEqual(ledger(dir)[0].backlog, ['minor-m2']);
  assert.deepEqual(cli(dir, 'memory', 'minors', 'r1').out, { ids: ['minor-m1'], final: ['minor-m3'], concerns: [] });
});

test('S2: record after round 1 writes concern B and the round 1 cannot verify note as open concerns, and not concern A nor the round 0 note', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record last round '));
  put(dir, {
    'impl-0-1.json': { status: 'DONE', concerns: ['concern A'], skipped: [] },
    'impl-1-1.json': { status: 'DONE', concerns: ['concern B'], skipped: [] },
    'review-0.json': { ...review([]), cannot_verify: ['note 0'] },
    'review-1.json': { ...review([]), cannot_verify: ['note 1'] },
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json,impl-1-1.json',
    '--round', 'review-0.json', '--round', 'review-1.json');
  assert.equal(code, 0, JSON.stringify(out));
  const texts = memoryOf(dir).filter((e) => e.kind === 'concern').map((e) => e.text).sort();
  assert.deepEqual(texts, ['cannot verify: note 1', 'concern B']);
  assert.deepEqual(ledger(dir)[0].concerns.sort(), ['cannot verify: note 0', 'cannot verify: note 1', 'concern A', 'concern B']);
});

test('S5: a cannot verify entry has origin.by W1 reviewer and an explorer entry has origin.by W1 explorer', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness record origin '));
  put(dir, {
    'impl-0-1.json': { status: 'DONE', concerns: ['own concern'], skipped: [] },
    'explore-0.json': { facts: [], missing: ['the loader'] },
    'review-0.json': { ...review([]), cannot_verify: ['perf'] },
  });
  const { code, out } = cli(dir, 'record', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--impl', 'impl-0-1.json', '--explore', 'explore-0.json', '--round', 'review-0.json');
  assert.equal(code, 0, JSON.stringify(out));
  const by = Object.fromEntries(memoryOf(dir).filter((e) => e.kind === 'concern').map((e) => [e.text, e.origin.by]));
  assert.deepEqual(by, { 'own concern': 'W1 implementer', 'cannot verify: perf': 'W1 reviewer', 'explorer could not find: the loader': 'W1 explorer' });
});
