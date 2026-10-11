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
  const dir = mkdtempSync(join(tmpdir(), 'harness s9 '));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  writeFileSync(join(dir, '.gitignore'), '.harness/\nharness/memory/\nharness/lessons.jsonl\n');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  const commands = { test: 'node --test', verify: "node --test 'test/*.test.mjs'" };
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands, branching: { trunk: 'main' }, run: { max_parallel: 4 }, merge: { verify_max_seconds: 60 } }));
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
const lessons = (dir) => readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').flatMap((l) => JSON.parse(l).signals);
const memory = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));

test('independent items run in parallel worktrees and merge one at a time', async () => {
  const fx = fixture([['W1'], ['W2'], ['W3', ['W1', 'W2']]]);
  const { dir } = fx;
  // W1 and W2 each wait until both implementers are in flight; a serial scheduler times out here.
  const inFlight = new Set();
  let release;
  const both = new Promise((r) => { release = r; });
  const { log, calls, stub } = agents(dir, {
    implement: async (d) => {
      if (d.item.id === 'W3') return;
      inFlight.add(d.item.id);
      if (inFlight.size === 2) release();
      await Promise.race([both, new Promise((_, no) => setTimeout(() => no(new Error(`${d.item.id} ran alone`)), 20_000))]);
    },
  });

  const { result } = await runWorkflow(WF, args(fx, { max_parallel: 4 }), stub);
  assert.equal(result.status, 'done', result.summary);

  // then 0: W1 and W2 ran at the same time in 2 worktrees.
  assert.deepEqual([...inFlight].sort(), ['W1', 'W2']);
  const begins = log.filter((l) => l.cmd.startsWith('harness begin'));
  const wt = (p) => p.slice(p.indexOf('/.harness/wt/')); // tmpdir may resolve through /private
  assert.deepEqual(begins.slice(0, 2).map((b) => wt(b.out.worktree)).sort(), ['/.harness/wt/s-W1', '/.harness/wt/s-W2']);
  assert.deepEqual(calls.filter((c) => c.type === 'implementer').slice(0, 2).map((c) => wt(c.d.worktree)).sort(), ['/.harness/wt/s-W1', '/.harness/wt/s-W2']);
  // then 1: W3 starts after the W1 and W2 merges passed their checks.
  const at = (cmd) => log.findIndex((l) => l.cmd === cmd);
  for (const id of ['W1', 'W2']) {
    const m = log[at(`harness merge r1 ${id}`)];
    assert.deepEqual([m.exit, m.out.merged, m.out.checks.every((c) => c.exit === 0)], [0, true, true]);
    assert.ok(at(`harness merge r1 ${id}`) < at('harness begin r1 W3 --from harness/s'));
  }
  // then 2: ledger.jsonl has 1 merge record per item.
  assert.deepEqual(ledger(dir).filter((r) => r.commit).map((r) => r.item).sort(), ['W1', 'W2', 'W3']);
  // then 3: item branches start with harness-wt/.
  assert.deepEqual(begins.map((b) => b.out.branch).sort(), ['harness-wt/s-W1', 'harness-wt/s-W2', 'harness-wt/s-W3']);
  // then 4: each merge reports verify seconds, and lessons.jsonl holds one verify-seconds signal per merge.
  for (const id of ['W1', 'W2', 'W3']) assert.equal(typeof log[at(`harness merge r1 ${id}`)].out.verify.seconds, 'number');
  assert.equal(lessons(dir).filter((s) => s.signal === 'verify-seconds').length, 3);
});

test('a last verify time over merge.verify_max_seconds is skipped and recorded with both times', async () => {
  const fx = fixture([['W1']]);
  const { dir } = fx;
  writeFileSync(join(dir, 'harness/lessons.jsonl'), JSON.stringify({ run: 'old', at: 'x', signals: [{ signal: 'verify-seconds', value: 99, threshold: 60, crossed: false }] }) + '\n');
  const { log, stub } = agents(dir);
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  assert.deepEqual(log.find((l) => l.cmd === 'harness merge r1 W1').out.verify, { skipped: true, measured: 99, max: 60 });
  assert.deepEqual(lessons(dir).filter((s) => s.signal === 'verify-skipped').map((s) => [s.value, s.threshold]), [[99, 60]]);
});
