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
  const dir = mkdtempSync(join(tmpdir(), 'harness s7 '));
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
function agents(dir, { implement, review, final, adjudicate } = {}) {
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
    calls.push({ type, label: o.label, model: o.model, effort: o.effort, d });
    if (type === 'implementer') {
      if (implement) { const r = await implement(d); if (r) return r; }
      if (d.fix_round) git(d.worktree, 'commit', '-q', '--allow-empty', '-m', `${d.item.id}: fix`);
      else writeItem(d);
      return { status: 'DONE', concerns: [], skipped: [] };
    }
    if (type === 'reviewer') return o.label === 'final:review' ? { ...CLEAN, minor: [], ...final } : { ...CLEAN, ...review?.(d) };
    if (type === 'refuter') return { verdicts: d.findings.map(() => ({ refuted: false, why: 'stands: read the cited line' })) };
    if (type === 'adjudicator') return adjudicate?.(d) ?? { rulings: d.findings.map((f) => ({ id: f.id, ruling: 'accept the code as it is', why: 'R1 holds', cost_if_wrong: 'a vague name', deviation: false })) };
    throw new Error(`unexpected agent ${type}`);
  };
  let spent = 0;
  return { log, calls, stub: { agent, budget: { spent: () => (spent += 100) } } };
}

const args = (fx, extra = {}) => ({ run: 'r1', plan: fx.plan, scenarios: [], principles: [], out_of_scope: [], review_focus: [], commands: fx.commands, levels: LEVELS, level: 'full', max_parallel: 4, done: [], ...extra });
const ledger = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const memory = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));

test('an irreversible stop ends the run, runs retro and resumes at W3', async () => {
  const fx = fixture([['W1'], ['W2'], ['W3', ['W1', 'W2']]]);
  const { dir } = fx;
  const stop = { class: 'irreversible', why: 'W3 drops column users.email' };
  const first = agents(dir, { implement: (d) => (d.item.id === 'W3' ? { status: 'BLOCKED', concerns: [], skipped: [], stop } : undefined) });

  const { result } = await runWorkflow(WF, args(fx), first.stub);

  // then 0: the workflow ends; ledger.jsonl marks W1 and W2 complete with their merge commit.
  assert.equal(result.status, 'stop');
  assert.deepEqual(result.stop, { item: 'W3', ...stop });
  const recs = ledger(dir);
  assert.deepEqual(recs.filter((r) => r.commit).map((r) => r.item).sort(), ['W1', 'W2']);
  assert.deepEqual(recs.find((r) => r.item === 'W3').stop, stop);
  assert.equal(first.log.some((l) => /^harness (audit|finish)/.test(l.cmd)), false);
  // then 1: the final message names class irreversible.
  assert.match(result.summary.split('\n')[0], /stop class irreversible at W3/);
  // then 3: the retro phase runs after the stop, then the report renders.
  assert.deepEqual(first.log.slice(-2).map((l) => [l.cmd.split(' --')[0], l.exit]), [['harness retro r1', 0], ['harness render report .harness/runs/r1', 0]]);
  // The report names the stop, so a later session sees why the run halted.
  const report = () => readFileSync(join(dir, '.harness/runs/r1/report.html'), 'utf8');
  assert.match(report(), /Stopped at W3: irreversible\. W3 drops column users\.email/);
  // W18: lessons.jsonl is JSON lines; merge lessons come first, the retro lesson is last.
  assert.equal(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).run).at(-1), 'r1');

  // The user resolves the stop: W3's worktree and branch go (harness begin does not reuse them).
  git(dir, 'worktree', 'remove', '--force', join(dir, '.harness/wt/s-W3'));
  git(dir, 'branch', '-D', 'harness-wt/s-W3');
  // then 2: the next /run in the same session starts at W3; done comes from the ledger merge records.
  const second = agents(dir);
  // D13: prior holds the last record of every item, as run skill step 4 builds it; W3 reruns knowing why it stopped.
  const prior = [...new Set(recs.map((r) => r.item))].map((id) => recs.filter((r) => r.item === id).at(-1)).map(({ item, concerns, rulings, stop, findings }) => ({ item, concerns, rulings, stop, findings }));
  // J4: the user allowed the stop at resume; W3 gets that answer as its resolution.
  const resolution = { id: 'R9.Q1', text: 'Drop users.email: it is a copy of auth.email.' };
  prior.find((r) => r.item === 'W3').resolution = resolution;
  const again = await runWorkflow(WF, args(fx, { done: recs.filter((r) => r.commit).map((r) => r.item), prior }), second.stub);
  assert.equal(again.result.status, 'done', again.result.summary);
  assert.deepEqual(second.calls.find((c) => c.label === 'implement:W3').d.previous_attempt.stop, stop);
  assert.deepEqual(second.calls.find((c) => c.label === 'implement:W3').d.previous_attempt.resolution, resolution);
  assert.equal(second.calls.find((c) => c.label === 'implement:W3').d.from_items.length, 2);
  assert.equal(second.log.find((l) => l.cmd.startsWith('harness begin')).cmd, 'harness begin r1 W3 --from harness/s');
  assert.deepEqual(second.calls.filter((c) => c.type === 'implementer').map((c) => c.d.item.id), ['W3']);
  // W3's last record has no stop, so the report no longer shows one.
  assert.doesNotMatch(report(), /Stopped at/);
});

