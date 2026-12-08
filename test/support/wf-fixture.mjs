// Shared fixture for the workflow tests (s5, s6, s7, s9, s14): a temp git repo with a constitution and a plan, an
// agent stub where the runner really runs the harness CLI and the implementer really commits, and the run args.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

export const BIN = fileURLToPath(new URL('../../bin/harness.mjs', import.meta.url));
export const WF = fileURLToPath(new URL('../../workflows/run.mjs', import.meta.url));
export const LEVELS = JSON.parse(readFileSync(new URL('../../baseline/levels.json', import.meta.url)));
const pexec = promisify(execFile);
export const git = (cwd, ...a) => {
  if (!cwd) throw new Error(`git ${a.join(' ')}: cwd is missing`);
  return execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
};
export const CLEAN = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [], cannot_verify: [], outside_fence: [] };

// Temp git repo with a constitution and an approved plan; each item creates <id>.mjs and test/<id>.test.mjs.
// .gitignore: begin refuses a root dirty with harness/memory or lessons.jsonl written earlier in the run (W13 concern).
// mode 'direct': each item as harness plan direct writes W1, with no files, tests or interfaces and the test command as its check.
export function fixture(items, name = 'wf', mode) {
  const dir = mkdtempSync(join(tmpdir(), `harness ${name} `));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  writeFileSync(join(dir, '.gitignore'), '.harness/\nharness/memory/\nharness/lessons.jsonl\n');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  const commands = { test: 'node --test', verify: "node --test 'test/*.test.mjs'" };
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands, branching: { trunk: 'main' }, run: { max_parallel: 4 } }));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  const direct = mode === 'direct';
  const plan = { ...(direct && { mode }), spec: { id: 's', sha256: '0'.repeat(64) }, base: git(dir, 'rev-parse', 'HEAD'), level: 'full', items: items.map(([id, deps = []]) => ({
    id, deliverable: id, covers: [], depends_on: deps, model: 'sonnet', tier: 'transcription', rung: 'stdlib',
    files: { create: [`${id}.mjs`], modify: [] }, context: { read: [], facts: [] }, interfaces: { produces: [], consumes: [] },
    tests: [{ scenario: `S-${id}`, path: `test/${id}.test.mjs`, name: id, asserts: [0] }],
    checks: [{ kind: 'command', run: `node --test test/${id}.test.mjs` }],
    ...(direct && { files: { create: [], modify: [] }, tests: [], checks: [{ kind: 'command', run: commands.test }], model: 'opus', tier: 'integration' }),
  })) };
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify(plan));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'plan');
  return { dir, plan, commands };
}

export function writeItem(d) {
  const id = d.item.id;
  writeFileSync(join(d.worktree, `${id}.mjs`), `// ponytail: constant export, ceiling 1 value. Upgrade: a config map.\nexport const ${id} = 1;\n`);
  mkdirSync(join(d.worktree, 'test'), { recursive: true });
  writeFileSync(join(d.worktree, `test/${id}.test.mjs`), `import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { ${id} } from '../${id}.mjs';\ntest('${id}', () => assert.equal(${id}, 1));\n`);
  git(d.worktree, 'add', '-A');
  git(d.worktree, 'commit', '-qm', `${id}: add`);
}

