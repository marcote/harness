// harness plan direct <dir> --by <round id>
// D1: writes the generated one-item plan of a direct run and approves it through harness approve.
import { join, basename, resolve } from 'node:path';
import { readJson, writeJson, git, paths } from '../io.mjs';
import { assertApproved } from '../gate.mjs';
import { run as approve } from './approve.mjs';

export function run(args, { root }) {
  const [sub, dir] = args;
  const at = args.indexOf('--by');
  const by = at > 1 ? args[at + 1] : undefined;
  if (sub !== 'direct' || !dir || !by || by.startsWith('--')) {
    throw Object.assign(new Error('usage: harness plan direct <dir> --by <round id>'), { exit: 2 });
  }
  const specFile = join(root, dir, 'spec.json');
  assertApproved(specFile);
  const spec = readJson(specFile);
  const cons = readJson(paths(root).constitution);
  const ids = (a) => (a ?? []).map((x) => x.id);
  const plan = {
    mode: 'direct',
    spec: { id: basename(resolve(root, dir)), sha256: spec.approved.sha256 },
    base: git(['rev-parse', cons.branching.trunk], { cwd: root }),
    level: cons.level ?? 'full',
    items: [{
      id: 'W1', deliverable: spec.goal.text,
      covers: spec.requirements.filter((r) => r.priority === 'must').map((r) => r.id),
      scenarios: ids(spec.scenarios), depends_on: [],
      files: { create: [], modify: [] },
      context: { read: [], decisions: ids(spec.decisions), outcomes: ids(spec.outcomes) },
      interfaces: { produces: [], consumes: [] }, tests: [],
      checks: [{ kind: 'command', run: cons.commands.verify }], model: 'opus', tier: 'integration',
    }],
    approved: null,
  };
  writeJson(join(root, dir, 'plan.json'), plan);
  return { plan: `${dir}/plan.json`, ...approve(['plan', dir, '--by', by], { root }) };
}
