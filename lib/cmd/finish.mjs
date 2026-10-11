// harness finish <run>
// R64: merges trunk into the spec branch, runs verify, fast-forwards trunk. R66: deletes the spec branch and worktrees.
// R65: a merge conflict or red verify returns a finding and leaves branches and trunk as they were.
// A merge, not a rebase: the fix wave resolves a conflict with the same merge, and no commit SHA the audit names changes.
import { git } from '../io.mjs';
import { NAME, ITEM, usage, failed, constitution, loadState, dirty, sh, conflicted, withLock, worktrees, worktreeOf, specCwd } from '../git-run.mjs';

export function run(args, { root }) {
  const [runId] = args;
  if (!NAME.test(runId ?? '')) return usage('harness finish <run>');

  return withLock(root, () => {
    const { spec, slug } = loadState(root, runId);
    const c = constitution(root);
    const trunk = c.branching.trunk;
    const cwd = specCwd(root, spec, slug);
    const files = dirty(cwd);
    if (files.length) throw new Error(`spec worktree ${cwd} has uncommitted files: ${files.join(', ')}`);
    const before = git(['rev-parse', 'HEAD'], { cwd });
    const trunkHead = git(['rev-parse', trunk], { cwd: root });

    try {
      git(['merge', '--no-edit', '-m', `harness: sync ${trunk}`, trunk], { cwd });
    } catch (e) {
      const files = conflicted(cwd);
      try { git(['merge', '--abort'], { cwd }); } catch {}
      git(['reset', '--hard', before], { cwd });
      if (!files.length) return failed(`final: merging ${trunk} into ${spec} failed: ${e.message.trim()}`, [], { trunk });
      return failed(`final: merging ${trunk} into ${spec} conflicts. Run \`git merge ${trunk}\` in the ${spec} worktree, resolve the conflicts, and commit the merge.`, files, { trunk });
    }

    const v = sh(c.commands.verify, cwd);
    const verify = { run: v.run, exit: v.exit };
    if (v.exit) {
      git(['reset', '--hard', before], { cwd });
      return failed(`final: verify \`${v.run}\` exited ${v.exit} on ${spec} merged with ${trunk}: ${v.output}`, [], { verify, trunk });
    }
    const head = git(['rev-parse', 'HEAD'], { cwd });

    // Fast-forward only. A trunk checked out somewhere moves with merge --ff-only there; else update-ref
    // with the old value, so a trunk that moved after the merge refuses instead of losing commits.
    try {
      const holder = worktreeOf(root, trunk);
      if (holder) git(['merge', '--ff-only', head], { cwd: holder });
      else git(['update-ref', `refs/heads/${trunk}`, head, trunkHead], { cwd: root });
    } catch (e) {
      git(['reset', '--hard', before], { cwd });
      return failed(`final: fast-forward of ${trunk} to ${spec} failed: ${e.message.trim()}`, [], { verify, trunk });
    }

    // R66: drop the run's worktrees and branches. A spec branch checked out outside .harness/wt switches to trunk.
    const mine = (b) => b === spec || (b?.startsWith(`${ITEM}${slug}-`) && !b.slice(ITEM.length + slug.length + 1).includes('-'));
    for (const w of worktrees(root).filter((w) => mine(w.branch))) {
      if (w.path.includes('/.harness/wt/')) git(['worktree', 'remove', '--force', w.path], { cwd: root });
      else git(['switch', trunk], { cwd: w.path });
    }
    const branches = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], { cwd: root }).split('\n').filter(mine);
    if (branches.length) git(['branch', '-D', ...branches], { cwd: root });
    return { finished: true, trunk, head, verify, deleted: branches };
  });
}
