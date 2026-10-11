// harness begin <run> <item> --from <spec branch>
// R62: creates the spec branch from the trunk head when absent. R46: one worktree per item from the spec branch head.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson } from '../io.mjs';
import { SPEC, NAME, ITEM_ID, usage, constitution, saveState, loadState, dirty, exists, sh, withLock, itemBranch, itemWorktree, specWorktree, worktreeOf } from '../git-run.mjs';

// Files the harness writes between items; they never block a begin or a merge, as check.mjs own() does.
// ponytail: a name list. Ceiling: a new harness-written file must be added here. Upgrade: one shared own() in git-run.mjs.
export const written = (f) => /^harness\/memory\//.test(f) || f === 'harness/lessons.jsonl' || f === 'harness/proposals.json';

export function run(args, { root }) {
  const [runId, item] = args;
  const at = args.indexOf('--from');
  const spec = at > 1 ? args[at + 1] : undefined;
  const slug = spec?.startsWith(SPEC) ? spec.slice(SPEC.length) : '';
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '') || !NAME.test(slug)) {
    return usage('harness begin <run> <item> --from harness/<slug>');
  }

  const files = dirty(root).filter((f) => !written(f));
  if (files.length) throw new Error(`dirty tree, commit or stash first: ${files.join(', ')}`);

  const c = constitution(root);
  const trunk = c.branching.trunk;
  const branch = itemBranch(slug, item);
  const worktree = itemWorktree(root, slug, item);

  // J3: a run is tied to the plan it started with; a new plan needs a new run (harness abandon drops the old one).
  const plan = readJson(join(paths(root).specs, slug, 'plan.json')).approved?.sha256;
  let started;
  try { started = loadState(root, runId).plan; } catch {}
  if (started && started !== plan) throw new Error(`run ${runId} was started with another plan: run harness abandon ${runId}, then start a new run`);

  // Parallel begins of 1 wave race on spec branch creation and on .git/worktrees: serialize the git part.
  const { base, fork } = withLock(root, () => {
    const specWt = specWorktree(root, slug);
    // At the root, a failed merge's reset would revert the files the harness writes there, and finish would refuse them as dirty.
    const elsewhere = worktreeOf(root, spec);
    if (elsewhere && !existsSync(specWt)) throw new Error(`${spec} is checked out at ${elsewhere}: switch that checkout to ${trunk}, the run keeps ${spec} in ${specWt}`);
    if (!exists(root, spec)) git(['worktree', 'add', '-b', spec, specWt, trunk], { cwd: root });
    else if (!existsSync(specWt)) git(['worktree', 'add', specWt, spec], { cwd: root });
    // fork: where the spec branch left trunk. Audit and the final check diff from it, so commits that landed on trunk
    // between plan.base and the fork (the approve commit, other specs' finishes) are not inside this run's fence.
    const fork = git(['merge-base', trunk, spec], { cwd: root });
    saveState(root, runId, { spec, slug, base: fork, ...(plan && { plan }) });
    git(['worktree', 'add', '-b', branch, worktree, spec], { cwd: root });
    return { base: git(['rev-parse', spec], { cwd: root }), fork };
  });

  const setup = c.worktree?.setup;
  if (setup) {
    const r = sh(setup, worktree);
    if (r.exit) throw new Error(`worktree.setup \`${setup}\` exited ${r.exit} in ${worktree}: ${r.output}`);
  }
  return { branch, worktree, base, fork };
}