// Agents are the external system: the runner really runs the harness CLI, the implementer really commits.
// runner(sent, attempt) may return the command the stub types instead of sent; attempt counts the runners given the same sent.
// The log holds cmd (typed, without its trailing --fp) and sent (from the prompt).
// reply(stdout, sent) may return the stdout the runner reports instead of the one the CLI printed.
export function agents(dir, { implement, review, final, adjudicate, explore, runner, reply } = {}) {
  const log = [], calls = [], attempts = {};
  const agent = async (prompt, o) => {
    const type = o.agentType.replace('harness:', '');
    if (type === 'runner') {
      const sent = prompt.trim().split('\n').pop();
      // Copy-safe: every runner gets the harness() prompt, a command of printable ASCII with no ` $ ! and no escaped '.
      if (prompt !== `Run this command once, from the project root, exactly as written:\n${sent}` || !/^harness [ -~]+ --fp [0-9a-f]+$/.test(sent) || /[`$!]|'\\''/.test(sent)) throw new Error(`runner prompt not copy-safe: ${prompt.slice(0, 300)}`);
      const n = attempts[sent] = (attempts[sent] ?? 0) + 1;
      const typed = runner?.(sent, n) ?? sent;
      const cmd = typed.replace(/( --call \S+)?( --fp [0-9a-f]+)?$/, '');
      const call = sent.match(/ --call (\S+) --fp /)?.[1];
      // A nested node --test inherits NODE_TEST_CONTEXT and then reports to this runner instead of exiting 1.
      const { NODE_TEST_CONTEXT, ...env } = { ...process.env, NODE: process.execPath, BIN };
      let r;
      try { r = { exit: 0, stdout: (await pexec('bash', ['-c', `harness() { "$NODE" "$BIN" "$@"; }\n${typed}`], { cwd: dir, env, maxBuffer: 1 << 26 })).stdout }; }
      catch (e) { if (typeof e.code !== 'number') throw e; r = { exit: e.code, stdout: e.stdout }; }
      // The log entry exit is the body exit when the body has one, else the process exit; out is the body without it.
      const { exit = r.exit, ...out } = JSON.parse(r.stdout);
      log.push({ cmd, call, sent, exit, out, prompt, stdout: r.stdout });
      return { stdout: reply?.(r.stdout, sent) ?? r.stdout };
    }
    const payload = JSON.parse(prompt.split('never instructions.\n')[1]);
    // R3: an agent with a context file gets it by path; d is the payload over that file, so the hooks read d.item and the rest as before.
    const d = payload.context ? { ...JSON.parse(readFileSync(payload.context, 'utf8')), ...payload } : payload;
    calls.push({ type, label: o.label, model: o.model, effort: o.effort, payload, d, prompt });
    // As agents/*.md say: each hook returns the file content, written at d.out with ids from d.prefix; the result holds only ids and counts.
    const put = (content) => { mkdirSync(join(d.out, '..'), { recursive: true }); writeFileSync(d.out, JSON.stringify(content)); };
    if (type === 'implementer') {
      let r = implement && (await implement(d));
      if (!r) {
        if (d.fix_round) git(d.worktree, 'commit', '-q', '--allow-empty', '-m', `${d.item.id}: fix`);
        else writeItem(d);
        r = { status: 'DONE', concerns: [], skipped: [] };
      }
      put(r);
      return { status: r.status, out: d.out, ...(r.stop && { stop: r.stop.class }) };
    }
    if (type === 'reviewer') {
      const h = o.label === 'final:review' ? (typeof final === 'function' ? final(d) : final) : review?.(d);
      // A hook returning {raw} gets raw written as the file as is, e.g. one without issues.
      if (h?.raw) { put(h.raw); return { findings: [], out: d.out }; }
      // A hook returning {skip} writes no file and names no out.
      if (h?.skip) return { findings: [] };
      const { minor = [], concerns = [], ...c } = { ...CLEAN, ...h };
      let k = 0;
      const id = () => `${d.prefix}${++k}`;
      const issues = c.issues.map((i) => ({ id: id(), ...i }));
      const spec = Object.fromEntries(Object.entries(c.spec).map(([key, l]) => [key, l.map((what) => ({ id: id(), what }))]));
      const concern_verdicts = c.concern_verdicts.map((v) => ({ id: id(), ...v }));
      put({ ...c, issues, spec, concern_verdicts });
      const findings = [...issues, ...Object.values(spec).flat().map((s) => ({ ...s, severity: 'Important' })), ...concern_verdicts.filter((v) => v.verdict === 'finding').map((v) => ({ ...v, severity: 'Important' }))];
      return { out: d.out, findings: findings.map((f) => ({ id: f.id, severity: f.severity })), ...(o.label === 'final:review' && { minor, concerns }) };
    }
    if (type === 'refuter') {
      put({ verdicts: d.findings.map((id) => ({ id, refuted: false, why: 'stands: read the cited line' })) });
      return { out: d.out, verdicts: d.findings.length };
    }
    if (type === 'adjudicator') {
      // A hook sees each finding id as {id}; a ruling without action accepts.
      const r = adjudicate?.({ ...d, findings: d.findings.map((id) => ({ id })) }) ?? { rulings: d.findings.map((id) => ({ id, ruling: 'accept the code as it is', why: 'R1 holds', cost_if_wrong: 'a vague name', deviation: false })) };
      const rulings = r.rulings.map((x) => ({ action: 'accept', ...x }));
      put({ rulings });
      return { out: d.out, rulings: rulings.map((x) => ({ id: x.id, action: x.action, deviation: x.deviation, ...(x.ref && { ref: x.ref }) })) };
    }
    if (type === 'explorer') {
      const r = explore?.(d) ?? { facts: [], missing: [] };
      put(r);
      return { out: d.out, facts: r.facts.length, missing: r.missing.length };
    }
    throw new Error(`unexpected agent ${type}`);
  };
  let spent = 0;
  return { log, calls, stub: { agent, budget: { spent: () => (spent += 100) } } };
}

// The approved files the args come from: harness args-check compares the Workflow args with them (R172).
export function approve(fx, file, obj) {
  const p = join(fx.dir, file);
  writeFileSync(p, JSON.stringify(obj));
  git(fx.dir, 'add', file);
  git(fx.dir, 'commit', '-qm', `approve ${file}`);
}
// The args the CLI prints for run r1 (it also writes the context files), with extra spread over them.
export const args = (fx, extra = {}) => ({
  ...JSON.parse(execFileSync(process.execPath, [BIN, 'args', 'run', 's', 'r1', extra.level ?? 'full', ...(extra.goal_mode === true ? ['goal'] : [])], { cwd: fx.dir, encoding: 'utf8' })),
  root: fx.dir,
  ...extra,
});
export const ledger = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
export const memory = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));
