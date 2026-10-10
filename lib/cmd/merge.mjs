// harness merge <run> <item>
// R48: merges 1 item into the spec branch, runs its checks there, and resets the spec branch on failure.
// R50: a failure returns an integration finding. R63: a passing merge deletes the item branch and worktree.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson } from '../io.mjs';
import { NAME, ITEM_ID, usage, failed, loadState, dirty, sh, conflicted, withLock, itemBranch, itemWorktree, specWorktree } from '../git-run.mjs';

export function run(args, { root }) {
  const [runId, item] = args;
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '')) return usage('harness merge <run> <item>');

  return withLock(root, () => {
    const { spec, slug } = loadState(root, runId);
    const plan = readJson(join(paths(root).specs, slug, 'plan.json'));
    const entry = plan.items.find((i) => i.id === item);
    if (!entry) throw new Error(`item ${item} is not in harness/specs/${slug}/plan.json`);

    const cwd = specWorktree(root, spec, slug);
    const files = dirty(cwd);
    if (files.length) throw new Error(`spec worktree ${cwd} has uncommitted files: ${files.join(', ')}`);
    const branch = itemBranch(slug, item);
    const before = git(['rev-parse', 'HEAD'], { cwd });

    try {
      git(['merge', '--no-ff', '-m', `harness: merge ${item}`, branch], { cwd });
    } catch (e) {
      const files = conflicted(cwd);
      try { git(['merge', '--abort'], { cwd }); } catch {}
      git(['reset', '--hard', before], { cwd });
      return failed(`integration: merging ${branch} into ${spec} failed: ${files.length ? 'conflicts' : e.message.trim()}`, files, { merged: false });
    }

    const changed = git(['diff', '--name-only', before, 'HEAD'], { cwd }).split('\n').filter(Boolean);
    const checks = [];
    for (const { run: cmd } of entry.checks) {
      const r = sh(cmd, cwd);
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) {
        git(['reset', '--hard', before], { cwd });
        return failed(`integration: check \`${cmd}\` exited ${r.exit} on ${spec} after merging ${item}: ${r.output}`, changed, { merged: false, checks });
      }
    }

    const head = git(['rev-parse', 'HEAD'], { cwd });
    const wt = itemWorktree(root, item);
    if (existsSync(wt)) git(['worktree', 'remove', '--force', wt], { cwd: root });
    git(['branch', '-D', branch], { cwd: root });
    return { merged: true, head, checks };
  });
}
