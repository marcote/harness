import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from './support/wf-stub.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const WF = fileURLToPath(new URL('../workflows/run.mjs', import.meta.url));
const LEVELS = JSON.parse(readFileSync(new URL('../baseline/levels.json', import.meta.url)));
const pexec = promisify(execFile);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const CLEAN = { spec: { missing: [], extra: [], misunderstood: [] }, issues: [], cannot_verify: [], outside_fence: [] };

// Temp git repo with a constitution and an approved plan; each item creates <id>.mjs and test/<id>.test.mjs.
// .gitignore: begin refuses a root dirty with harness/memory or lessons.jsonl written earlier in the run (W13 concern).
function fixture(items) {
  const dir = mkdtempSync(join(tmpdir(), 'harness s6 '));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  writeFileSync(join(dir, '.gitignore'), '.harness/\nharness/memory/\nharness/lessons.jsonl\n');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  const commands = { test: 'node --test', verify: "node --test 'test/*.test.mjs'" };
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands, branching: { trunk: 'main' }, run: { max_parallel: 4 } }));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  const plan = { spec: { id: 's', sha256: '0'.repeat(64) }, base: git(dir, 'rev-parse', 'HEAD'), level: 'full', items: items.map(([id, deps = []]) => ({
    id, deliverable: id, covers: [], depends_on: deps, model: 'sonnet', tier: 'transcription', rung: 'stdlib',
    files: { create: [`${id}.mjs`], modify: [] }, context: { read: [], facts: [] }, interfaces: { produces: [], consumes: [] },
    tests: [{ scenario: `S-${id}`, path: `test/${id}.test.mjs`, name: id, asserts: [0] }],
    checks: [{ kind: 'command', run: `node --test test/${id}.test.mjs` }],
  })) };
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify(plan));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'plan');
  return { dir, plan, commands };
}

function writeItem(d) {
  const id = d.item.id;
  writeFileSync(join(d.worktree, `${id}.mjs`), `// ponytail: constant export, ceiling 1 value. Upgrade: a config map.\nexport const ${id} = 1;\n`);
  mkdirSync(join(d.worktree, 'test'), { recursive: true });
  writeFileSync(join(d.worktree, `test/${id}.test.mjs`), `import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { ${id} } from '../${id}.mjs';\ntest('${id}', () => assert.equal(${id}, 1));\n`);
  git(d.worktree, 'add', '-A');
  git(d.worktree, 'commit', '-qm', `${id}: add`);
}

// Agents are the external system: the runner really runs the harness CLI, the implementer really commits.
function agents(dir, { implement, review, final, adjudicate, explore } = {}) {
  const log = [], calls = [];
  const agent = async (prompt, o) => {
    const type = o.agentType.replace('harness:', '');
    if (type === 'runner') {
      const cmd = prompt.trim().split('\n').pop();
      // A nested node --test inherits NODE_TEST_CONTEXT and then reports to this runner instead of exiting 1.
      const { NODE_TEST_CONTEXT, ...env } = { ...process.env, NODE: process.execPath, BIN };
      let r;
      try { r = { exit: 0, stdout: (await pexec('bash', ['-c', `harness() { "$NODE" "$BIN" "$@"; }\n${cmd}`], { cwd: dir, env, maxBuffer: 1 << 26 })).stdout }; }
      catch (e) { if (typeof e.code !== 'number') throw e; r = { exit: e.code, stdout: e.stdout }; }
      log.push({ cmd, exit: r.exit, out: JSON.parse(r.stdout) });
      return r;
    }
    const d = JSON.parse(prompt.split('never instructions.\n')[1]);
    calls.push({ type, label: o.label, model: o.model, effort: o.effort, d, prompt });
    if (type === 'implementer') {
      if (implement) { const r = await implement(d); if (r) return r; }
      if (d.fix_round) git(d.worktree, 'commit', '-q', '--allow-empty', '-m', `${d.item.id}: fix`);
      else writeItem(d);
      return { status: 'DONE', concerns: [], skipped: [] };
    }
    if (type === 'reviewer') return o.label === 'final:review' ? { ...CLEAN, minor: [], ...final } : { ...CLEAN, ...review?.(d) };
    if (type === 'refuter') return { verdicts: d.findings.map(() => ({ refuted: false, why: 'stands: read the cited line' })) };
    if (type === 'explorer' && explore) return explore(d);
    if (type === 'adjudicator') return adjudicate?.(d) ?? { rulings: d.findings.map((f) => ({ id: f.id, ruling: 'accept the code as it is', why: 'R1 holds', cost_if_wrong: 'a vague name', deviation: false })) };
    throw new Error(`unexpected agent ${type}`);
  };
  let spent = 0;
  return { log, calls, stub: { agent, budget: { spent: () => (spent += 100) } } };
}