test('a resumed run starts from the ledger: rulings reach the report and dependent items, Minor findings reach the final triage (C6)', async () => {
  const fx = fixture([['W1'], ['W2', ['W1']]]);
  const { dir } = fx;
  const stop = { class: 'irreversible', why: 'W2 drops column users.email' };
  // Session 1: W1 merges through the breaker with a ruling, a concern and a Minor finding; W2 stops.
  const first = agents(dir, {
    implement: (d) => {
      if (d.item.id === 'W2') return { status: 'BLOCKED', concerns: [], skipped: [], stop };
      if (!d.fix_round) { writeItem(d); return { status: 'DONE', concerns: ['W1 concern'], skipped: [] }; }
      return undefined;
    },
    review: () => ({ issues: [{ severity: 'Important', file: 'W1.mjs', line: 1, what: 'vague name' }, { severity: 'Minor', file: 'W1.mjs', line: 1, what: 'W1 wording' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'keep W1', why: 'session 1 ruling', cost_if_wrong: 'a vague name', deviation: false })) }),
  });
  assert.equal((await runWorkflow(WF, args(fx), first.stub)).result.status, 'stop');
  git(dir, 'worktree', 'remove', '--force', join(dir, '.harness/wt/s-W2'));
  git(dir, 'branch', '-D', 'harness-wt/s-W2');

  // Session 2: done and prior come from the ledger, as run skill step 4 builds them.
  const recs = ledger(dir);
  const done = recs.filter((r) => r.commit).map((r) => r.item);
  const prior = done.map((id) => {
    const r = recs.filter((x) => x.item === id).at(-1);
    return { item: r.item, concerns: r.concerns, rulings: r.rulings, findings: r.findings.filter((f) => f.severity === 'Minor') };
  });
  const second = agents(dir);
  const again = await runWorkflow(WF, args(fx, { done, prior }), second.stub);
  assert.equal(again.result.status, 'done', again.result.summary);
  const w1 = second.calls.find((c) => c.label === 'implement:W2').d.from_items.find((x) => x.id === 'W1');
  assert.deepEqual(w1.concerns, ['W1 concern']);
  assert.equal(w1.rulings[0].why, 'session 1 ruling');
  assert.ok(second.calls.find((c) => c.label === 'final:review').d.deferred_minor.some((m) => m.item === 'W1' && /W1 wording/.test(m.text)));
  assert.ok(readFileSync(join(dir, '.harness/runs/r1/report.html'), 'utf8').split('<h2>Rulings</h2>')[1].includes('session 1 ruling'));
  assert.match(again.result.summary, /\nrulings: 1 \(0 deviation\)\n/);
});
