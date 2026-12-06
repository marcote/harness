// harness retro <run> --tokens <phase>=<number>,...   (R87)
// Appends 1 lesson to harness/lessons.jsonl and checks the pattern rules over all runs, then renders <runDir>/report.html
// (smoke 3: 1 workflow runner, not 2). A render failure is report_error, never a retro failure.
// Optional run inputs: <runDir>/corrections.json (array of strings, R89), <runDir>/assumptions-seen.json ({id: [evidence]}, R141),
// .harness/specs/<slug>/fidelity.json (array of fidelity judge results {id, refuted, why}).
// A gate correction n of run R has the key gate-R-n: a proposal with pattern gate-R-n or `harness proposal verdict gate-R-n --reason ..` closes it (R89).
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, readJsonl, writeJson, appendJsonl, paths } from '../io.mjs';
import { validate } from '../validate.mjs';
import { NAME, loadState } from '../git-run.mjs';
import { all as memoryAll } from '../memory.mjs';
import { renderReport } from '../render.mjs';
import { measures } from '../lint-plan.mjs';
import { pairs } from './args-check.mjs';

const P = readJson(new URL('../../baseline/retro-patterns.json', import.meta.url)).patterns;
const T = (id) => P.find((p) => p.id === id);
const lessonSchema = readJson(new URL('../../schemas/lesson.schema.json', import.meta.url));
const usage = (m) => Object.assign(new Error(`${m}; usage: harness retro <run> --tokens <phase>=<number>,... [--status done|failed|stop] [--error <ref>]`), { exit: 2 });
const opt = (f) => (existsSync(f) ? readJson(f) : undefined);

// Last record per item of 1 run = that item's outcome (audit reads the same way).
const lastPerItem = (recs) => [...new Map(recs.map((r) => [r.item, r])).values()];
// Every round of an item: a finding raised in round 1 and fixed in round 2 still counts once (latest copy by text).
// statuses holds each status the item ever returned, so a NEEDS_CONTEXT answered by the explorer still counts.
const allPerItem = (recs) => lastPerItem(recs).map((last) => {
  const mine = recs.filter((r) => r.item === last.item);
  return { ...last, statuses: new Set(mine.map((r) => r.status)), findings: [...new Map(mine.flatMap((r) => r.findings ?? []).map((f) => [f.text, f])).values()] };
});

