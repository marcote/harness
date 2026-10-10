// harness merge <run> <item>
// R48: merges 1 item into the spec branch, runs its checks there, and resets the spec branch on failure.
// R50: a failure returns an integration finding. R63: a passing merge deletes the item branch and worktree.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson, appendJsonl } from '../io.mjs';
import { written } from './begin.mjs';
import { NAME, ITEM_ID, usage, failed, constitution, loadState, dirty, sh, conflicted, withLock, itemBranch, itemWorktree, specWorktree } from '../git-run.mjs';

export function run(args, { root }) {
  const [runId, item] = args;
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '')) return usage('harness merge <run> <item>');

  return withLock(root, () => {
    const { spec, slug } = loadState(root, runId);
    const plan = readJson(join(paths(root).specs, slug, 'plan.json'));
    const entry = plan.items.find((i) => i.id === item);
    if (!entry) throw new Error(`item ${item} is not in harness/specs/${slug}/plan.json`);

    const cwd = specWorktree(root, spec, slug);
    const files = dirty(cwd).filter((f) => !written(f));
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
    const revert = (cmd, r) => {
      git(['reset', '--hard', before], { cwd });
      return failed(`integration: check \`${cmd}\` exited ${r.exit} on ${spec} after merging ${item}: ${r.output}`, changed, { merged: false, checks });
    };
    for (const { run: cmd } of entry.checks) {
      const r = sh(cmd, cwd);
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) return revert(cmd, r);
    }

    // R48, R159: the full verify runs while its last measured seconds stay within merge.verify_max_seconds; the item checks above always run.
    // ponytail: the measure is the last verify-seconds lesson, and a skipped verify takes no new measure. Ceiling: a verify that got fast again stays
    // skipped until the maximum is raised. Upgrade: run verify every nth merge to re-measure.
    const verify = constitution(root).commands?.verify;
    const max = constitution(root).merge?.verify_max_seconds ?? 60;
    const lesson = (signal, value, crossed) => appendJsonl(paths(root).lessons, { run: `merge-${runId}-${item}`, at: new Date().toISOString(), signals: [{ signal, value, max, threshold: max, crossed }] });
    let last;
    try { last = readFileSync(paths(root).lessons, 'utf8').split('\n').filter(Boolean).flatMap((l) => JSON.parse(l).signals).filter((s) => s.signal === 'verify-seconds').at(-1)?.value; } catch {}
    let ver;
    if (verify && last > max) { ver = { skipped: true, measured: last, max }; lesson('verify-skipped', last, true); }
    else if (verify) {
      const t = Date.now(), r = sh(verify, cwd), seconds = Math.round((Date.now() - t) / 100) / 10;
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) return revert(verify, r);
      ver = { seconds, max }; lesson('verify-seconds', seconds, false);
    }

    const head = git(['rev-parse', 'HEAD'], { cwd });
    const wt = itemWorktree(root, item);
    if (existsSync(wt)) git(['worktree', 'remove', '--force', wt], { cwd: root });
    git(['branch', '-D', branch], { cwd: root });
    return { merged: true, head, checks, ...(ver && { verify: ver }) };
  });
}
