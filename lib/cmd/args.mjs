// harness args run <slug> <run> [lite|full|ultra] [--resolution <item>=<answer id>]... | args spec-check <slug> [lite|full|ultra]
// Prints the Workflow args the skills pass verbatim. Smoke 3: each session built them with improvised python3 behind a
// permission prompt. Built here from the approved files, the run args pass args-check as printed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, paths } from '../io.mjs';
import { NAME } from '../git-run.mjs';
import { expectedArgs } from './args-check.mjs';
import { specUncited, norm } from '../coverage.mjs';

const USAGE = 'usage: harness args run <slug> <run> [lite|full|ultra] [--resolution <item>=<answer id>]... | args spec-check <slug> [lite|full|ultra]';
const bad = (m = USAGE) => Object.assign(new Error(m), { exit: 2 });
const LEVELS = ['lite', 'full', 'ultra'];
const pick = (keys) => (o) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// Each workflow reads levels[role][level] only.
const slimLevels = (levels, level) => Object.fromEntries(Object.entries(levels).filter(([, v]) => v?.[level] != null).map(([k, v]) => [k, { [level]: v[level] }]));
const answers = (intent) => new Map(intent.rounds.flatMap((r) => r.questions.map((q) => [q.id, q.answer])));

function runArgs(root, slug, runId, level, resolutions) {
  const a = expectedArgs(root, slug, level);
  const ledgerF = join(paths(root).runs, runId, 'ledger.jsonl');
  const records = existsSync(ledgerF) ? readFileSync(ledgerF, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const last = [...new Map(records.map((r) => [r.item, r])).values()];
  const prior = last.map(pick(['item', 'concerns', 'rulings', 'stop', 'findings']));
  // Items in flight when one stops may stop too: each stopped item can carry its own answer.
  const said = resolutions.length ? answers(readJson(join(paths(root).specs, slug, 'intent.json'))) : new Map();
  for (const r of resolutions) {
    const [item, id] = r.split('=');
    const p = prior.find((x) => x.item === item);
    if (!p || !said.has(id)) throw bad(`--resolution ${r}: no ledger record of ${item} or no answer ${id} in intent.json`);
    p.resolution = { id, text: said.get(id) };
  }
  return {
    run: runId, plan: { ...a.plan, approved: undefined, review_focus: undefined }, goal: a.goal ?? '',
    decisions: (a.decisions ?? []).map(pick(['id', 'text'])), requirements: (a.requirements ?? []).map(pick(['id', 'text', 'priority'])),
    outcomes: (a.outcomes ?? []).map(pick(['id', 'text'])), scenarios: a.scenarios ?? [], out_of_scope: a.out_of_scope ?? [],
    review_focus: a.review_focus ?? [], principles: a.principles ?? [], commands: a.commands ?? {}, max_parallel: a.max_parallel ?? 4,
    levels: slimLevels(a.levels, level), level,
    done: [...new Set(records.filter((r) => r.commit).map((r) => r.item))], prior,
    // The runner writes JSON arguments with the Write tool, which takes an absolute path.
    root,
  };
}

function specCheckArgs(root, slug, level) {
  const dir = join(paths(root).specs, slug);
  const spec = readJson(join(dir, 'spec.json')), intent = readJson(join(dir, 'intent.json')), said = answers(intent);
  const by = (list, id, key) => (list ?? []).find((x) => x.id === id)?.[key];
  // An answer carries its question: "agree with the recommendations" means nothing to a judge without it.
  const qs = new Map(intent.rounds.flatMap((r) => r.questions.map((q) => [q.id, q.q])));
  const qa = (id) => said.has(id) && `Q: ${qs.get(id) ?? ''}\nA: ${said.get(id)}`;
  // A quote names the dictation or the answer that holds it (L2 checks one does).
  const text = {
    quote: (q) => [intent.dictation, ...said.values()].find((t) => norm(t).includes(norm(q))) ?? intent.dictation,
    answer: qa, fact: (id) => by(spec.facts, id, 'claim'), assumption: (id) => by(spec.assumptions, id, 'text'), decision: (id) => by(spec.decisions, id, 'text'),
  };
  const sources = Object.fromEntries((spec.requirements ?? []).map((r) => [r.id, [
    ...Object.entries(r.source ?? {}).map(([k, v]) => text[k]?.(v)),
    r.amended_by && `Amended by ${r.amended_by}:\n${qa(r.amended_by)}`,
  ].filter(Boolean).join('\n')]));
  const fidelity = join(paths(root).dot, 'specs', slug, 'fidelity.json');
  return {
    requirements: spec.requirements ?? [], sources, out_of_scope: spec.out_of_scope ?? [], uncited: specUncited(intent, spec),
    previous: existsSync(fidelity) ? readJson(fidelity) : [], level, levels: slimLevels(readJson(new URL('../../baseline/levels.json', import.meta.url)), level),
  };
}

export function run(args, { root }) {
  const resolutions = [], pos = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== '--resolution') pos.push(args[i]);
    else if (/^[\w-]+=[\w.-]+$/.test(args[i + 1] ?? '')) resolutions.push(args[++i]);
    else throw bad();
  }
  const [sub, slug, ...rest] = pos;
  if (!NAME.test(slug ?? '')) throw bad();
  // Each word is known: a mistyped level is refused, not replaced by the constitution level.
  const [runId, level, ...more] = sub === 'run' ? rest : [undefined, ...rest];
  if (more.length || (level !== undefined && !LEVELS.includes(level))) throw bad();
  const lv = level ?? readJson(paths(root).constitution).level ?? 'full';
  if (sub === 'run' && NAME.test(runId ?? '')) return runArgs(root, slug, runId, lv, resolutions);
  if (sub === 'spec-check' && !resolutions.length) return specCheckArgs(root, slug, lv);
  throw bad();
}
