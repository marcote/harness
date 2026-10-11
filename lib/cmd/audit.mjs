// harness audit <run>
// R37: compares check evidence, fences and ledger with git after the workflow returns.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, paths, readJson } from '../io.mjs';
import { NAME, constitution, loadState, specCwd } from '../git-run.mjs';
import { fence, own, changed, testOne } from './check.mjs';

export function run(args, { root }) {
  const [runId] = args;
  if (!NAME.test(runId ?? '') || args.length !== 1) throw Object.assign(new Error('usage: harness audit <run>'), { exit: 2 });

  const { spec, slug } = loadState(root, runId);
  const plan = readJson(join(paths(root).specs, slug, 'plan.json'));
  const c = constitution(root);
  const cwd = specCwd(root, spec, slug);
  const dir = join(paths(root).runs, runId);
  const ledgerFile = join(dir, 'ledger.jsonl');
  const ledger = existsSync(ledgerFile) ? readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const head = git(['rev-parse', spec], { cwd: root });
  const reachable = (sha) => { try { git(['merge-base', '--is-ancestor', sha, head], { cwd: root }); return true; } catch { return false; } };

  const problems = [];
  const ruledFiles = new Set(); // out-of-fence files the adjudicator ruled on, exempt from the plan fence too
  for (const i of plan.items) {
    const f = join(dir, `${i.id}.check.json`);
    if (!existsSync(f)) { problems.push(`${i.id}: no check evidence`); continue; }
    const e = readJson(f);
    // ponytail: the item's last ledger record is its final state; an open Important or Critical finding there needs a ruling.
    // Ceiling: findings fixed between records but never re-recorded. Upgrade: finding ids carried across records.
    const last = ledger.filter((r) => r.item === i.id).at(-1);
    // A check finding the adjudicator ruled on (breaker path) is not an evidence problem. Matched by check.mjs finding text.
    const ruled = (s) => (last?.findings ?? []).some((x) => x.ruling && x.text.includes(s));
    for (const x of e.checks.filter((x) => x.exit && !ruled(`check \`${x.run}\` exited`))) problems.push(`${i.id}: check \`${x.run}\` exited ${x.exit}`);
    if (ruled(`files outside the ${i.id} fence`)) e.fence_outside.forEach((x) => ruledFiles.add(x));
    else if (e.fence_outside.length) problems.push(`${i.id}: files outside the fence: ${e.fence_outside.join(', ')}`);
    for (const r of e.red_at_base.filter((r) => !r.failed && !ruled(`acceptance test ${r.test} passes on base`))) problems.push(`${i.id}: ${r.test} passed at base`);
    if (!reachable(e.head)) problems.push(`${i.id}: evidence commit ${e.head} is not reachable from ${spec}`);
    if (!last) { problems.push(`${i.id}: no ledger record`); continue; }
    const open = (last.findings ?? []).filter((x) => x.severity !== 'Minor' && !x.refuted && !x.ruling);
    if (open.length) problems.push(`${i.id}: ${open.length} open finding(s) without a ruling in the ledger`);
  }

  const allowed = fence(plan.items);
  // From where the spec branch meets trunk: after a sync merge of trunk (R65), trunk's files are not this run's.
  const fence_outside = changed(c.branching.trunk, head, root).filter((f) => !allowed.has(f) && !own(f) && !ruledFiles.has(f));
  if (fence_outside.length) problems.push(`plan fence: files outside every item: ${fence_outside.join(', ')}`);

  const scenarios = [...new Set(plan.items.flatMap((i) => i.tests.filter((t) => t.scenario).map((t) => t.path)))].map((test) => {
    const r = testOne(c, test, cwd);
    if (r.exit) problems.push(`scenario test ${test} exited ${r.exit} on ${spec}: ${r.output}`);
    return { test, exit: r.exit };
  });

  const result = { head, fence_outside, scenarios, problems };
  if (problems.length) throw Object.assign(new Error(`audit failed: ${problems.length} problem(s)`), { exit: 1, code: 'AUDIT_FAILED', data: result });
  return { ok: true, ...result };
}
