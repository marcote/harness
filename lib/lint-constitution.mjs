// C1 / R147: each principle names a check that exists. Accepts a constitution object or a path to one.
// A check is: 'reviewer', 'harness check', an active lint rule id, a commands.<key>, or a file path inside the repo (test, hook script).
// ponytail: a path is checked for existence only, relative to the repo root (the file's git toplevel).
// Ceiling: a hook declared only inside settings.json is not found. Upgrade: also search .claude/settings.json hooks.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, git } from './io.mjs';

const RULES = readJson(fileURLToPath(new URL('../baseline/lint-rules.json', import.meta.url)));
const lintIds = new Set(RULES.filter((r) => r.status === 'active').map((r) => r.id));

export function lintConstitution(input, { root } = {}) {
  let c = input;
  if (typeof input === 'string') {
    c = readJson(input);
    // The repo root is the git toplevel of the file, so a constitution outside harness/ resolves its paths right.
    try { root ??= git(['rev-parse', '--show-toplevel'], { cwd: dirname(resolve(input)) }); } catch { root ??= dirname(dirname(resolve(input))); }
  }
  root ??= process.cwd();
  const cmds = c.commands ?? {};
  const failures = [];
  (c.principles ?? []).forEach((p, i) => {
    const check = String(p.check ?? ''), k = check.startsWith('commands.') && check.slice('commands.'.length);
    const path = resolve(root, check), inside = !relative(root, path).startsWith('..') && !isAbsolute(relative(root, path));
    const ok = ['reviewer', 'harness check'].includes(check) || lintIds.has(check) || (k && k in cmds && cmds[k] !== '') || (check && inside && existsSync(path));
    if (!ok) failures.push({ rule: 'C1', pointer: `/principles/${i}/check`, message: `principle ${p.id}: check ${JSON.stringify(p.check)} does not exist` });
  });
  return { ok: failures.length === 0, failures, warnings: [] };
}
