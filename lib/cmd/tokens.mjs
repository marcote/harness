// harness tokens <run> --transcripts <dir>
// R174 (T10): the workflow budget counts output tokens only. This sums input, cache and output tokens of the run's agents
// by role and phase from the Workflow transcripts, writes <runDir>/tokens.json, and appends a lesson with
// tokens-per-item and tokens-growth (vs the last 5 runs measured the same way). It never fails the run: a missing or
// changed transcript layout writes {source: "output only"} from the retro budget and emits no signal, but only when no
// launch is stored yet; otherwise the dir goes under skipped and the stored sums stay.
// ponytail: reads Claude Code's own transcript layout (agent-*.meta.json + agent-*.jsonl). Ceiling: a layout change
// drops to output only. Upgrade: a usage field in the Workflow result.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJson, readJsonl, appendJsonl, paths } from '../io.mjs';
import { NAME, loadState } from '../git-run.mjs';
import { measureSum, sliceLimits } from '../lint-plan.mjs';

const KEYS = { input_tokens: 'input', cache_creation_input_tokens: 'cache_write', cache_read_input_tokens: 'cache_read', output_tokens: 'output' };
const zero = () => ({ input: 0, cache_write: 0, cache_read: 0, output: 0 });
const sum = (u) => u.input + u.cache_write + u.cache_read + u.output;
const T = readJson(new URL('../../baseline/retro-patterns.json', import.meta.url)).patterns.find((p) => p.id === 'tokens');

// {total, by_role, by_phase, by_item}; by_item sums tokens per id of ids that the agent label (meta description) names; throws when the layout holds no usage.
export function usage(dir, ids = []) {
  const total = zero(), by_role = {}, by_phase = {}, by_item = {};
  const metas = readdirSync(dir).filter((f) => /^agent-.*\.meta\.json$/.test(f));
  for (const m of metas) {
    const meta = readJson(join(dir, m));
    const role = String(meta.agentType ?? 'unknown').replace(/^harness:/, ''), phase = meta.workflowPhase ?? 'unknown';
    const named = ids.filter((id) => String(meta.description ?? '').split(/[ :]/).includes(id));
    const seen = new Map(); // a message repeats across streamed lines: count each id once
    for (const l of readJsonl(join(dir, m.replace('.meta.json', '.jsonl')))) if (l.type === 'assistant' && l.message?.id) seen.set(l.message.id, l.message.usage ?? {});
    for (const u of seen.values()) {
      for (const [k, name] of Object.entries(KEYS)) {
        const n = u[k] ?? 0;
        total[name] += n;
        (by_role[role] ??= zero())[name] += n;
        (by_phase[phase] ??= zero())[name] += n;
        for (const id of named) by_item[id] = (by_item[id] ?? 0) + n;
      }
    }
  }
  if (!sum(total)) throw new Error(`no agent usage in ${dir}`);
  return { total, by_role, by_phase, by_item };
}

// The last tokens-per-item of each earlier run (a second tokens call for a run never counts twice), the last 5 of them.
const lastRuns = (history, skip) => [...new Map(history.filter((l) => l.run !== skip).flatMap((l) => l.signals.filter((s) => s.signal === 'tokens-per-item').map((s) => [l.run, s.value]))).entries()].slice(-5);

// R7, R8: estimate per plan item = measure sum x tokens per measure unit of the last runs; flag those over mean x (1 + threshold / 100).
function estimate(dir, root) {
  const planFile = join(dir ?? '', 'plan.json');
  if (!dir || !existsSync(planFile)) throw Object.assign(new Error('usage: harness tokens estimate <spec dir> (plan.json missing)'), { exit: 2 });
  const plan = readJson(planFile), p = paths(root), threshold = sliceLimits(root).tokens;
  const prev = lastRuns(readJsonl(p.lessons));
  const mean = prev.length ? prev.reduce((a, [, v]) => a + v, 0) / prev.length : 0;
  let tokens = 0, measure = 0;
  for (const [id] of prev) {
    const f = join(p.runs, id, 'tokens.json');
    for (const x of Object.values(existsSync(f) ? readJson(f).by_item ?? {} : {})) { tokens += x.tokens; measure += x.measure; }
  }
  if (!measure) return { threshold, mean, items: [], flagged: [], reason: 'no earlier run has tokens per item' };
  const ratio = tokens / measure;
  const items = plan.items.map((i) => {
    const m = measureSum(i);
    return { id: i.id, measure: m, estimate: Math.round(m * ratio) };
  });
  return { threshold, mean, ratio, items, flagged: items.filter((i) => i.estimate > mean * (1 + threshold / 100)).map((i) => i.id) };
}

