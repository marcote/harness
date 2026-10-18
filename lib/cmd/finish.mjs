// harness finish <run>
// R64: merges trunk into the spec branch, runs verify, fast-forwards trunk. R66: deletes the spec branch and worktrees.
// R65: a merge conflict or red verify returns a finding and leaves branches and trunk as they were.
// A merge, not a rebase: the fix wave resolves a conflict with the same merge, and no commit SHA the audit names changes.
// Smoke 3: finish runs harness audit first (1 workflow runner, not 2); a failed audit throws its error and finishes nothing.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, writeJson } from '../io.mjs';
import { run as audit } from './audit.mjs';
import { NAME, usage, failedTo, constitution, loadState, dirty, sh, conflicted, withLock, worktreeOf, specCwd, dropRun } from '../git-run.mjs';

export function run(args, { root }) {
  const [runId] = args;
  if (!NAME.test(runId ?? '')) return usage('harness finish <run>');
  const out = join(paths(root).runs, runId, 'final', 'finish.json');
  const failed = (text, files, extra) => failedTo(out, 'final-finish', text, files, extra);
  const audited = audit([runId], { root });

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
      // ponytail: a failed merge --abort loses its error; the reset --hard below restores the head either way.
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

    // J6: a delivered spec is history; /harness:spec offers a new spec for a change and /harness:run does not run it again.
    writeJson(join(paths(root).specs, slug, 'delivered.json'), { run: runId, head, at: new Date().toISOString() });
    // Nothing reads finish.json after a passing finish; drop one a failed attempt left.
    rmSync(out, { force: true });
    return { finished: true, trunk, head, verify, audit: audited, deleted: dropRun(root, spec, slug) };
  });
}
