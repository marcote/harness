// harness merge <run> <item> [--level <level> --status <status> <the file flags of harness record>]
// R48: merges 1 item into the spec branch, runs its checks there, and resets the spec branch on failure.
// R50: a failure returns an integration finding. R63: a passing merge keeps the item branch and worktree: harness finish drops them.
// Smoke 3: the record flags record the item (harness record) with the merge head as commit, so the workflow spends 1 runner, not 2.
// With file flags, open findings or a failed merge check record the round and exit 1 with {merged: false, open, ledger}.
import { rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson, appendJsonl } from '../io.mjs';
import { NAME, ITEM_ID, usage, failedTo, constitution, loadState, dirty, exists, sh, conflicted, withLock, itemBranch, itemWorktree, specCwd, written } from '../git-run.mjs';
import { prepare } from './record.mjs';
import { writeEntry } from '../memory.mjs';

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
    // R3: the head harness check recorded is the evidence; without it nothing merges.
    const evidence = join(paths(root).runs, runId, `${item}.check.json`);
    let checked;
    try { checked = readJson(evidence).head; } catch { /* ponytail: an unreadable file reads as no head; the error below names the path */ }
    if (!checked) throw new Error(`no check head for ${item}: ${evidence} is missing or has no head, run harness check ${runId} ${item} first`);
    // R2: a branch that left the checked head does not stop the merge; it leaves an observation with the refs.
    const at = git(['rev-parse', branch], { cwd });
    if (at !== checked) {
      const wt = itemWorktree(root, slug, item);
      const wtHead = existsSync(wt) ? git(['rev-parse', 'HEAD'], { cwd: wt }) : 'missing';
      writeEntry(root, {
        kind: 'observation',
        text: `${item}: item branch ${branch} points at ${at}, the item worktree HEAD is ${wtHead}, the check head is ${checked}; harness merge merged the check head.`,
        add_when: 'A merge splits the item branch from the check head again.',
        evidence: [`check ${runId}/${item}.check.json`], files: [], origin: { by: 'harness merge', run: runId, item, spec: slug },
      });
    }
    const before = git(['rev-parse', 'HEAD'], { cwd });
    // An item already merged (its check head is in the spec history and a merge commit names it) is a state error, not a second merge.
    let merged = true;
    try { git(['merge-base', '--is-ancestor', checked, before], { cwd }); } catch { merged = false; }
    if (merged && git(['log', '--fixed-strings', `--grep=harness: merge ${item}`, '--format=%H', '-1'], { cwd })) throw new Error(`item ${item} check head ${checked} is already merged into ${spec}`);

    try {
      git(['merge', '--no-ff', '-m', `harness: merge ${item}`, checked], { cwd });
    } catch (e) {
      const files = conflicted(cwd);
      // ponytail: a failed merge --abort loses its error; the reset --hard below restores the head either way.
      try { git(['merge', '--abort'], { cwd }); } catch {}
      git(['reset', '--hard', before], { cwd });
      return failed(`integration: merging ${item} check head ${checked} into ${spec} failed: ${files.length ? 'conflicts' : e.message.trim()}`, files, { merged: false });
    }

    const changed = git(['diff', '--name-only', before, 'HEAD'], { cwd }).split('\n').filter(Boolean);
    const checks = [];
    const revert = (cmd, r) => {
      git(['reset', '--hard', before], { cwd });
      return failed(`integration: check \`${cmd}\` exited ${r.exit} on ${spec} after merging ${item}: ${r.output}`, changed, { merged: false, checks });
    };
    const c = constitution(root);
    const verify = c.commands?.verify;
    // D2: an item check equal to verify is skipped here, since verify runs and is timed right below.
    for (const { run: cmd } of entry.checks.filter((x) => x.run !== verify)) {
      const r = sh(cmd, cwd);
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) return revert(cmd, r);
    }

    // Every merge runs the full verify after the item checks, at any duration. merge.verify_max_seconds is the verify budget:
    // it only marks the verify-seconds lesson crossed for the retro, and never ends verify early or blocks the merge.
    const max = c.merge?.verify_max_seconds ?? 60;
    let ver;
    if (verify) {
      const t = Date.now(), r = sh(verify, cwd), seconds = Math.round((Date.now() - t) / 100) / 10;
      checks.push({ run: r.run, exit: r.exit });
      if (r.exit) return revert(verify, r);
      ver = { seconds, max };
      appendJsonl(paths(root).lessons, { run: `merge-${runId}-${item}`, at: new Date().toISOString(), signals: [{ signal: 'verify-seconds', value: seconds, max, threshold: max, crossed: seconds > max }] });
    }

    const head = git(['rev-parse', 'HEAD'], { cwd });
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
