import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { lastError } from './support/last-error.mjs';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const cli = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, json: JSON.parse(r.stdout) };
};

test('an out-of-fence finding becomes an observation entry that the next spec sees', () => {
  const root = mkdtempSync(join(tmpdir(), 's13-'));
  spawnSync('git', ['init', '-q'], { cwd: root });
  const what = 'Rounding drops the last cent when a refund splits across 3 invoices.';
  mkdirSync(join(root, '.harness/runs/r1/W2'), { recursive: true });
  const review = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [], cannot_verify: [], outside_fence: [{ file: 'src/billing.ts', what }] };
  writeFileSync(join(root, '.harness/runs/r1/W2/review-0.json'), JSON.stringify(review));

  // When: harness record W2 runs with the W2 reviewer output.
  const rec = cli(root, 'record', 'r1', 'W2', '--level', 'full', '--status', 'DONE', '--round', 'review-0.json');
  assert.equal(rec.status, 0, JSON.stringify(rec.json));

  // Then 0: harness/memory has 1 observation entry with files src/billing.ts.
  const dir = join(root, 'harness/memory');
  const entries = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const obs = entries.filter((e) => e.kind === 'observation');
  assert.equal(obs.length, 1);
  assert.deepEqual(obs[0].files, ['src/billing.ts']);
  assert.equal(obs[0].status, 'open');
  const ledger = readFileSync(join(root, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n');
  assert.equal(ledger.length, 1);
  // The entry links back to its ledger record; the record does not list entry ids.
  assert.deepEqual([obs[0].origin.run, obs[0].origin.item, obs[0].evidence], ['r1', 'W2', ['ledger r1/W2']]);
  assert.equal(JSON.parse(ledger[0]).memory, undefined);

  // Then 1: a spec with a fact in src/billing.ts lists the entry in round 1 (harness memory match).
  const m = cli(root, 'memory', 'match', 'src/billing.ts');
  assert.equal(m.status, 0);
  assert.deepEqual(m.json.open.map((e) => e.id), [obs[0].id]);

  // Then 2: /spec <id> uses the entry text as dictation (harness memory show).
  const s = cli(root, 'memory', 'show', obs[0].id);
  assert.equal(s.status, 0);
  assert.equal(s.json.dictation, what);
  assert.deepEqual(s.json.files, ['src/billing.ts']); // D12: the dictation keeps where the problem is
});

// Fix round 1: harness check and harness audit through the CLI on a temp repo (R33, R37, R42, R43, R107).
test('check reports fence, red at base, line counts and comment debt; audit fails until evidence and ledger agree', () => {
  const root = mkdtempSync(join(tmpdir(), 's13 check '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => {
    const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
    return { status: r.status, json: JSON.parse(r.stdout) };
  };
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.com');
  g(root, 'config', 'user.name', 't');
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'README.md'), 'base\n');
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'init');
  const base = g(root, 'rev-parse', 'HEAD');
  const t = 't/sum.test.mjs';
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base, items: [
    { id: 'W1', files: { create: ['sum.mjs'], modify: [] }, tests: [{ scenario: 'S1', path: t }], checks: [{ kind: 'command', run: `node ${t}` }] },
  ] }));
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'plan');

  const begun = run('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(begun.status, 0, JSON.stringify(begun.json));
  const wt = begun.json.worktree;
  // Built by join so this file's own added lines carry no debt marker.
  const tag = ['ponytail', ':'].join('');
  // A ponytail comment that runs onto a second line, and a content line starting with ++ (diff line '+++c;').
  writeFileSync(join(wt, 'sum.mjs'), [
    `// ${tag} naive loop, upgrade:`,
    '// reduce over xs',
    `export const note = 'not a comment ${tag} stays out of debt';`,
    'let c = 0;',
    '++c;',
    `// ${tag} global counter`,
    'export const sum = (xs) => { let s = 0; for (const x of xs) s += x; return s; };',
  ].join('\n') + '\n');
  mkdirSync(join(wt, 't'));
  writeFileSync(join(wt, t), "import assert from 'node:assert';\nimport { sum } from '../sum.mjs';\nassert.equal(sum([1, 2]), 3);\n");
  writeFileSync(join(wt, 'stray.txt'), 'x\n');
  g(wt, 'add', '-A');
  g(wt, 'commit', '-qm', 'W1');

  // A failed debt write (read-only memory dir) still leaves the check evidence for audit.
  mkdirSync(join(root, 'harness/memory'), { recursive: true });
  chmodSync(join(root, 'harness/memory'), 0o500);
  assert.notEqual(run('check', 'r1', 'W1', '--base', base).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(root, '.harness/runs/r1/W1.check.json'), 'utf8')).debt, []);
  chmodSync(join(root, 'harness/memory'), 0o700);

  // R33: a file outside the fence is a finding, exit 1.
  const out = run('check', 'r1', 'W1', '--base', base);
  assert.equal(out.status, 1, JSON.stringify(out.json));
  const evidencePath = join(root, '.harness/runs/r1/W1.check.json');
  assert.equal('fence_outside' in out.json, false);
  assert.deepEqual(JSON.parse(readFileSync(evidencePath, 'utf8')).fence_outside, ['stray.txt']);

  g(wt, 'rm', '-q', 'stray.txt');
  g(wt, 'commit', '-qm', 'drop stray');
  const ok = run('check', 'r1', 'W1', '--base', base);
  assert.equal(ok.status, 0, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.checks, [{ run: `node ${t}`, exit: 0 }]);
  assert.deepEqual(JSON.parse(readFileSync(evidencePath, 'utf8')).fence_outside, []);
  // R42: the new acceptance test fails at base.
  assert.deepEqual(ok.json.red_at_base, [{ test: t, failed: true }]);
  // R43: added test and source lines.
  assert.deepEqual(ok.json.lines, { test: 3, src: 7 });
  // R107: each comment becomes 1 debt entry, with its continuation line; the string literal does not.
  // The '++c;' line is content, not a file header, so the second entry keeps its file and line.
  assert.equal(ok.json.debt.length, 2);
  const [debt, second] = ok.json.debt.map((id) => JSON.parse(readFileSync(join(root, 'harness/memory', `${id}.json`), 'utf8')));
  assert.equal(debt.kind, 'debt');
  assert.equal(debt.text, 'naive loop, upgrade: reduce over xs');
  assert.equal(debt.add_when, 'reduce over xs');
  assert.deepEqual(debt.files, ['sum.mjs']);
  assert.deepEqual([second.text, second.files, second.evidence[0]], ['global counter', ['sum.mjs'], 'sum.mjs:6']);
  assert.equal(readdirSync(join(root, 'harness/memory')).length, 2);
  // An unknown item is bad usage, exit 2 (P3).
  assert.equal(run('check', 'r1', 'W9', '--base', base).status, 2);

  // R37: audit fails while the evidence commit is unmerged and the ledger has no record.
  const bad = run('audit', 'r1');
  assert.equal(bad.status, 1, JSON.stringify(bad.json));
  const { data } = lastError(root, 'r1');
  assert.ok(data.problems.some((p) => /not reachable/.test(p)));
  assert.ok(data.problems.some((p) => /no ledger record/.test(p)));

  assert.equal(run('merge', 'r1', 'W1').status, 0);
  // A second merge has no item branch: a state error, not an integration finding.
  const again = run('merge', 'r1', 'W1');
  assert.equal(again.status, 1);
  assert.equal(again.json.finding, undefined);
  assert.match(lastError(root, 'r1').error, /no branch harness-wt\/s-W1: run harness begin r1 W1 first/);
  assert.equal(run('record', 'r1', 'W1', '--level', 'full', '--status', 'DONE').status, 0);
  const good = run('audit', 'r1');
  assert.equal(good.status, 0, JSON.stringify(good.json));
  assert.deepEqual(good.json.scenarios, [{ test: t, exit: 0 }]);
});
