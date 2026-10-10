// harness render spec|plan|report|constitution <path>. Prints {path} of the written HTML (R4).
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { renderSpec, renderPlan, renderReport, renderConstitution } from '../render.mjs';

const KINDS = { spec: renderSpec, plan: renderPlan, report: renderReport };

export function run([kind, target], { root }) {
  const usage = (m) => Object.assign(new Error(m), { exit: 2 });
  if (kind === 'constitution') return { path: renderConstitution(root) };
  if (!KINDS[kind] || !target) throw usage('usage: harness render spec|plan|report <dir> | constitution');
  const dir = resolve(root, target);
  if (!existsSync(dir)) throw usage(`path not found: ${target}`);
  return { path: KINDS[kind](dir) };
}
