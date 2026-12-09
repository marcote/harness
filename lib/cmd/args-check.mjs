// harness args-check <run> <slug> <level> --hashes <key>=<hex>,...
// The run names the errors.jsonl that holds a failure's text (R11), so the summary can show which args differ.
// R6: /harness:run copies the small args (spec, base, items, max_parallel, levels and the run bookkeeping) into the Workflow;
// the spec text each agent needs is in the context files harness args run wrote under .harness/runs/<run>/context/.
// The workflow sends a fingerprint of each small arg it got; this command rebuilds them with smallArgs, which args run
// prints, and each context file with contexts(), and names each arg and each context/<id>.json that differs or is missing.
// workflows/run.mjs keeps a copy of canon, fnv, fingerprint and UNSAFE (it cannot import): change both together.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, readJsonl, paths } from '../io.mjs';
import { NAME } from '../git-run.mjs';

const LEVELS = new URL('../../baseline/levels.json', import.meta.url);
const USAGE = 'usage: harness args-check <run> <slug> <level> --hashes <key>=<hex>,...';

// JSON with sorted keys, so key order never changes a fingerprint.
export const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).join(',')}]`
  : x && typeof x === 'object' ? `{${Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`
    : JSON.stringify(x ?? null));
// Copy-safe: printable ASCII without ' ` $ !. json() writes any other character as \\uXXXX, which JSON.parse reads back as itself.
export const UNSAFE = /[^\x20-\x7e]|['`$!]/;
export const json = (x) => JSON.stringify(x).replace(new RegExp(UNSAFE, 'g'), (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
// ponytail: FNV-1a, not a crypto hash. Ceiling: a collision hides a copy error. Upgrade: sha256 in both places.
export const fnv = (s) => { let h = 0x811c9dc5; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0; return h.toString(16); };
const pick = (keys) => (o) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// The small args the approved files decide; run, root, level, goal_mode, done and prior come from the call and the ledger.
export const fingerprint = (a, level) => Object.fromEntries(Object.entries({
  spec: a.spec ?? '',
  base: a.base ?? '',
  items: a.items ?? [],
  max_parallel: a.max_parallel ?? 4,
  levels: Object.fromEntries(Object.entries(a.levels ?? {}).filter(([, v]) => v?.[level] != null).map(([k, v]) => [k, v[level]])),
  mode: a.mode ?? 'planned',
}).map(([k, v]) => [k, fnv(canon(v))]));
// Each workflow reads levels[role][level] only.
export const slimLevels = (levels, level) => Object.fromEntries(Object.entries(levels).filter(([, v]) => v?.[level] != null).map(([k, v]) => [k, { [level]: v[level] }]));
// The small args harness args run prints and args-check rebuilds.
// base: a resumed run diffs from the fork begin recorded in its git.json; a resume with every item merged runs no begin,
// and plan.base predates the commits that landed on trunk before the fork (the approve and amend commits).
export function smallArgs(root, slug, level, runId) {
  const a = expectedArgs(root, slug, level);
  const state = runId && join(paths(root).runs, runId, 'git.json');
  return {
    spec: a.plan.spec?.id, base: (state && existsSync(state) && readJson(state).base) || a.plan.base, items: (a.plan.items ?? []).map(pick(['id', 'depends_on', 'model', 'tier'])),
    max_parallel: a.max_parallel ?? 4, levels: slimLevels(a.levels, level), mode: a.plan.mode ?? 'planned',
  };
}

// The args step 5 of the run skill builds from the approved files.
export function expectedArgs(root, slug, level) {
  const dir = join(paths(root).specs, slug);
  const spec = existsSync(join(dir, 'spec.json')) ? readJson(join(dir, 'spec.json')) : {};
  const plan = readJson(join(dir, 'plan.json'));
  const c = readJson(paths(root).constitution);
  return {
    plan, goal: spec.goal?.text, decisions: spec.decisions, requirements: spec.requirements, outcomes: spec.outcomes, scenarios: spec.scenarios,
    out_of_scope: spec.out_of_scope, review_focus: plan.review_focus, principles: c.principles, commands: c.commands,
    max_parallel: c.run?.max_parallel, levels: readJson(LEVELS),
  };
}

// R4: the context file of each plan item and of the final phase. harness args run writes them; args-check rebuilds them (R6).
export function contexts(root, slug, runId) {
  const a = expectedArgs(root, slug, 'full');
  const records = readJsonl(join(paths(root).runs, runId, 'ledger.jsonl'));
  const last = new Map(records.map((r) => [r.item, r]));
  const done = new Set(records.filter((r) => r.commit).map((r) => r.item));
  const text = ({ id, text }) => ({ id, text });
  const listed = (all, ids) => (ids ? (all ?? []).filter((x) => ids.includes(x.id)) : (all ?? [])).map(text);
  const previous = (id) => {
    const r = last.get(id);
    return r && !done.has(id) ? { previous_attempt: { findings: (r.findings ?? []).filter((f) => !f.refuted).map(({ severity, text }) => ({ severity, text })), rulings: r.rulings ?? [], concerns: r.concerns ?? [], ...(r.stop && { stop: r.stop }) } } : {};
  };
  const shared = {
    goal: a.goal ?? '', out_of_scope: a.out_of_scope ?? [], review_focus: a.review_focus ?? [], commands: a.commands ?? {}, principles: a.principles ?? [],
  };
  const items = a.plan.items ?? [];
  const out = {};
  for (const item of items) {
    const tests = item.tests ?? [];
    const ids = new Set([...(item.scenarios ?? []), ...tests.map((t) => t.scenario)]);
    const from = (id) => (done.has(id) ? { id, concerns: last.get(id).concerns ?? [], rulings: last.get(id).rulings ?? [] } : { id });
    out[item.id] = {
      item, goal: shared.goal, decisions: listed(a.decisions, item.context?.decisions),
      requirements: (a.requirements ?? []).filter((r) => (item.covers ?? []).includes(r.id)).map(text),
      outcomes: listed(a.outcomes, item.context?.outcomes), scenarios: (a.scenarios ?? []).filter((s) => ids.has(s.id)),
      principles: shared.principles, out_of_scope: shared.out_of_scope, review_focus: shared.review_focus, commands: shared.commands,
      facts: (a.plan.facts ?? []).filter((f) => item.context?.facts?.includes(f.id)),
      from_items: [...new Set([...(item.depends_on ?? []), ...(item.context?.from_items ?? [])])].map(from),
      ...previous(item.id),
    };
  }
  const paths_ = items.flatMap((i) => [...(i.files?.create ?? []), ...(i.files?.modify ?? []), ...(i.tests ?? []).map((t) => t.path)]);
  out.final = {
    item: {
      id: 'final', deliverable: 'Fix each finding.', covers: [], tests: [],
      checks: [...new Set([a.commands?.verify, ...(a.plan.final?.checks ?? [])])].map((run) => ({ kind: 'command', run })),
      files: { create: [], modify: [...new Set(paths_)] },
    },
    goal: shared.goal, decisions: (a.decisions ?? []).map(text), requirements: (a.requirements ?? []).filter((r) => r.priority === 'must').map(text),
    outcomes: (a.outcomes ?? []).map(text), principles: shared.principles, out_of_scope: shared.out_of_scope, review_focus: shared.review_focus,
    scenarios: a.scenarios ?? [], commands: shared.commands, ...previous('final'),
  };
  return out;
}

// The strict key=value parser of retro --tokens and args-check --hashes. Empty pairs are dropped, so '' gives {}.
export function pairs(text, ok, fail) {
  return Object.fromEntries(text.split(',').filter(Boolean).map((p) => {
    const parts = p.split('=');
    if (parts.length !== 2 || !parts[0] || !parts[1].trim() || !ok(parts[1])) throw fail();
    return parts;
  }));
}

export function run(args, { root }) {
  const [runId, slug, level] = args;
  const at = args.indexOf('--hashes');
  const usage = () => Object.assign(new Error(USAGE), { exit: 2 });
  if (!NAME.test(runId ?? '') || !NAME.test(slug ?? '') || !['lite', 'full', 'ultra'].includes(level) || at < 3 || args[at + 1] === undefined) throw usage();
  const got = pairs(args[at + 1], (v) => /^[0-9a-f]+$/.test(v), usage);
  if (!Object.keys(got).length) throw usage();
  const want = fingerprint(smallArgs(root, slug, level, runId), level);
  const ctxDir = join(paths(root).runs, runId, 'context');
  const onDisk = (id) => { const f = join(ctxDir, `${id}.json`); if (!existsSync(f)) return null; try { return canon(JSON.parse(readFileSync(f, 'utf8'))); } catch { return 'unparsable'; } }; // ponytail: the parse error text is dropped, the file is still named in data.differ; keep e.message if it is needed
  const differ = [
    ...Object.keys(want).filter((k) => got[k] !== want[k]),
    ...Object.entries(contexts(root, slug, runId)).filter(([id, c]) => onDisk(id) !== canon(c)).map(([id]) => `context/${id}.json`),
  ];
  if (differ.length) throw Object.assign(new Error(`the Workflow args differ from the approved files in: ${differ.join(', ')}. Start /harness:run again so it copies them exactly.`), { data: { differ } });
  return { ok: true };
}
