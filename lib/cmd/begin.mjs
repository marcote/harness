// harness begin <run> <item> --from <spec branch>
// R62: creates the spec branch from the trunk head when absent. R46: one worktree per item from the spec branch head.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson, readJsonl } from '../io.mjs';
import { SPEC, planChangedError, NAME, ITEM_ID, usage, constitution, saveState, loadState, statePath, dirty, exists, sh, withLock, itemBranch, itemWorktree, specWorktree, worktreeOf, written } from '../git-run.mjs';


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

  dropEndedCalls(root, runId);
  // R6: an earlier attempt's findings files never join a new outcome.
  rmSync(join(paths(root).runs, runId, item), { recursive: true, force: true });

  const c = constitution(root);
  const trunk = c.branching.trunk;
  const branch = itemBranch(slug, item);
  const worktree = itemWorktree(root, slug, item);

  // J3: a run is tied to the plan it started with; a new plan needs a new run (harness abandon drops the old one).
  const plan = readJson(join(paths(root).specs, slug, 'plan.json')).approved?.sha256;
  let started;
  // No state file means a fresh run, so there is no plan to compare; an unreadable one throws (debt-359a913e).
  if (existsSync(statePath(root, runId))) started = loadState(root, runId).plan;
  if (started && started !== plan) throw planChangedError(runId);

  // Parallel begins of 1 wave race on spec branch creation and on .git/worktrees: serialize the git part.
  const { base, fork, kept } = withLock(root, () => {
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
    // R170 (run trainer-report W6): an attempt that ended on a run error after commits of its own keeps its branch, so the
    // resume finishes that work instead of redoing it. Any other branch left by an earlier attempt is replaced.
    const kept = exists(root, branch) && runError(root, runId, item) ? Number(git(['rev-list', '--count', `${spec}..${branch}`], { cwd: root })) : 0;
    if (kept) {
      if (!existsSync(worktree)) git(['worktree', 'add', worktree, branch], { cwd: root });
      return { base: git(['merge-base', spec, branch], { cwd: root }), fork, kept };
    }
    if (existsSync(worktree)) git(['worktree', 'remove', '--force', worktree], { cwd: root });
    if (exists(root, branch)) git(['branch', '-D', branch], { cwd: root });
    git(['worktree', 'add', '-b', branch, worktree, spec], { cwd: root });
    return { base: git(['rev-parse', spec], { cwd: root }), fork };
  });

  const setup = c.worktree?.setup;
  if (setup && !kept) {
    const r = sh(setup, worktree);
    if (r.exit) {
      // Drop the item worktree and branch, so a second begin of the item starts clean instead of hitting 'already exists'.
      withLock(root, () => { git(['worktree', 'remove', '--force', worktree], { cwd: root }); git(['branch', '-D', branch], { cwd: root }); });
      throw new Error(`worktree.setup \`${setup}\` exited ${r.exit} in ${worktree} (worktree removed): ${r.output}`);
    }
  }
  return { branch, worktree, base, fork, ...(kept && { kept }) };
}

// debt-b3c501b2: a stored call line is replayed only inside its own run. Once that run is delivered or abandoned, its
// lines in .harness/calls go. Finish cannot drop them itself: a lost finish output is read back with --replay.
function dropEndedCalls(root, runId) {
  const dir = join(paths(root).dot, 'calls');
  if (!existsSync(dir)) return;
  const ended = new Map();
  const over = (r) => {
    const runDir = join(paths(root).runs, r);
    if (existsSync(join(runDir, 'abandoned.json'))) return true;
    const slug = existsSync(statePath(root, r)) && readJson(statePath(root, r)).slug;
    const delivered = slug && join(paths(root).specs, slug, 'delivered.json');
    return !!delivered && existsSync(delivered) && readJson(delivered).run === r;
  };
  for (const f of readdirSync(dir)) {
    const r = f.split('.')[0];
    if (r === runId) continue;
    // An unreadable state or delivered file keeps the lines: a begin never fails on another run's files.
    if (!ended.has(r)) { try { ended.set(r, over(r)); } catch { ended.set(r, false); } }
    if (ended.get(r)) rmSync(join(dir, f), { force: true });
  }
}

// The item's last record in this run has no commit and a run error finding.
function runError(root, runId, item) {
  const f = join(paths(root).runs, runId, 'ledger.jsonl');
  const last = readJsonl(f).filter((r) => r.item === item).at(-1);
  return !last?.commit && (last?.findings ?? []).some((x) => x.text.startsWith('run error: '));
}
