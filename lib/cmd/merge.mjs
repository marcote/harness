// harness merge <run> <item> [--level <level> --status <status> <the file flags of harness record>]
// R48: merges 1 item into the spec branch, runs its checks there, and resets the spec branch on failure.
// R50: a failure returns an integration finding. R63: a passing merge deletes the item branch and worktree.
// Smoke 3: the record flags record the item (harness record) with the merge head as commit, so the workflow spends 1 runner, not 2.
// With file flags, open findings or a failed merge check record the round and exit 1 with {merged: false, open, ledger}.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson, appendJsonl } from '../io.mjs';
import { NAME, ITEM_ID, usage, failedTo, constitution, loadState, dirty, exists, sh, conflicted, withLock, itemBranch, itemWorktree, specCwd, written } from '../git-run.mjs';
import { prepare } from './record.mjs';

export function run(args, { root }) {
  const [runId, item] = args;
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '')) return usage('harness merge <run> <item> [--level <level> --status <status> <record file flags>]');
  // A bad outcome is refused before the merge: a merged item without its ledger record would run again on resume.
  const p = args.length > 2 ? prepare(args, { root }) : undefined;
  // F2: open findings do not merge; the round is recorded with its non-Minor findings and no memory.
  if (p?.open?.length) {
    process.exitCode = 1;
    return { merged: false, open: p.open, ledger: p.round() };
  }

  const out = join(paths(root).runs, runId, item, 'merge.json');
  const failed = (text, files, extra) => failedTo(out, `${item}-merge`, text, files, extra);
  const res = withLock(root, () => {
    const { spec, slug } = loadState(root, runId);
    const plan = readJson(join(paths(root).specs, slug, 'plan.json'));
    const entry = plan.items.find((i) => i.id === item);
    if (!entry) throw new Error(`item ${item} is not in harness/specs/${slug}/plan.json`);

    const cwd = specCwd(root, spec, slug);
    const files = dirty(cwd).filter((f) => !written(f));
    if (files.length) throw new Error(`spec worktree ${cwd} has uncommitted files: ${files.join(', ')}`);
    const branch = itemBranch(slug, item);
    // A missing item branch is a state error (begin never ran), not an integration finding for the fix loop.
    if (!exists(root, branch)) throw new Error(`no branch ${branch}: run harness begin ${runId} ${item} first`);
    const before = git(['rev-parse', 'HEAD'], { cwd });

    try {
      git(['merge', '--no-ff', '-m', `harness: merge ${item}`, branch], { cwd });
    } catch (e) {
      const files = conflicted(cwd);
      // ponytail: a failed merge --abort loses its error; the reset --hard below restores the head either way.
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
    // ponytail: the measure is the last verify-seconds lesson of this run's merges, and a skipped verify takes no new measure. Ceiling: a verify that
    // turns slow or fast is re-measured only at the next run. Upgrade: run verify every nth merge to re-measure.
    const c = constitution(root);
    const verify = c.commands?.verify;
    const max = c.merge?.verify_max_seconds ?? 60;
    const lesson = (signal, value, crossed) => appendJsonl(paths(root).lessons, { run: `merge-${runId}-${item}`, at: new Date().toISOString(), signals: [{ signal, value, max, threshold: max, crossed }] });
    // ponytail: a malformed lessons line is skipped, so its measure is lost; a missing file means no measure yet. Ceiling: one lost measure per bad line, upgrade: count skipped lines into the merge record.
    const parse = (l) => { try { return JSON.parse(l); } catch { return {}; } };
    const lessons = existsSync(paths(root).lessons) ? readFileSync(paths(root).lessons, 'utf8').split('\n').filter(Boolean) : [];
    // Only this run's merge lessons count: run `merge-<runId>-<item>`, and an item id holds no '-'.
    const mine = (r) => typeof r === 'string' && r.startsWith(`merge-${runId}-`) && !r.slice(`merge-${runId}-`.length).includes('-');
    const last = lessons.map(parse).filter((l) => mine(l.run)).flatMap((l) => l.signals ?? []).filter((s) => s.signal === 'verify-seconds').at(-1)?.value;
    let ver;
    if (verify && last !== undefined && last > max) { ver = { skipped: true, measured: last, max }; lesson('verify-skipped', last, true); }
    else if (verify) {
      const t = Date.now(), r = sh(verify, cwd), seconds = Math.round((Date.now() - t) / 100) / 10;
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) return revert(verify, r);
      ver = { seconds, max }; lesson('verify-seconds', seconds, false);
    }

    const head = git(['rev-parse', 'HEAD'], { cwd });
    const wt = itemWorktree(root, slug, item);
    if (existsSync(wt)) git(['worktree', 'remove', '--force', wt], { cwd: root });
    git(['branch', '-D', branch], { cwd: root });
    // prepare() read the round files before the merge, so a merge.json left by a failed attempt can go.
    rmSync(out, { force: true });
    return { merged: true, head, checks, ...(ver && { verify: ver }) };
  });
  if (p && res.merged) res.recorded = p.write({ commit: res.head, at: new Date().toISOString() });
  // A failed merge check joins the current round; with rulings the item is done and records its full outcome, unmerged.
  else if (p?.open) {
    const f = readJson(out).findings[0];
    if (p.ruled) return { merged: false, ...p.write({}, [{ ...f, ruling: 'unmerged: the item stays out of the spec branch' }]) };
    return { merged: false, open: [f.id], ledger: p.round([f]) };
  }
  return res;
}