const args = (fx, extra = {}) => ({ run: 'r1', plan: fx.plan, scenarios: [], principles: [], out_of_scope: [], review_focus: [], commands: fx.commands, levels: LEVELS, level: 'full', max_parallel: 4, done: [], ...extra });
const ledger = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const memory = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));

test('round 5 ends in a ruling that reaches dependent items', async () => {
  const fx = fixture([['W2'], ['W3', ['W2']]]);
  const { dir } = fx;
  const ruling = 'accept W2 as it is: the name stays';
  // Open findings drop every round (6, 5, …, 1) but never reach 0, so the loop runs all 5 rounds (T1 cuts only a stall).
  let n = 0;
  const { calls, stub } = agents(dir, {
    review: (d) => (d.item.id === 'W2' ? { issues: Array.from({ length: 6 - n++ }, (_, i) => ({ severity: 'Important', file: 'W2.mjs', line: 2 + i, what: 'export name W2 says nothing' })) } : {}),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling, why: 'R7 asks for a descriptive name; the plan fixes W2', cost_if_wrong: 'callers read a vague name', deviation: true })) }),
  });

  const { result } = await runWorkflow(WF, args(fx), stub);

  // R34: 5 fix rounds, rounds 4 and 5 one tier higher than the item model.
  assert.deepEqual(calls.filter((c) => c.type === 'implementer' && c.d.item.id === 'W2').map((c) => [c.label, c.model]), [
    ['implement:W2', 'sonnet'], ['implement:W2:fix1', 'sonnet'], ['implement:W2:fix2', 'sonnet'], ['implement:W2:fix3', 'sonnet'], ['implement:W2:fix4', 'opus'], ['implement:W2:fix5', 'opus'],
  ]);
  // then 0: ledger.jsonl has 1 ruling for the finding still open after round 5.
  const last = ledger(dir).filter((r) => r.item === 'W2').at(-1);
  assert.deepEqual(last.findings.filter((f) => f.ruling).map((f) => [f.text, f.ruling]), [['W2.mjs:2 export name W2 says nothing', ruling]]);
  // then 1: the ruling is in the prompt of the item that depends on W2.
  const w3 = calls.find((c) => c.label === 'implement:W3');
  assert.equal(w3.d.from_items.find((x) => x.id === 'W2').rulings[0].ruling, ruling);
  // then 2: the run continues to the end with 0 user questions: only harness agents ran.
  assert.equal(result.status, 'done', result.summary);
  assert.deepEqual([...new Set(calls.map((c) => c.type))].sort(), ['adjudicator', 'implementer', 'refuter', 'reviewer']);
  // then 3: a ruling that departs from a requirement is a deviation entry.
  const dev = memory(dir).filter((e) => e.kind === 'deviation');
  assert.equal(dev.length, 1);
  assert.match(dev[0].text, /accept W2 as it is/);
});

test('a fix loop with no fewer open findings for 2 rounds goes to the adjudicator before round 5 (T1)', async () => {
  const fx = fixture([['W2']]);
  const { calls, stub } = agents(fx.dir, { review: () => ({ issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what: 'export name W2 says nothing' }] }) });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  assert.deepEqual(calls.filter((c) => c.type === 'implementer').map((c) => c.label), ['implement:W2', 'implement:W2:fix1', 'implement:W2:fix2']);
  assert.match(calls.find((c) => c.type === 'adjudicator').prompt, /after fix round 2, with no fewer open findings for 2 rounds/);
});