export function run(args, { root }) {
  if (args[0] === 'estimate') return estimate(args[1], root);
  const [runId] = args;
  const at = args.indexOf('--transcripts');
  if (!NAME.test(runId ?? '') || at < 1 || !args[at + 1]) throw Object.assign(new Error('usage: harness tokens <run> --transcripts <dir>'), { exit: 2 });
  const p = paths(root), runDir = join(p.runs, runId);
  const items = new Set(readJsonl(join(runDir, 'ledger.jsonl')).map((r) => r.item).filter((i) => i !== 'final')).size;
  const history = readJsonl(p.lessons);
  const modeF = join(runDir, 'mode.json'), mode = existsSync(modeF) ? readJson(modeF).mode : 'planned'; // a run from before direct mode has no mode.json

  // Each call stores its dir as a launch of the run (keyed by absolute dir, a repeat replaces it); the top-level sums cover all launches.
  const dir = resolve(args[at + 1]), file = join(runDir, 'tokens.json');
  const old = existsSync(file) ? readJson(file) : {};
  const launches = old.launches ?? {};
  let skipped = (old.skipped ?? []).filter((s) => s.dir !== dir);
  // ponytail: no git.json or plan means no by_item; any read error drops it, nothing else changes. Upgrade: record the failure in tokens.json.
  let plan = [];
  try { plan = readJson(join(p.specs, loadState(root, runId).slug, 'plan.json')).items ?? []; } catch { /* ponytail: by_item is skipped, see above */ }
  try {
    launches[dir] = usage(dir, plan.map((i) => i.id));
  } catch (e) {
    if (!Object.keys(launches).length) {
      const budget = history.filter((l) => l.run === runId && l.budget).at(-1)?.budget ?? {};
      writeFileSync(file, JSON.stringify({ source: 'output only', mode, reason: e.message, budget }, null, 2) + '\n');
      return { source: 'output only', reason: e.message, signals: [] };
    }
    skipped.push({ dir, reason: e.message });
  }
  const all = Object.values(launches), total = zero(), by_role = {}, by_phase = {}, tokens = {};
  const add = (to, u) => { for (const k of Object.keys(u)) to[k] += u[k]; };
  for (const l of all) {
    add(total, l.total);
    for (const [k, u] of Object.entries(l.by_role)) add(by_role[k] ??= zero(), u);
    for (const [k, u] of Object.entries(l.by_phase)) add(by_phase[k] ??= zero(), u);
    for (const [k, n] of Object.entries(l.by_item)) tokens[k] = (tokens[k] ?? 0) + n;
  }
  const out = { source: 'transcripts', mode, launches, total, by_role, by_phase, per_item: items ? Math.round(sum(total) / items) : 0 };
  if (plan.length) out.by_item = Object.fromEntries(plan.filter((i) => tokens[i.id]).map((i) => [i.id, { tokens: tokens[i.id], measure: measureSum(i) }]));
  if (skipped.length) out.skipped = skipped;
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');

  const signals = [];
  if (items) {
    // The last tokens-per-item of each earlier run: a second tokens call for a run never counts twice.
    const prev = lastRuns(history, runId).map(([, value]) => ({ value }));
    signals.push({ signal: 'tokens-per-item', value: out.per_item, threshold: 0, crossed: false });
    if (prev.length) {
      const mean = prev.reduce((a, s) => a + s.value, 0) / prev.length;
      const proposals = existsSync(p.proposals) ? readJson(p.proposals) : [];
      const rejected = proposals.some((x) => x.status === 'rejected' && x.id.startsWith('tokens-growth.'));
      const top = Object.entries(out.by_phase).sort((a, b) => sum(b[1]) - sum(a[1]))[0]?.[0];
      const pending = proposals.some((x) => x.status === 'pending' && x.id.startsWith('tokens-growth.'));
      // A decided (accepted or rejected) proposal that cites the phase that grew answers it, as the retro's done() does.
      const answered = proposals.some((x) => ['accepted', 'rejected'].includes(x.status) && x.id.startsWith('tokens-growth.') && x.evidence?.includes(`phase ${top}`));
      const value = mean ? Math.round((100 * (out.per_item - mean)) / mean) : 0, threshold = T.threshold * (rejected ? 2 : 1);
      signals.push({ signal: 'tokens-growth', value, threshold, crossed: value >= threshold, evidence: [`phase ${top}`], ...((pending || answered) && { proposed: true }) });
    }
    appendJsonl(p.lessons, { run: runId, mode, at: new Date().toISOString(), signals: signals.map(({ proposed, ...s }) => s) });
  }
  return { source: out.source, total: out.total, per_item: out.per_item, ...(skipped.length && { skipped }), signals };
}
