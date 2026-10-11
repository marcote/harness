import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runWorkflow } from './support/wf-stub.mjs';
import { lineKind } from '../lib/cmd/check.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const WF = fileURLToPath(new URL('../workflows/run.mjs', import.meta.url));
const LEVELS = JSON.parse(readFileSync(new URL('../baseline/levels.json', import.meta.url)));
const pexec = promisify(execFile);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const CLEAN = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [], cannot_verify: [], outside_fence: [] };

// Temp git repo with a constitution and an approved plan; each item creates <id>.mjs and test/<id>.test.mjs.
// .gitignore: begin refuses a root dirty with harness/memory or lessons.jsonl written earlier in the run (W13 concern).
function fixture(items) {
  const dir = mkdtempSync(join(tmpdir(), 'harness s5 '));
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
    calls.push({ type, label: o.label, model: o.model, effort: o.effort, d, prompt });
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

test('an approved plan runs to an audited report with 1 notification', async () => {
  const fx = fixture([['W1'], ['W2', ['W1']]]);
  const { dir } = fx;
  const vague = { severity: 'Important', file: 'W1.mjs', line: 2, what: 'export name W1 says nothing' };
  const wording = { severity: 'Minor', file: 'W1.mjs', line: 1, what: 'comment wording' };
  const { log, calls, stub } = agents(dir, {
    implement: (d) => {
      if (d.item.id !== 'W1' || d.fix_round) return;
      writeItem(d);
      return { status: 'DONE', concerns: [], skipped: [{ what: 'W1 caching', add_when: 'W1 runs in a hot loop' }] };
    },
    // The vague name survives 5 fix rounds, so the breaker rules on it (R35) and the report must list the ruling.
    review: (d) => (d.item.id === 'W1' ? { issues: [vague, wording] } : {}),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'keep the name W1', why: 'the plan names the export W1', cost_if_wrong: 'callers read a vague name', deviation: true })) }),
    final: { minor: [{ text: 'W1.mjs:1 comment wording', to: 'backlog' }] },
  });

  // The caller (/harness:run) writes the retro inputs before the run: 1 gate correction.
  const run = join(dir, '.harness/runs/r1');
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, 'corrections.json'), JSON.stringify(['plan gate: split W1']));
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  // The workflow itself renders report.html; deviation rulings reach it without any caller step.
  const own = readFileSync(join(run, 'report.html'), 'utf8');
  assert.ok(own.split('<h2>Deviations</h2>')[1].includes('keep the name W1'));
  // The caller (/harness:run, W14) then writes rulings.json from the result and renders again for the Rulings table.
  writeFileSync(join(run, 'rulings.json'), JSON.stringify({ rulings: result.rulings }));
  execFileSync(process.execPath, [BIN, 'render', 'report', '.harness/runs/r1'], { cwd: dir });

  for (const id of ['W1', 'W2']) {
    const ev = JSON.parse(readFileSync(join(run, `${id}.check.json`), 'utf8'));
    // then 0: check evidence with exit code 0.
    assert.ok(ev.checks.length && ev.checks.every((c) => c.exit === 0), id);
    // then 12: the new acceptance test failed on base and passes on the item head.
    assert.deepEqual(ev.red_at_base, [{ test: `test/${id}.test.mjs`, failed: true }]);
  }

  // then 1, 2: harness audit exits 0 and each scenario has 1 green acceptance test.
  const audit = log.find((l) => l.cmd === 'harness audit r1');
  assert.equal(audit.exit, 0);
  assert.deepEqual(audit.out.scenarios, [{ test: 'test/W1.test.mjs', exit: 0 }, { test: 'test/W2.test.mjs', exit: 0 }]);

  // then 5, 6: trunk is the spec branch head; spec branch and worktrees are gone.
  const finish = log.find((l) => l.cmd === 'harness finish r1');
  assert.equal(finish.exit, 0);
  assert.equal(git(dir, 'rev-parse', 'main'), finish.out.head);
  assert.equal(git(dir, 'for-each-ref', 'refs/heads/harness/', 'refs/heads/harness-wt/'), '');
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 1);

  // then 11: the Important finding has a refuter verdict before fix round 1, and the ledger keeps it.
  const at = (label) => calls.findIndex((c) => c.label === label);
  assert.ok(at('W1:refute') >= 0 && at('W1:refute') < at('implement:W1:fix1'));
  const [round1] = ledger(dir).filter((r) => r.item === 'W1');
  assert.deepEqual(round1.findings.map((f) => [f.severity, f.refuted, f.refutation]), [['Important', false, 'stands: read the cited line']]);

  // then 7: each ponytail comment names a ceiling and an upgrade path; its debt entry carries the upgrade as add_when.
  const debt = memory(dir).filter((e) => e.kind === 'debt');
  assert.equal(debt.length, 2);
  for (const e of debt) assert.deepEqual([/ceiling/.test(e.text), e.add_when], [true, 'a config map.']);

  // then 3, 8, 9, 10: the report lists rulings, deferred findings, debt, skipped with add_when, signals and backlog counts.
  const report = readFileSync(join(run, 'report.html'), 'utf8');
  const section = (h) => report.split(`<h2>${h}</h2>`)[1].split('<h2>')[0];
  for (const s of ['W1-F1', 'keep the name W1', 'callers read a vague name']) assert.ok(section('Rulings').includes(s), s);
  assert.ok(section('Deviations').includes('the plan names the export W1'));
  for (const s of ['W1 caching', 'W1 runs in a hot loop', 'Retro signals', 'Open backlog']) assert.ok(report.includes(s), s);
  assert.match(report, /[1-9]\d* minor/);
  assert.match(report, /2 debt/);
  const lesson = JSON.parse(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.equal(lesson.signals.find((s) => s.signal === 'gate-correction').value, 1);
  for (const s of lesson.signals) assert.ok(report.includes(s.signal) && report.includes(String(s.threshold)), s.signal);

  // then 13: lessons.jsonl has output tokens per phase.
  assert.deepEqual(lesson.budget, { items: 100, final: 100 });

  // then 4: the final message summarizes the run (R82: result, signals, max 3 skipped lines).
  assert.match(result.summary, /^run r1 \(full\): done\nmerged: W1, W2\ntrunk main at [0-9a-f]{40}\nrulings: 1 \(1 deviation\)\nsignals: .+\nreport: .+\nskipped: W1 caching \(add when W1 runs in a hot loop\)$/);
  assert.deepEqual(result.phases.map((p) => p.name), ['items', 'final', 'retro']);
});

