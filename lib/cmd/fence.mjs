// harness fence <run> <item> --add <file>... --by <round id>
// D1: the one way to widen an item fence on a running run: edits files.modify, approves the plan again and moves the run plan sha.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { git, paths, sha256Artifact } from '../io.mjs';
import { planChangedError, NAME, ITEM_ID, usage, loadState, saveState } from '../git-run.mjs';
import { lintPlan } from '../lint-plan.mjs';
import { run as approve } from './approve.mjs';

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
  modify.push(...added);
  writeFileSync(file, JSON.stringify({ ...plan, approved: null }, null, 2) + '\n');
  try {
    const { failures } = lintPlan(dir);
    if (failures.length) throw Object.assign(new Error('the amended plan fails lint'), { data: failures, exit: 1 });
    const { approved } = approve(['plan', `harness/specs/${state.slug}`, '--by', `${plan.approved.by.join(',')},${by}`], { root });
    saveState(root, runId, { ...state, plan: approved });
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
