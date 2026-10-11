// harness render spec|plan|report|constitution <path>. Prints {path} of the written HTML (R4).
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { renderSpec, renderPlan, renderReport, renderConstitution } from '../render.mjs';

// The CLI root, not the spec dir, locates proposals and memory: the harness's own spec lives outside harness/specs.
const KINDS = { spec: (d, root) => renderSpec(d, root), plan: (d, root) => renderPlan(d, { root }), report: (d) => renderReport(d) };

export function run([kind, target], { root }) {
  const usage = (m) => Object.assign(new Error(m), { exit: 2 });
  if (kind === 'constitution') return { path: renderConstitution(root) };
  if (!KINDS[kind] || !target) throw usage('usage: harness render spec|plan|report <dir> | constitution');
  const dir = resolve(root, target);
  if (!existsSync(dir)) throw usage(`path not found: ${target}`);
  return { path: KINDS[kind](dir, root) };
}