test('each implementer concern gets a reviewer verdict and only unresolved concerns reach memory', async () => {
  const fx = fixture([['W1']]);
  const { dir } = fx;
  const concerns = ['uses a constant', 'W2 must know the export name', 'name may collide', 'timing unverified'];
  let reviews = 0;
  const { calls, stub } = agents(dir, {
    implement: (d) => { if (d.fix_round) return; writeItem(d); return { status: 'DONE_WITH_CONCERNS', concerns, skipped: [] }; },
    review: (d) => {
      const v = (concern, verdict) => ({ concern, verdict, why: `${verdict}: judged from the diff` });
      const round = reviews++;
      return { concern_verdicts: [v(concerns[0], 'resolved'), v(concerns[1], 'not_applicable'), v(concerns[2], round ? 'resolved' : 'finding')] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  // The reviewer context carries every implementer concern.
  assert.deepEqual(calls.find((c) => c.label === 'review:W1').d.concerns, concerns);
  // A finding verdict joins the findings and starts a fix round.
  const [round1] = ledger(dir).filter((r) => r.item === 'W1');
  assert.deepEqual(round1.findings.map((f) => [f.severity, f.text]), [['Important', 'concern: name may collide: finding: judged from the diff']]);
  assert.ok(calls.some((c) => c.label === 'implement:W1:fix1'));
  // Only the concern without a resolved or not_applicable verdict reaches memory.
  assert.deepEqual(memory(dir).filter((e) => e.kind === 'concern').map((e) => e.text), ['timing unverified']);
});

test('agents see the text of covered requirements, and a test ratio above the floor is a check finding', async () => {
  const fx = fixture([['W1']]);
  fx.plan.items[0].covers = ['R1'];
  const requirements = [{ id: 'R1', text: 'W1 exports 1.', priority: 'must' }, { id: 'R2', text: 'W1 caches.', priority: 'later' }];
  const testFile = (d) => join(d.worktree, 'test/W1.test.mjs');
  const { calls, stub } = agents(fx.dir, {
    implement: (d) => {
      if (d.fix_round) writeFileSync(testFile(d), readFileSync(testFile(d), 'utf8').replace(/(\/\/ pad\n)+/, ''));
      else { writeItem(d); writeFileSync(testFile(d), readFileSync(testFile(d), 'utf8') + '// pad\n'.repeat(45)); }
      git(d.worktree, 'commit', '-qam', `W1: ${d.fix_round ? 'trim' : 'pad'}`);
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx, { requirements }), stub);
  assert.equal(result.status, 'done', result.summary);
  const seen = (label) => calls.find((c) => c.label === label).d.requirements;
  for (const label of ['implement:W1', 'review:W1', 'final:review']) assert.deepEqual(seen(label), [{ id: 'R1', text: 'W1 exports 1.' }], label);
  // 49 test lines against 2 source lines: above the 40-line floor, so check sends it to the fix loop.
  assert.match(JSON.stringify(calls.find((c) => c.label === 'implement:W1:fix1').d.findings), /ratio 49:2 is above 1/);
});

test('refuter and adjudicator see the item, the final review diffs from the fork, a blocked final fixer fails the run', async () => {
  const fx = fixture([['W1']]);
  fx.plan.items[0].covers = ['R1'];
  const requirements = [{ id: 'R1', text: 'W1 exports 1.', priority: 'must' }];
  const { log, calls, stub } = agents(fx.dir, {
    implement: (d) => (d.item.id === 'final' ? { status: 'BLOCKED', concerns: ['cannot reach the file'], skipped: [] } : undefined),
    review: (d) => (calls.filter((c) => c.label === 'review:W1').length === 1 ? { issues: [{ severity: 'Important', file: 'W1.mjs', line: 1, what: 'x' }] } : {}),
    final: { minor: [{ text: 'W1.mjs:1 wording', to: 'fix' }] },
  });
  const { result } = await runWorkflow(WF, args(fx, { requirements }), stub);
  const refuter = calls.find((c) => c.type === 'refuter');
  assert.deepEqual([refuter.d.item.id, refuter.d.requirements], ['W1', [{ id: 'R1', text: 'W1 exports 1.' }]]);
  const fork = log.find((l) => l.cmd.startsWith('harness begin')).out.fork;
  assert.notEqual(fork, fx.plan.base);
  assert.match(calls.find((c) => c.label === 'final:review').prompt, new RegExp(`git diff ${fork}\\.\\.\\.`));
  assert.equal(calls.find((c) => c.label === 'final:fix').d.item.files.modify.includes('W1.mjs'), true);
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /final fix wave BLOCKED: cannot reach the file/);
});

test('a finish conflict with a moved trunk goes to the fixer, whose sync merge is fenced from trunk (R65)', async () => {
  const fx = fixture([['W1']]);
  const { log, stub } = agents(fx.dir, {
    implement: (d) => {
      if (d.item.id !== 'final') {
        // Given: trunk moves during the run, with a file the plan does not fence and a clashing W1.mjs.
        writeFileSync(join(fx.dir, 'W1.mjs'), 'export const W1 = 2;\n');
        writeFileSync(join(fx.dir, 'trunk.txt'), 'moved\n');
        git(fx.dir, 'add', 'W1.mjs', 'trunk.txt');
        git(fx.dir, 'commit', '-qm', 'trunk moved');
        return undefined;
      }
      // When: the fixer runs the merge the finding names and keeps the run's W1.mjs.
      const wt = join(fx.dir, '.harness/wt/spec-s');
      try { git(wt, 'merge', 'main'); } catch {}
      git(wt, 'checkout', '--ours', 'W1.mjs');
      git(wt, 'commit', '-qam', 'final: sync main');
      return { status: 'DONE', concerns: [], skipped: [] };
    },
  });
  const { result } = await runWorkflow(WF, args(fx), stub);
  assert.equal(result.status, 'done', result.summary);
  const finishes = log.filter((l) => l.cmd === 'harness finish r1');
  assert.deepEqual(finishes.map((l) => l.exit), [1, 0]);
  assert.deepEqual(finishes[0].out.finding.files, ['W1.mjs']);
  assert.ok(log.some((l) => l.cmd === 'harness check r1 --final --base main' && l.exit === 0));
  assert.equal(readFileSync(join(fx.dir, 'trunk.txt'), 'utf8'), 'moved\n');
});

test('fixtures and data under a test dir are neither test nor source lines', () => {
  const paths = new Set(['spec/x.mjs']);
  assert.deepEqual(['test/a.test.mjs', 'test/support/h.mjs', 'spec/x.mjs', 'test/fixtures/big.json', 'test/data/rows.csv', 'test/notes.md', 'lib/a.mjs', 'harness/memory/m.json'].map((f) => lineKind(f, paths)),
    ['test', 'test', 'test', null, null, null, 'src', null]);
});
