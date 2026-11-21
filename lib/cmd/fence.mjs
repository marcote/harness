// harness fence <run> <item> --add <file>... --by <round id>
// D1: the one way to widen an item fence on a running run: edits files.modify, approves the plan again and moves the run plan sha.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, isAbsolute, posix } from 'node:path';
import { git, paths, readJsonl, sha256Artifact } from '../io.mjs';
import { planChangedError, NAME, ITEM_ID, usage, loadState, saveState } from '../git-run.mjs';
import { lintPlan } from '../lint-plan.mjs';
import { run as approve } from './approve.mjs';
import { autoAnswers } from './intent.mjs';

// ponytail: A1 caps the files an auto fence amendment adds per item at 3 (fixed, not configurable). Upgrade: a constitution setting if runs need more.
const AUTO_FENCE_CAP = 3;

const USAGE = 'harness fence <run> <item> --add <file>... --by <round id>';

export function run(args, { root }) {
  const [runId, item] = args;
  const addAt = args.indexOf('--add');
  const byAt = args.indexOf('--by');
  const by = byAt > 1 ? args[byAt + 1] : undefined;
  const add = addAt > 1 ? args.slice(addAt + 1, byAt > addAt ? byAt : undefined) : [];
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '') || !by || by.startsWith('--') || !add.length
    || add.some((f) => isAbsolute(f) || f.split(/[\\/]/).includes('..'))) return usage(USAGE);

  const state = loadState(root, runId);
  const dir = join(paths(root).specs, state.slug);
  const file = join(dir, 'plan.json');
  const original = readFileSync(file, 'utf8');
  const plan = JSON.parse(original);
  const target = plan.items.find((i) => i.id === item);
  if (!target) return usage(USAGE);

  const sha = plan.approved?.sha256;
  if (state.plan !== sha || sha256Artifact(plan) !== sha) {
    throw planChangedError(runId);
  }

  const modify = target.files.modify ??= [];
  const added = add.filter((f, i) => !modify.includes(f) && add.indexOf(f) === i);
  const auto = new Set(autoAnswers(dir).map((q) => q.id));
  if (auto.has(by)) {
    const refused = added.filter((f) => {
      const parts = posix.normalize(f.replaceAll('\\', '/')).split('/');
      return ['harness', '.harness', 'idea'].includes(parts[0]) || /^\.env(\.|$)|\.(pem|key)$|secret|credential/i.test(parts.at(-1));
    });
    if (refused.length) throw Object.assign(new Error('an auto fence amendment cannot add files under harness/, .harness/ or idea/ or secret files'), { code: 'FENCE_PATH', exit: 1, data: { item, files: refused } });
    if (!added.length) throw Object.assign(new Error('an auto fence amendment must add a file the fence lacks'), { code: 'FENCE_EMPTY', exit: 1, data: { item, files: add } });
    const auto_added = (state.fences ?? []).filter((x) => x.item === item && auto.has(x.by)).reduce((n, x) => n + x.added.length, 0);
    if (auto_added + added.length > AUTO_FENCE_CAP) {
      throw Object.assign(new Error(`an auto fence amendment adds at most ${AUTO_FENCE_CAP} files per item`), { code: 'FENCE_CAP', exit: 1, data: { item, cap: AUTO_FENCE_CAP, auto_added, added: added.length } });
    }
  }
  modify.push(...added);
  writeFileSync(file, JSON.stringify({ ...plan, approved: null }, null, 2) + '\n');
  try {
    const { failures } = lintPlan(dir);
    if (failures.length) throw Object.assign(new Error('the amended plan fails lint'), { data: failures, exit: 1 });
    const { approved } = approve(['plan', `harness/specs/${state.slug}`, '--by', `${plan.approved.by.join(',')},${by}`], { root });
    const why = readJsonl(join(paths(root).runs, runId, 'ledger.jsonl')).findLast((r) => r.item === item)?.stop?.why;
    saveState(root, runId, { ...state, plan: approved, fences: [...(state.fences ?? []), { item, added, by, ...(why && { why }) }] });
    // Commit by pathspec without git add: a failed commit leaves the index as it was.
    git(['commit', '-m', `harness: fence ${state.slug} ${item}`, '--', `harness/specs/${state.slug}/plan.json`], { cwd: root });
    return { fence: item, added, approved };
  } catch (err) {
    // ponytail: restores plan.json and git.json only; the memory entries approve wrote stay (idempotent), snapshot them if it matters.
    writeFileSync(file, original);
    saveState(root, runId, state);
    throw err;
  }
}
