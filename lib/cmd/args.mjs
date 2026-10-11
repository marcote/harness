// harness args run <slug> <run> [lite|full|ultra] [--resolution <item>=<answer id>] | args spec-check <slug> [lite|full|ultra]
// Prints the Workflow args the skills pass verbatim. Smoke 3: each session built them with improvised python3 behind a
// permission prompt. Built here from the approved files, the run args pass args-check as printed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, paths } from '../io.mjs';
import { NAME } from '../git-run.mjs';
import { expectedArgs } from './args-check.mjs';
import { specUncited, norm } from '../coverage.mjs';

const USAGE = 'usage: harness args run <slug> <run> [lite|full|ultra] [--resolution <item>=<answer id>] | args spec-check <slug> [lite|full|ultra]';
const bad = (m = USAGE) => Object.assign(new Error(m), { exit: 2 });
const LEVELS = ['lite', 'full', 'ultra'];
const pick = (keys) => (o) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// Each workflow reads levels[role][level] only.
const slimLevels = (levels, level) => Object.fromEntries(Object.entries(levels).filter(([, v]) => v?.[level] != null).map(([k, v]) => [k, { [level]: v[level] }]));
const answers = (intent) => new Map(intent.rounds.flatMap((r) => r.questions.map((q) => [q.id, q.answer])));

function runArgs(root, slug, runId, level, resolution) {
  const a = expectedArgs(root, slug, level);
  const ledgerF = join(paths(root).runs, runId, 'ledger.jsonl');
  const records = existsSync(ledgerF) ? readFileSync(ledgerF, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const last = [...new Map(records.map((r) => [r.item, r])).values()];
  const prior = last.map(pick(['item', 'concerns', 'rulings', 'stop', 'findings']));
  if (resolution) {
    const [item, id] = resolution.split('=');
    const text = answers(readJson(join(paths(root).specs, slug, 'intent.json'))).get(id);
    const p = prior.find((x) => x.item === item);
    if (!p || text === undefined) throw bad(`--resolution ${resolution}: no ledger record of ${item} or no answer ${id} in intent.json`);
    p.resolution = { id, text };
  }
  return {
    run: runId, plan: { ...a.plan, approved: undefined, review_focus: undefined }, goal: a.goal ?? '',
    decisions: (a.decisions ?? []).map(pick(['id', 'text'])), requirements: (a.requirements ?? []).map(pick(['id', 'text', 'priority'])),
    outcomes: (a.outcomes ?? []).map(pick(['id', 'text'])), scenarios: a.scenarios ?? [], out_of_scope: a.out_of_scope ?? [],
    review_focus: a.review_focus ?? [], principles: a.principles ?? [], commands: a.commands ?? {}, max_parallel: a.max_parallel ?? 4,
    levels: slimLevels(a.levels, level), level,
    done: [...new Set(records.filter((r) => r.commit).map((r) => r.item))], prior,
  };
}

function specCheckArgs(root, slug, level) {
  const dir = join(paths(root).specs, slug);
  const spec = readJson(join(dir, 'spec.json')), intent = readJson(join(dir, 'intent.json')), said = answers(intent);
  const by = (list, id, key) => (list ?? []).find((x) => x.id === id)?.[key];
  // A quote names the dictation or the answer that holds it (L2 checks one does).
  const text = {
    quote: (q) => [intent.dictation, ...said.values()].find((t) => norm(t).includes(norm(q))) ?? intent.dictation,
    answer: (id) => said.get(id), fact: (id) => by(spec.facts, id, 'claim'), assumption: (id) => by(spec.assumptions, id, 'text'), decision: (id) => by(spec.decisions, id, 'text'),
  };
  const sources = Object.fromEntries((spec.requirements ?? []).map((r) => [r.id, [
    ...Object.entries(r.source ?? {}).map(([k, v]) => text[k]?.(v)),
    r.amended_by && `Amended by ${r.amended_by}: ${said.get(r.amended_by)}`,
  ].filter(Boolean).join('\n')]));
  const fidelity = join(paths(root).dot, 'specs', slug, 'fidelity.json');
  return {
    requirements: spec.requirements ?? [], sources, out_of_scope: spec.out_of_scope ?? [], uncited: specUncited(intent, spec),
    previous: existsSync(fidelity) ? readJson(fidelity) : [], level, levels: slimLevels(readJson(new URL('../../baseline/levels.json', import.meta.url)), level),
  };
}

export function run(args, { root }) {
  const at = args.indexOf('--resolution');
  const resolution = at >= 0 ? args[at + 1] : undefined;
  const pos = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  const [sub, slug, ...rest] = pos;
  const level = rest.find((x) => LEVELS.includes(x)) ?? readJson(paths(root).constitution).level ?? 'full';
  if (!NAME.test(slug ?? '') || (at >= 0 && !/^[\w-]+=[\w.-]+$/.test(resolution ?? ''))) throw bad();
  if (sub === 'run' && NAME.test(rest[0] ?? '')) return runArgs(root, slug, rest[0], level, resolution);
  if (sub === 'spec-check' && at < 0) return specCheckArgs(root, slug, level);
  throw bad();
}
