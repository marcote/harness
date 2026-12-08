// harness summary <run>. Prints {summary}: the run summary built from the ledger, retro.json, errors.jsonl,
// git.json, the plan and delivered.json (R14). Run skill step 10 prints it verbatim.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readJson, paths } from '../io.mjs';
import { NAME, constitution } from '../git-run.mjs';
import { autoAnswers } from './intent.mjs';
import { all } from '../memory.mjs';

// Lines JSON.parse refuses are counted per file into the caller's unreadable array and reported in the summary (R11).
const lines = (f, unreadable) => {
  if (!existsSync(f)) return [];
  const bad = [], ok = readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { bad.push(l); } }).filter(Boolean);
  if (bad.length) unreadable.push(`${bad.length} unreadable lines in ${basename(f)}`);
  return ok;
};
const opt = (f) => (existsSync(f) ? readJson(f) : undefined);

export function run([runId], { root }) {
  if (!NAME.test(runId ?? '')) throw Object.assign(new Error('usage: harness summary <run>'), { exit: 2 });
  const unreadable = [];
  const dir = join(paths(root).runs, runId);
  const ledger = lines(join(dir, 'ledger.jsonl'), unreadable);
  const last = [...new Map(ledger.map((r) => [r.item, r])).values()];
  const retro = opt(join(dir, 'retro.json'));
  const state = opt(join(dir, 'git.json'));
  const mode = opt(join(dir, 'mode.json'))?.mode ?? 'planned';
  const delivered = state?.slug ? opt(join(paths(root).specs, state.slug, 'delivered.json')) : undefined;
  const finished = delivered?.run === runId ? delivered : undefined;
  const stopped = finished ? undefined : last.find((r) => r.stop);
  const status = retro?.status ?? (finished ? 'done' : stopped ? 'stop' : 'failed');
  const e = retro?.error && lines(join(dir, 'errors.jsonl'), unreadable).find((x) => x.id === retro.error);
  const error = e ? `${e.command} ${e.code}: ${e.error}` : retro?.error;

  // git.json holds the plan's sha, so the item list comes from the spec's plan.json; final is not a plan item.
  const plan = state?.slug ? opt(join(paths(root).specs, state.slug, 'plan.json')) : undefined;
  // Without the plan in the checkout, the ledger items stand in for it (ledger ids are record ids, not item ids).
  const ids = plan?.items?.map((i) => i.id) ?? last.map((r) => r.item).filter((i) => i !== 'final');
  const by = (f) => ids.filter((id) => { const r = last.find((x) => x.item === id); return r && f(r); });
  const merged = by((r) => r.commit), failed = by((r) => !r.commit && !r.stop);
  const notRun = ids.filter((id) => !last.some((x) => x.item === id));
  const rulings = last.flatMap((r) => r.rulings ?? []);
  const specDir = state?.slug ? join(paths(root).specs, state.slug) : undefined;
  const autoIds = new Set((specDir ? autoAnswers(specDir) : []).map((q) => q.id));
  const autoFences = (state?.fences ?? []).filter((x) => autoIds.has(x.by)).map((x) => `${x.item} +${x.added.join(' +')} by ${x.by}${x.why ? ` (why: ${x.why})` : ''}`);
  const deviations = all(root).filter((e) => e.kind === 'deviation' && e.origin?.run === runId)
    .map((e) => { const tags = [e.spec?.ref, e.auto_amendment && 'auto amendment'].filter(Boolean).join(', '); return `${e.id}${tags ? ` (${tags})` : ''}`; });
  const skipped = [...new Map(ledger.flatMap((r) => r.skipped ?? []).map((s) => [s.what, s])).values()];

  const summary = [
    `run ${runId} (${last.at(-1)?.level ?? 'full'}): ${status}${stopped ? `, stop class ${stopped.stop.class} at ${stopped.item}: ${stopped.stop.why}` : ''}${error ? `: ${error}` : ''}`,
    `merged: ${merged.join(', ') || 'none'}${failed.length ? `; failed: ${failed.join(', ')}` : ''}${notRun.length ? `; not run: ${notRun.join(', ')}` : ''}`,
    `mode: ${mode}`,
    ...(finished ? [`trunk ${constitution(root).branching.trunk} at ${finished.head}`] : []),
    ...(rulings.length ? [`rulings: ${rulings.length} (${rulings.filter((r) => r.deviation).length} deviation)`] : []),
    ...(autoIds.size ? [`auto answers: ${[...autoIds].join(', ')}`] : []),
    ...(autoFences.length ? [`auto fence amendments: ${autoFences.join('; ')}`] : []),
    ...(deviations.length ? [`deviations: ${deviations.join(', ')}`] : []),
    `signals: ${(retro?.signals ?? []).map((s) => `${s.signal} ${s.value}/${s.threshold}${s.crossed ? ' crossed' : ''}`).join(', ') || 'none'}`,
    `report: ${existsSync(join(dir, 'report.html')) ? `.harness/runs/${runId}/report.html` : 'not rendered'}`,
    ...unreadable,
    ...skipped.slice(0, 3).map((s) => `skipped: ${s.what} (add when ${s.add_when})`),
  ].join('\n');
  return { summary };
}