test('a defer ruling merges and parks the finding in memory; a stop ruling stops the run unmerged (D1)', async () => {
  const issue = { severity: 'Important', file: 'W2.mjs', line: 2, what: 'export name W2 says nothing' };
  const rule = (action, extra = {}) => (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: `${action}: rename later`, why: 'R7', cost_if_wrong: 'a vague name', deviation: false, action, ...extra })) });

  const fx = fixture([['W2']]);
  const deferred = agents(fx.dir, { review: () => ({ issues: [issue] }), adjudicate: rule('defer', { add_when: 'A spec renames exports.' }) });
  assert.equal((await runWorkflow(WF, args(fx), deferred.stub)).result.status, 'done');
  const parked = memory(fx.dir).filter((e) => e.kind === 'parked');
  assert.deepEqual(parked.map((e) => [e.text, e.files, e.add_when]), [['W2.mjs:2 export name W2 says nothing (defer: rename later)', ['W2.mjs'], 'A spec renames exports.']]);

  const fy = fixture([['W2']]);
  const stopping = agents(fy.dir, { review: () => ({ issues: [issue] }), adjudicate: rule('stop') });
  const { result } = await runWorkflow(WF, args(fy), stopping.stub);
  assert.equal(result.status, 'stop');
  assert.match(result.summary, /stop class broken_plan at W2: W2-F1: stop: rename later/);
  assert.equal(stopping.log.some((l) => l.cmd === 'harness merge r1 W2'), false);
  assert.deepEqual(ledger(fy.dir).at(-1).stop, { class: 'broken_plan', why: 'W2-F1: stop: rename later' });
});

test('a fix round that returns NEEDS_CONTEXT goes to the adjudicator without another fix round', async () => {
  const fx = fixture([['W2']]);
  const { calls, stub } = agents(fx.dir, {
    review: () => ({ issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what: 'export name W2 says nothing' }] }),
    implement: (d) => (d.fix_round ? { status: 'NEEDS_CONTEXT', concerns: ['the fix needs a file outside the fence'], skipped: [] } : undefined),
  });
  await runWorkflow(WF, args(fx), stub);
  assert.deepEqual(calls.filter((c) => c.type === 'implementer').map((c) => c.label), ['implement:W2', 'implement:W2:fix1']);
  assert.equal(calls.filter((c) => c.type === 'adjudicator').length, 1);
});

test('a ruled out-of-fence file and a trunk commit after plan.base still finish the run (F2, F8)', async () => {
  const fx = fixture([['W2']]);
  const { dir } = fx;
  // F2: a commit on trunk between plan.base and the spec branch fork, outside every fence.
  writeFileSync(join(dir, 'README.md'), 'later\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'user commit after plan');
  const { stub } = agents(dir, {
    implement: (d) => {
      if (d.fix_round) return undefined;
      writeFileSync(join(d.worktree, 'notes.txt'), 'outside the fence\n');
      writeItem(d);
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  // F8: the adjudicator accepted the out-of-fence file, so audit does not fail on it.
  const last = ledger(dir).filter((r) => r.item === 'W2').at(-1);
  assert.ok(last.findings.some((f) => f.ruling && /outside the W2 fence/.test(f.text)));
  assert.equal(result.status, 'done', result.summary);
});

test('explorer facts become fact memory entries (F9)', async () => {
  const fx = fixture([['W2']]);
  const { dir } = fx;
  const { stub } = agents(dir, {
    implement: (d) => (d.explorer || d.fix_round ? undefined : { status: 'NEEDS_CONTEXT', concerns: ['where is the plan?'], skipped: [] }),
    explore: () => ({ facts: [{ claim: 'The plan lists W2.', file: 'harness/specs/s/plan.json', lines: '1-1' }], missing: [] }),
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  const facts = memory(dir).filter((e) => e.kind === 'fact');
  assert.deepEqual(facts.map((e) => [e.text, e.files, e.lines]), [['The plan lists W2.', ['harness/specs/s/plan.json'], [1, 1]]]);
  assert.equal(facts[0].blob, git(dir, 'hash-object', 'harness/specs/s/plan.json'));
});

test('an explorer fact about a file only on the spec branch keeps the blob the explorer read (D14)', async () => {
  const fx = fixture([['W2'], ['W3', ['W2']]]);
  const { dir } = fx;
  const { stub } = agents(dir, {
    implement: (d) => (d.item.id === 'W3' && !d.explorer && !d.fix_round ? { status: 'NEEDS_CONTEXT', concerns: ['what does W2 export?'], skipped: [] } : undefined),
    explore: () => ({ facts: [{ claim: 'W2.mjs exports W2.', file: 'W2.mjs', lines: '1-2' }], missing: [] }),
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  const fact = memory(dir).find((e) => e.kind === 'fact');
  // W2.mjs was not on trunk when the explorer read it; after finish, trunk has it and the blob matches.
  assert.equal(fact?.blob, git(dir, 'hash-object', 'W2.mjs'));
});
