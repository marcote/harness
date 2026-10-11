// harness lint spec|plan|constitution <path>. Each result is appended to .harness/lint.jsonl (R86).
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { appendJsonl, paths } from '../io.mjs';
import { lintSpec } from '../lint-spec.mjs';

const usage = (m) => Object.assign(new Error(m), { exit: 2 });
const lib = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url));

// plan and constitution linters arrive in later items; each exports its function and takes a path.
const LINTERS = {
  spec: async (p) => lintSpec(statSync(p).isDirectory() ? p : dirname(p)),
  plan: async (p) => (await load('lint-plan.mjs')).lintPlan(p),
  constitution: async (p) => (await load('lint-constitution.mjs')).lintConstitution(p),
};
async function load(f) {
  if (!existsSync(lib(f))) throw usage(`lib/${f} is not installed yet`);
  return import(pathToFileURL(lib(f)));
}

export const run = (args, ctx) => lint(args, ctx);

async function lint([scope, target], { root }) {
  if (!LINTERS[scope] || !target) throw usage('usage: harness lint spec|plan|constitution <path>');
  const path = resolve(root, target);
  if (!existsSync(path)) throw usage(`path not found: ${target}`);
  const result = await LINTERS[scope](path);
  appendJsonl(paths(root).lintLog, { ts: new Date().toISOString(), scope, path: target, ok: result.ok, failures: result.failures, warnings: result.warnings.length, ignored: result.ignored ?? [] });
  if (!result.ok) process.exitCode = 1;
  return result;
}
