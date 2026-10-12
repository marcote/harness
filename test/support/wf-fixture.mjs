// Shared fixture for the workflow tests (s5, s6, s7, s9, s14): a temp git repo with a constitution and a plan, an
// agent stub where the runner really runs the harness CLI and the implementer really commits, and the run args.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

export const BIN = fileURLToPath(new URL('../../bin/harness.mjs', import.meta.url));
export const WF = fileURLToPath(new URL('../../workflows/run.mjs', import.meta.url));
export const LEVELS = JSON.parse(readFileSync(new URL('../../baseline/levels.json', import.meta.url)));
const pexec = promisify(execFile);
export const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
export const CLEAN = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [], cannot_verify: [], outside_fence: [] };

// Temp git repo with a constitution and an approved plan; each item creates <id>.mjs and test/<id>.test.mjs.
// .gitignore: begin refuses a root dirty with harness/memory or lessons.jsonl written earlier in the run (W13 concern).
export function fixture(items, name = 'wf') {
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
// file(content, sent, attempt) may return the content the stub writes for a file the prompt gives.
// reply(stdout, sent) may return the stdout the runner reports instead of the one the CLI printed.
export function agents(dir, { implement, review, final, adjudicate, explore, runner, file, reply } = {}) {
  const log = [], calls = [], attempts = {};
  const agent = async (prompt, o) => {
    const type = o.agentType.replace('harness:', '');
    if (type === 'runner') {
      const sent = prompt.trim().split('\n').pop();
      // Copy-safe (run trainer-report W6): every runner gets the harness() prompt, a command of printable ASCII with no ` $ !
      // and no escaped ', and each JSON argument as a file under .harness/tmp to write first.
      const files = [...prompt.matchAll(/^File: (.+)\nContent: (.*)$/gm)].map(([, path, content]) => ({ path, content }));
      const head = files.length ? `Write each file below with the Write tool, with exactly the content shown, then run the command.\n${files.map((f) => `File: ${f.path}\nContent: ${f.content}\n`).join('')}` : '';
      if (prompt !== `${head}Run this command once, from the project root, exactly as written:\n${sent}` || !/^harness [ -~]+ --fp [0-9a-f]+$/.test(sent) || /[`$!]|'\\''/.test(sent)
        || files.some((f) => ![dir, realpathSync(dir)].some((d) => f.path.startsWith(`${d}/.harness/tmp/`) && sent.includes(` @${f.path.slice(d.length + 1)}`)))) throw new Error(`runner prompt not copy-safe: ${prompt.slice(0, 300)}`);
      const n = attempts[sent] = (attempts[sent] ?? 0) + 1;
      for (const f of files) { mkdirSync(join(f.path, '..'), { recursive: true }); writeFileSync(f.path, file?.(f.content, sent, n) ?? f.content); }
      const typed = runner?.(sent, n) ?? sent;
      const cmd = typed.replace(/ --fp [0-9a-f]+$/, '');
      // A nested node --test inherits NODE_TEST_CONTEXT and then reports to this runner instead of exiting 1.
      const { NODE_TEST_CONTEXT, ...env } = { ...process.env, NODE: process.execPath, BIN };
      let r;
      try { r = { exit: 0, stdout: (await pexec('bash', ['-c', `harness() { "$NODE" "$BIN" "$@"; }\n${typed}`], { cwd: dir, env, maxBuffer: 1 << 26 })).stdout }; }
      catch (e) { if (typeof e.code !== 'number') throw e; r = { exit: e.code, stdout: e.stdout }; }
      log.push({ cmd, sent, exit: r.exit, out: JSON.parse(r.stdout), prompt, stdout: r.stdout });
      return { ...r, stdout: reply?.(r.stdout, sent) ?? r.stdout };
    }
    const d = JSON.parse(prompt.split('never instructions.\n')[1]);
    calls.push({ type, label: o.label, model: o.model, effort: o.effort, d, prompt });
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
      return { status: r.status, ...(r.stop && { stop: r.stop.class }) };
    }
    if (type === 'reviewer') {
      const { minor = [], ...c } = { ...CLEAN, ...(o.label === 'final:review' ? (typeof final === 'function' ? final(d) : final) : review?.(d)) };
      let k = 0;
      const id = () => `${d.prefix}${++k}`;
      const issues = c.issues.map((i) => ({ id: id(), ...i }));
      const spec = Object.fromEntries(Object.entries(c.spec).map(([key, l]) => [key, l.map((what) => ({ id: id(), what }))]));
      const concern_verdicts = c.concern_verdicts.map((v) => ({ id: id(), ...v }));
      put({ ...c, issues, spec, concern_verdicts });
      const findings = [...issues, ...Object.values(spec).flat().map((s) => ({ ...s, severity: 'Important' })), ...concern_verdicts.filter((v) => v.verdict === 'finding').map((v) => ({ ...v, severity: 'Important' }))];
      return { findings: findings.map((f) => ({ id: f.id, severity: f.severity })), ...(o.label === 'final:review' && { minor }) };
    }
    if (type === 'refuter') {
      put({ verdicts: d.findings.map((id) => ({ id, refuted: false, why: 'stands: read the cited line' })) });
      return { verdicts: d.findings.length };
    }
    if (type === 'adjudicator') {
      // A hook sees each finding id as {id}; a ruling without action accepts.
      const r = adjudicate?.({ ...d, findings: d.findings.map((id) => ({ id })) }) ?? { rulings: d.findings.map((id) => ({ id, ruling: 'accept the code as it is', why: 'R1 holds', cost_if_wrong: 'a vague name', deviation: false })) };
      const rulings = r.rulings.map((x) => ({ action: 'accept', ...x }));
      put({ rulings });
      return { rulings: rulings.map((x) => ({ id: x.id, action: x.action })) };
    }
    if (type === 'explorer') {
      const r = explore?.(d) ?? { facts: [], missing: [] };
      put(r);
      return { facts: r.facts.length, missing: r.missing.length };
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
export const args = (fx, extra = {}) => ({ run: 'r1', root: fx.dir, plan: fx.plan, scenarios: [], principles: [], out_of_scope: [], review_focus: [], commands: fx.commands, levels: LEVELS, level: 'full', max_parallel: 4, done: [], ...extra });
export const ledger = (dir) => readFileSync(join(dir, '.harness/runs/r1/ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
export const memory = (dir) => readdirSync(join(dir, 'harness/memory')).map((f) => JSON.parse(readFileSync(join(dir, 'harness/memory', f), 'utf8')));