export function run(args, { root }) {
  const [runId] = args;
  const at = args.indexOf('--tokens');
  if (!NAME.test(runId ?? '')) throw usage('bad arguments');
  rmSync(join(paths(root).runs, runId, 'retro.json'), { force: true }); // a retro that fails leaves no retro.json of an earlier session
  if (at < 1 || args[at + 1] === undefined) throw usage('bad arguments');
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; if (args[i + 1] === undefined) throw usage(`${name} needs a value`); return args[i + 1]; };
  const status = flag('--status'), error = flag('--error');
  if (status !== undefined && !['done', 'failed', 'stop'].includes(status)) throw usage('--status must be done, failed or stop');
  const tokens = Object.fromEntries(Object.entries(pairs(args[at + 1], (v) => Number.isFinite(Number(v)), () => usage('--tokens must be <phase>=<number>,...'))).map(([k, v]) => [k, Number(v)]));

  const p = paths(root);
  const proposals = opt(p.proposals) ?? [];
  const history = readJsonl(p.lessons);

  // ponytail: reads every ledger on each call. Ceiling: a few hundred runs. Upgrade: summary index in lessons.jsonl.
  const runs = (existsSync(p.runs) ? readdirSync(p.runs) : [])
    .map((id) => ({ id, recs: readJsonl(join(p.runs, id, 'ledger.jsonl')) }))
    .filter((r) => r.recs.length)
    .sort((a, b) => a.recs[0].at.localeCompare(b.recs[0].at) || a.id.localeCompare(b.id));
  const slugOf = (id) => { try { return loadState(root, id).slug; } catch { return undefined; } };
  for (const r of runs) r.slug = slugOf(r.id);
  const cur = runs.find((r) => r.id === runId)?.recs ?? [];
  const runDir = join(p.runs, runId);

  // R95: a rejected pattern needs 2x its threshold to return; a pending proposal for it is already open.
  const rejected = (key) => proposals.some((x) => x.status === 'rejected' && x.id.startsWith(`${key}.`));
  const pending = (key) => proposals.some((x) => x.status === 'pending' && x.id.startsWith(`${key}.`));
  const decided = (key) => new Set(proposals.filter((x) => (x.status === 'accepted' || x.status === 'rejected') && x.id.startsWith(`${key}.`)).flatMap((x) => x.evidence));
  const signals = [];
  const add = (key, id, value, evidence) => {
    const threshold = T(id).threshold * (rejected(key) ? 2 : 1);
    signals.push({ signal: key, value, threshold, crossed: value >= threshold, ...(evidence.length && { evidence }) });
  };
  const group = (rows, keyOf) => { // rows -> Map key -> [evidence id]
    const m = new Map();
    for (const [k, id] of rows.flatMap(keyOf)) m.set(k, [...(m.get(k) ?? []), id]);
    return m;
  };

  // Review finding with the same principle: distinct items over all runs.
  const byPrinciple = group(runs.flatMap((r) => allPerItem(r.recs)), (r) =>
    [...new Set((r.findings ?? []).filter((f) => f.principle && !f.refuted).map((f) => f.principle))].map((pr) => [pr, r.id]));
  for (const [pr, ev] of byPrinciple) add(`finding-${pr}`, 'finding', ev.length, ev);

  // NEEDS_CONTEXT: share of items in the last 3 runs.
  const last3 = runs.slice(-3).flatMap((r) => allPerItem(r.recs));
  if (last3.length) {
    const nc = last3.filter((r) => r.statuses.has('NEEDS_CONTEXT'));
    add('needs-context', 'needs-context', Math.round((100 * nc.length) / last3.length), nc.map((r) => r.id));
  }

  // Lint ignore for the same rule: distinct (path, pointer) over the whole lint log.
  const seen = new Map();
  for (const l of readJsonl(p.lintLog)) for (const i of l.ignored ?? []) seen.set(`${i.rule} ${l.path}${i.pointer}`, i.rule);
  const byRule = group([...seen], ([ev, rule]) => [[rule, `lint ${ev.slice(rule.length + 1)}`]]);
  for (const [rule, ev] of byRule) add(`lint-ignore-${rule}`, 'lint-ignore', ev.length, ev);

  // Deviation entries of this run (memory origin).
  const dev = memoryAll(root).filter((e) => e.kind === 'deviation' && e.origin?.run === runId);
  add('deviation', 'deviation', dev.length, dev.map((e) => e.id));

  // Refuted Important findings as a share of this run's findings.
  const fs = allPerItem(cur).flatMap((r) => r.findings.map((f) => [r.id, f]));
  if (fs.length) {
    const ref = fs.filter(([, f]) => f.severity === 'Important' && f.refuted);
    add('refuted', 'refuted', Math.round((100 * ref.length) / fs.length), ref.map(([id]) => id));
  }

  // R146: the lesson keeps the output tokens per phase (budget). R174: tokens-per-item and tokens-growth come from
  // harness tokens after the workflow, which reads input, cache and output from the transcripts.

  // Verify seconds per merge (R159): this run's mean vs the mean of per-run means of the last 5 earlier runs; verify-slow counts this run's merges over the verify budget.
  // ponytail: run id comes from the merge lesson run `merge-<run>-<item>` (item has no hyphen). Ceiling: a hyphenated item id mis-groups. Upgrade: a run field on merge lessons.
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const merged = new Map();
  for (const l of history) {
    const m = /^merge-(.+)-[^-]+$/.exec(l.run);
    if (m) merged.set(m[1], [...(merged.get(m[1]) ?? []), ...l.signals.filter((s) => s.signal.startsWith('verify-'))]);
  }
  const secs = (id) => (merged.get(id) ?? []).filter((s) => s.signal === 'verify-seconds').map((s) => s.value);
  // Each merge of this run over the verify budget is evidence; the pattern threshold (1) and the rejected 2x rule apply through add().
  const slowRuns = history.filter((l) => l.run.startsWith(`merge-${runId}-`) && l.signals.some((s) => s.signal === 'verify-seconds' && s.crossed === true)).map((l) => l.run);
  if (slowRuns.length) add('verify-slow', 'verify-slow', slowRuns.length, slowRuns);
  // Earlier runs only: the runs whose merges appear in lessons.jsonl before this run's first merge, so an old run never
  // compares to runs that came after it.
  const ids = [...merged.keys()], mine = ids.indexOf(runId);
  const earlier = (mine < 0 ? ids : ids.slice(0, mine)).filter((id) => secs(id).length).slice(-5).map((id) => mean(secs(id)));
  // Below floor_seconds a jump is noise (0.4 s to 0.6 s is +50%): no signal.
  if (secs(runId).length && earlier.length && mean(secs(runId)) >= T('verify-seconds').floor_seconds) {
    const base = mean(earlier);
    add('verify-seconds', 'verify-seconds', base ? Math.round((100 * (mean(secs(runId)) - base)) / base) : 0, []);
  }

  // Every ledger record of this run (not only the last per item, so stops later resolved count) whose stop has class
  // broken_plan: '<record id>: <why>', then the stop files, then the plan measures when the plan has the item.
  const planItems = (() => { try { return readJson(join(p.specs, slugOf(runId), 'plan.json')).items; } catch { return []; } })();
  const broken = cur.filter((r) => r.stop?.class === 'broken_plan').map((r) => {
    const item = planItems.find((i) => i.id === r.item);
    const m = item && measures(item);
    return `${r.id}: ${r.stop.why}${r.stop.files?.length ? ` [files: ${r.stop.files.join(', ')}]` : ''}${m ? `; covers ${m.covers}, depends_on ${m.depends_on}, files ${m.files}, sentences ${m.sentences}` : ''}`;
  });
  add('broken-plan', 'broken-plan', broken.length, broken);

  // Items of this run over the test ratio: <item>.check.json with ratio.over true (none for final.check.json or files written before the ratio).
  const over = (existsSync(runDir) ? readdirSync(runDir) : []).filter((f) => f.endsWith('.check.json'))
    .filter((f) => opt(join(runDir, f))?.ratio?.over === true).map((f) => f.slice(0, -'.check.json'.length))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  add('test-ratio', 'test-ratio', over.length, over);

  // Fix rounds: records of 1 transcription item after its first.
  const planTier = (slug) => { try { return new Map(readJson(join(p.specs, slug, 'plan.json')).items.map((i) => [i.id, i.tier])); } catch { return new Map(); } };
  const rounds = runs.flatMap((r) => {
    const tier = planTier(r.slug);
    const by = group(r.recs, (x) => [[x.item, x.id]]);
    return [...by].filter(([item, ids]) => tier.get(item) === 'transcription' && ids.length - 1 >= 3).map(([, ids]) => ids.at(-1));
  });
  add('fix-rounds', 'fix-rounds', rounds.length, rounds);

  // Failed merge = ledger finding "integration: ..." (harness merge, R50). Worst run counts.
  const merges = (r) => r.recs.flatMap((x) => (x.findings ?? []).filter((f) => f.text.startsWith('integration:')).map(() => x.id));
  const worst = runs.map(merges).sort((a, b) => b.length - a.length)[0] ?? [];
  add('merge-fail', 'merge-fail', worst.length, worst);

  const corrOf = (id) => opt(join(p.runs, id, 'corrections.json')) ?? [];
  const lite = runs.filter((r) => r.recs[0].level === 'lite' && (corrOf(r.id).length || merges(r).length));
  add('lite-failures', 'lite-failures', lite.length, lite.map((r) => r.id));

  // Open backlog entry: specs that started after the entry's run and it is still open.
  const order = runs.map((r) => r.id);
  for (const e of memoryAll(root).filter((x) => x.status === 'open' && ['later', 'minor', 'parked'].includes(x.kind) && order.includes(x.origin?.run))) {
    const i = order.indexOf(e.origin.run);
    const later = new Set(runs.slice(i + 1).map((r) => r.slug).filter((sl) => sl && sl !== runs[i].slug));
    if (later.size) add(`backlog-open-${e.id}`, 'backlog-open', later.size, [e.id]);
  }

  // Fidelity refutations per spec.
  // J10: each spec's own fidelity.json, read once per spec: per-run copies counted the same refutation in every run.
  const fid = group([...new Set(runs.map((r) => r.slug).filter(Boolean))].flatMap((sl) => (opt(join(p.dot, 'specs', sl, 'fidelity.json')) ?? []).filter((j) => j.refuted).map((j) => [sl, j.id])), (x) => [x]);
  for (const [slug, ev] of fid) add(`fidelity-${slug}`, 'fidelity', ev.length, ev);

  // Run inputs written by the skill: a wrong shape names its file, instead of failing the lesson validation later.
  const input = (f, ok, shape) => {
    const v = opt(join(runDir, f));
    if (v !== undefined && !ok(v)) throw usage(`${join(runDir, f)} must be ${shape}`);
    return v;
  };
  const corrections = input('corrections.json', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x), 'an array of non-empty strings') ?? [];
  signals.push({ signal: 'gate-correction', value: corrections.length, threshold: 0, crossed: corrections.length > 0, ...(corrections.length && { evidence: corrections }) });

  // R141: broken when its signal was seen; held when the run has ledger records without it; else unseen.
  // ponytail: "seen" comes from the run's assumptions-seen.json, filled by the workflow. Upgrade: match each assumption's signal text against run data.
  let slugs;
  try { slugs = [loadState(root, runId).slug]; } catch { slugs = existsSync(p.specs) ? readdirSync(p.specs) : []; }
  const seenA = input('assumptions-seen.json', (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((a) => Array.isArray(a) && a.every((x) => typeof x === 'string')), 'an object {assumption id: [evidence strings]}') ?? {};
  const assumptions = slugs.flatMap((s) => {
    const f = join(p.specs, s, 'spec.json');
    return existsSync(f) ? readJson(f).assumptions ?? [] : [];
  }).map((a) => seenA[a.id]?.length
    ? { id: a.id, status: 'broken', evidence: seenA[a.id] }
    : cur.length ? { id: a.id, status: 'held', evidence: cur.map((r) => r.id) } : { id: a.id, status: 'unseen', evidence: [] });
  for (const a of assumptions) if (a.status === 'broken') signals.push({ signal: `assumption-${a.id}`, value: a.evidence.length, threshold: T('assumption').threshold, crossed: true, evidence: a.evidence });

  const lesson = {
    run: runId, at: new Date().toISOString(), ...(cur[0] && { level: cur[0].level }),
    signals, assumptions, corrections, budget: tokens,
  };
  const errs = validate(lessonSchema, lesson);
  if (errs.length) throw usage(`invalid lesson: ${errs.map((x) => `${x.pointer} ${x.message}`).join('; ')}`);
  appendJsonl(p.lessons, lesson);

  // R89: a correction is open until a proposal (any status) or a no-lesson verdict carries its key.
  // D7: corrections of every run, so one whose retro failed or whose session ended before the proposer stays open.
  const verdicts = new Set(readJsonl(p.lessons).flatMap((l) => l.signals.map((s) => s.signal)));
  // J14: every run dir, with or without ledger records (a run can fail before its first record).
  const open_corrections = [...new Set([...(existsSync(p.runs) ? readdirSync(p.runs) : []), runId])]
    .flatMap((id) => (id === runId ? corrections : corrOf(id)).map((text, i) => ({ key: `gate-${id}-${i + 1}`, text })))
    .filter(({ key }) => !proposals.some((x) => x.id.startsWith(`${key}.`)) && !verdicts.has(`no-lesson-${key}`));
  // R90: the proposer runs only for a crossed pattern with no pending proposal and no accepted or rejected proposals citing all its evidence, or an open correction.
  const done = (s) => pending(s.signal) || (s.evidence?.length && s.evidence.every((e) => decided(s.signal).has(e)));
  const needs_proposer = open_corrections.length > 0 || signals.some((s) => s.crossed && s.signal !== 'gate-correction' && !done(s));
  // proposed: a crossed signal that already has its proposal; the caller does not send it to the proposer again.
  // D15: rejected proposals for a crossed signal travel with it, so the proposer does not offer the same change again.
  const rejectedOf = (key) => proposals.filter((x) => x.status === 'rejected' && x.id.startsWith(`${key}.`)).map(({ change, reason }) => ({ change, reason }));
  let report, report_error;
  try { report = renderReport(runDir); } catch (e) { report_error = e.message; }
  const full = {
    signals: signals.map((s) => {
      if (!s.crossed) return s;
      const rej = rejectedOf(s.signal);
      return { ...s, ...(done(s) && { proposed: true }), ...(rej.length && { rejected: rej }) };
    }),
    assumptions, corrections, open_corrections, needs_proposer, ...(report ? { report } : { report_error }),
    ...(status && { status }), ...(error && { error }),
  };
  // R13: no free text on stdout; the skill reads the rest from retro.json.
  writeJson(join(runDir, 'retro.json'), full);
  return {
    signals: full.signals.filter((s) => s.crossed && !s.proposed).map(({ signal, value, threshold, crossed }) => ({ signal, value, threshold, crossed })),
    needs_proposer, ...(report && { report }),
  };
}
