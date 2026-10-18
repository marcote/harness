// harness onboard detect | apply <answers.json>  (R12, R15, R135-R137)
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, paths, readJson, writeJson } from '../io.mjs';

const IMPORT = '@harness/CLAUDE.md';
const bad = (m) => Object.assign(new Error(m), { exit: 2 });
const baseline = () => readJson(fileURLToPath(new URL('../../baseline/constitution.json', import.meta.url)));
const readSettings = (f) => {
  if (!existsSync(f)) return {};
  try { return readJson(f); } catch { throw bad('.claude/settings.json is not valid JSON; fix it first'); }
};

// Edit(./harness/specs/**): spec.json and plan.json are written before their gate, and the gate hashes them (smoke 3).
// Edit(./harness/glossary.json): /harness:spec writes each resolved term there (a headless spec in proto could not, 2026-10-11).
const RUN_ALLOW = ['Edit(./.harness/**)', 'Edit(./harness/specs/**)', 'Edit(./harness/glossary.json)', ...['add', 'commit', 'diff', 'show', 'log', 'status', 'worktree', 'merge', 'hash-object'].map((c) => `Bash(git ${c}:*)`)];

function detect(root) {
  const pkgFile = join(root, 'package.json');
  const scripts = existsSync(pkgFile) ? (readJson(pkgFile).scripts ?? {}) : {};
  const run = (s) => (s === 'test' ? 'npm test' : `npm run ${s}`);
  const commands = {};
  if (scripts.test) commands.test = run('test');
  if (scripts.typecheck) commands.typecheck = run('typecheck');
  commands.verify = ['test', 'typecheck'].filter((s) => scripts[s]).map(run).join(' && ');
  let trunk = 'main';
  try { trunk = git(['symbolic-ref', '--short', 'HEAD'], { cwd: root }); } catch { /* ponytail: not a repo or detached, trunk stays main; upgrade: report it */ }
  const settings = readSettings(join(root, '.claude/settings.json'));
  return {
    scripts: Object.keys(scripts),
    recommended: { commands, trunk, level: 'full', max_parallel: 4, worktree_setup: '' },
    claude_md: existsSync(join(root, 'CLAUDE.md')),
    settings: existsSync(join(root, '.claude/settings.json')),
    // R135: offered for disabling in project settings only.
    plugins: Object.entries(settings.enabledPlugins ?? {}).filter(([n, v]) => v && !n.startsWith('harness')).map(([n]) => n),
  };
}

// R11: at most 30 lines. Past that, the principles become 1 line of ids; their rules stay in the constitution.
export const claudeMd = (c) => {
  const head = ['# Harness rules', '', `Level: ${c.level}. Trunk: ${c.branching.trunk}. Source of truth: harness/constitution.json.`, '',
    '## Commands', ...Object.entries(c.commands).filter(([, v]) => v).map(([k, v]) => `- ${k}: \`${v}\``), '', '## Principles'];
  const each = c.principles.map((p) => `- ${p.id} (${p.enforced_by}): ${p.rule}`);
  const body = head.length + each.length <= 30 ? each : [`- ${c.principles.map((p) => p.id).join(', ')}: see harness/constitution.json.`];
  return [...head, ...body].join('\n') + '\n';
};

// R137 + R15: allow the constitution commands, harness, and (R183, J9) what a run needs without prompts: edits under
// .harness/ (worktrees, run state) and the git commands of implementers, reviewers and /harness:run. Existing entries stay.
const allowRules = (c) => [...new Set(Object.values(c.commands ?? {}).flatMap((v) => v.split('&&').map((x) => x.trim())).filter(Boolean))].map((x) => `Bash(${x})`).concat('Bash(harness:*)', ...RUN_ALLOW);

// An onboarded repo gets the allow rules a newer harness adds (smoke 3: a run stopped on rules its repo never got).
// Adds only the missing rules; the constitution and every existing entry stay.
function sync(root) {
  const p = paths(root);
  if (!existsSync(p.constitution)) throw bad('harness/constitution.json does not exist; run harness onboard apply first');
  const sf = join(root, '.claude/settings.json');
  const s = readSettings(sf);
  const have = new Set(s.permissions?.allow ?? []);
  const added = allowRules(readJson(p.constitution)).filter((r) => !have.has(r));
  if (!added.length) return { ok: true, wrote: [], allow_added: [] };
  s.permissions ??= {};
  s.permissions.allow = [...have, ...added];
  writeJson(sf, s);
  return { ok: true, wrote: ['.claude/settings.json'], allow_added: added };
}

function apply(root, file) {
  if (!file) throw bad('usage: harness onboard apply <answers.json>');
  const p = paths(root);
  if (existsSync(p.constitution)) throw bad('harness/constitution.json already exists; onboard does not overwrite it');
  const a = readJson(resolve(root, file));
  const rec = detect(root).recommended;
  const c = baseline();
  c.commands = { ...rec.commands, ...a.commands };
  if (!c.commands.test) throw bad('no test command: package.json has no test script; give answers.commands.test');
  c.commands.verify ||= c.commands.test;
  c.source = 'harness onboard';
  c.branching.trunk = a.trunk ?? rec.trunk;
  c.level = a.level ?? rec.level;
  c.run.max_parallel = a.max_parallel ?? rec.max_parallel;
  c.worktree.setup = a.worktree_setup ?? rec.worktree_setup;
  writeJson(p.constitution, c);
  writeFileSync(join(p.harness, 'CLAUDE.md'), claudeMd(c));
  // .harness/ is local run state (worktrees, lint log): git ignores all of it, so git status stays clean (P5: no write outside .harness/).
  mkdirSync(p.dot, { recursive: true });
  writeFileSync(join(p.dot, '.gitignore'), '*\n');

  // R136: keep existing content, add 1 import line (PF9: resolves relative to the importing file).
  const top = join(root, 'CLAUDE.md');
  const body = existsSync(top) ? readFileSync(top, 'utf8') : '';
  if (!body.split('\n').some((l) => l.trim() === IMPORT)) writeFileSync(top, body + (body && !body.endsWith('\n') ? '\n' : '') + IMPORT + '\n');

  const sf = join(root, '.claude/settings.json');
  const s = readSettings(sf);
  const want = allowRules(c);
  s.permissions ??= {};
  s.permissions.allow = [...new Set([...(s.permissions.allow ?? []), ...want])];
  // R135: disabling is opt-in via answers.disable_plugins, never overrides an existing entry.
  const kept = [];
  for (const n of a.disable_plugins ?? []) {
    s.enabledPlugins ??= {};
    if (n in s.enabledPlugins && s.enabledPlugins[n] !== false) kept.push(n);
    else s.enabledPlugins[n] = false;
  }
  writeJson(sf, s);
  return { ok: true, wrote: ['harness/constitution.json', 'harness/CLAUDE.md', 'CLAUDE.md', '.claude/settings.json'], allow_added: want, plugins_kept_enabled: kept };
}

export async function run([sub, arg], { root }) {
  if (sub === 'detect') return detect(root);
  if (sub === 'apply') return apply(root, arg);
  if (sub === 'sync') return sync(root);
  throw bad('usage: harness onboard detect | apply <answers.json> | sync');
}
