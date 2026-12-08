// harness args run <slug> <run> [lite|full|ultra] [goal] [--resolution <item>=<answer id>]... | args spec-check <slug> [lite|full|ultra]
// Prints the Workflow args the skills pass verbatim. Smoke 3: each session built them with improvised python3 behind a
// permission prompt. Built here from the approved files, the run args pass args-check as printed.
// R1, R2: the run args are small, a few hundred bytes whatever the plan size: run, root, level, goal_mode, session, max_parallel,
// levels, spec, base, items {id, depends_on, model, tier}, mode (R8), done, and prior {item, stop?, resolution?}. D1: the spec text
// each agent needs goes to the context files this command writes under .harness/runs/<run>/context/ on each start and resume.
// spec-check: each call removes .harness/specs/<slug>/check/ and writes check/coverage.json {uncited: [{from, sentence}],
// requirements: [{id, text, priority}], out_of_scope: [text]}; the args carry its absolute path as coverage and uncited as [{n, from, at}]:
// n is the entry the critic reads, at the sentence's place in its source, which the label carries back (no model copies a sentence).
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJson, readJsonl, writeJson, paths } from '../io.mjs';
import { NAME } from '../git-run.mjs';
import { smallArgs, slimLevels, contexts, fnv } from './args-check.mjs';
import { specUncited, sourceSentences, norm } from '../coverage.mjs';

const USAGE = 'usage: harness args run <slug> <run> [lite|full|ultra] [goal] [--resolution <item>=<answer id>]... | args spec-check <slug> [lite|full|ultra]';
const bad = (m = USAGE) => Object.assign(new Error(m), { exit: 2 });
const LEVELS = ['lite', 'full', 'ultra'];
const answers = (intent) => new Map(intent.rounds.flatMap((r) => r.questions.filter((q) => q.answer !== undefined).map((q) => [q.id, q.answer])));

function runArgs(root, slug, runId, level, resolutions, goal) {
  const small = smallArgs(root, slug, level, runId);
  const ledgerF = join(paths(root).runs, runId, 'ledger.jsonl');
  const records = readJsonl(ledgerF);
  const last = [...new Map(records.map((r) => [r.item, r])).values()];
  // R2: the findings, rulings and concerns of an attempt are in its context file; prior keeps only stop and resolution.
  const prior = last.map(({ item, stop }) => ({ item, ...(stop && { stop }) }));
  // Items in flight when one stops may stop too: each stopped item can carry its own answer.
  const said = resolutions.length ? answers(readJson(join(paths(root).specs, slug, 'intent.json'))) : new Map();
  for (const r of resolutions) {
    const [item, id] = r.split('=');
    const p = prior.find((x) => x.item === item);
    if (!p || !said.has(id)) throw bad(`--resolution ${r}: no ledger record of ${item} or no answer ${id} in intent.json`);
    p.resolution = { id, text: said.get(id) };
  }
  // The run dir keeps the goal word, so a resume without it stays in goal mode.
  const goalF = join(paths(root).runs, runId, 'goal.json');
  if (goal && !existsSync(goalF)) writeJson(goalF, { at: new Date().toISOString() });
  // R8: the run dir keeps the mode of its first call, so a resume keeps it and args-check names mode if plan.json changed since.
  const modeF = join(paths(root).runs, runId, 'mode.json');
  if (!existsSync(modeF)) writeJson(modeF, { mode: small.mode });
  for (const [id, c] of Object.entries(contexts(root, slug, runId))) writeJson(join(paths(root).runs, runId, 'context', `${id}.json`), c);
  // R7: the session counter in the run dir goes up by 1 on each start and resume; a missing file counts as 0.
  const sessionF = join(paths(root).runs, runId, 'session');
  const session = (existsSync(sessionF) ? readJson(sessionF) : 0) + 1;
  writeJson(sessionF, session);
  return {
    run: runId, goal_mode: existsSync(goalF), level, session, ...small, mode: readJson(modeF).mode,
    done: [...new Set(records.filter((r) => r.commit).map((r) => r.item))], prior: prior.filter((p) => p.stop || p.resolution),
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
  // R5, R6: the critics read the sentences, the requirement list and the out-of-scope texts here; the args carry only the path and each n.
  const checkDir = join(paths(root).dot, 'specs', slug, 'check'), coverage = join(resolve(checkDir), 'coverage.json');
  rmSync(checkDir, { recursive: true, force: true });
  const uncited = specUncited(intent, spec);
  writeJson(coverage, {
    uncited, requirements: (spec.requirements ?? []).map(({ id, text, priority }) => ({ id, text, priority })),
    out_of_scope: (spec.out_of_scope ?? []).map((o) => o.text),
  });
  // R3, R7: the key is the string the workflow hashed before, so older fidelity.json rows still match. A requirement that
  // passed unchanged is not sent and gets no context file. R1: each other one gets check/<id>.json for its judge.
  const previous = existsSync(fidelity) ? readJson(fidelity) : [];
  const passedBefore = new Set(previous.filter((p) => !p.refuted && p.key).map((p) => `${p.id} ${p.key}`));
  const requirements = [];
  for (const r of spec.requirements ?? []) {
    const key = fnv(`${r.text}\0${JSON.stringify(r.source)}\0${sources[r.id] ?? ''}`);
    if (passedBefore.has(`${r.id} ${key}`)) continue;
    const path = join(resolve(checkDir), `${r.id}.json`);
    writeJson(path, { id: r.id, text: r.text, source: r.source, source_text: sources[r.id] ?? null });
    requirements.push({ id: r.id, path, key });
  }
  return {
    requirements, coverage, uncited: uncited.map((u, i) => ({ n: i + 1, from: u.from, at: sourceSentences(intent, u.from).indexOf(u.sentence) + 1 })), level, levels: slimLevels(readJson(new URL('../../baseline/levels.json', import.meta.url)), level),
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
  // The goal word is the last word of a run call, after the optional level.
  const goal = sub === 'run' && rest.at(-1) === 'goal' && rest.length > 1;
  const [runId, level, ...more] = sub === 'run' ? (goal ? rest.slice(0, -1) : rest) : [undefined, ...rest];
  if (more.length || (level !== undefined && !LEVELS.includes(level))) throw bad();
  const lv = level ?? readJson(paths(root).constitution).level ?? 'full';
  if (sub === 'run' && NAME.test(runId ?? '')) return runArgs(root, slug, runId, lv, resolutions, goal);
  if (sub === 'spec-check' && !resolutions.length) return specCheckArgs(root, slug, lv);
  throw bad();
}
