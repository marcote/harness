// harness args-check <run> <slug> <level> --hashes <key>=<hex>,...
// The run names the errors.jsonl that holds a failure's text (R11), so the summary can show which args differ.
// R172 (T8): /harness:run copies the approved files into the Workflow args by hand. The workflow sends a fingerprint of
// each arg it got; this command rebuilds the args from the approved files and names each one that differs.
// workflows/run.mjs keeps a copy of canon, fnv, fingerprint and UNSAFE (it cannot import): change both together.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, paths } from '../io.mjs';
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
// The fields the workflow reads, as step 5 of the run skill slims them.
export const fingerprint = (a, level) => Object.fromEntries(Object.entries({
  plan: { ...a.plan, approved: undefined, review_focus: undefined },
  goal: a.goal ?? '',
  decisions: (a.decisions ?? []).map(pick(['id', 'text'])),
  requirements: (a.requirements ?? []).map(pick(['id', 'text', 'priority'])),
  outcomes: (a.outcomes ?? []).map(pick(['id', 'text'])),
  scenarios: a.scenarios ?? [],
  out_of_scope: a.out_of_scope ?? [],
  review_focus: a.review_focus ?? [],
  principles: a.principles ?? [],
  commands: a.commands ?? {},
  max_parallel: a.max_parallel ?? 4,
  levels: Object.fromEntries(Object.entries(a.levels ?? {}).filter(([, v]) => v?.[level] != null).map(([k, v]) => [k, v[level]])),
}).map(([k, v]) => [k, fnv(canon(v))]));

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
  const want = fingerprint(expectedArgs(root, slug, level), level);
  const differ = Object.keys(want).filter((k) => got[k] !== want[k]);
  if (differ.length) throw Object.assign(new Error(`the Workflow args differ from the approved files in: ${differ.join(', ')}. Start /harness:run again so it copies them exactly.`), { data: { differ } });
  return { ok: true };
}
