// harness intent init <dir> --dictation <text>
// harness intent append <dir> --phase spec|plan --q <text> --answer <text> [--auto]
// harness intent append <dir> --phase idea --kind decision|assumption|challenge --q <text> --answer <text>
// --kind is required with --phase idea and refused with spec or plan.
// idea only: --destination investigate|accept|drop (kind assumption); --of <question id> [--outcome holds|refuted --research <researcher file path>] (outcome needs kind assumption, --of and --research). Each is refused with spec or plan (exit 2); an --of id missing from intent.json exits 1.
// harness intent append <dir> --phase idea --kind challenge --pass-file <challenger file>: validates the file against schemas/agents/challenger.schema.json (exit 1 on errors), appends 1 round with 1 unanswered question per challenge, prints {ids}; 0 challenges append no round. Refused with spec or plan (exit 2). Without --pass-file, kind challenge needs --of.
// harness intent card <dir>: reads the idea-phase questions of intent.json, prints {rounds, decisions, facts, assumptions: {destined, open, ids}, challenges: {answered, open, ids}, passes, ready}; no score; exit 1 without intent.json.
// harness intent discard <dir> --reason[-file] <text|path>: writes <dir>/discarded.json {reason, at}; dir and intent.json stay; exit 1 without intent.json or when discarded.json exists (the first reason stays).
// --auto marks the question auto: true (goal mode: the answer is the recommended one, not the user's words).
// Each text option X also reads as --X-file <path>: free text never passes through a shell (no $(...), no leading '-').
// R18, R143: <dir>/intent.json keeps the dictation and each answer verbatim, append only.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readJson, writeJson } from '../io.mjs';
import { validate } from '../validate.mjs';

const schema = readJson(new URL('../../schemas/intent.schema.json', import.meta.url));
const challengerSchema = readJson(new URL('../../schemas/agents/challenger.schema.json', import.meta.url));
const err = (message, exit, data) => Object.assign(new Error(message), { exit, ...(data && { data }) });
const USAGE = 'usage: harness intent init <dir> --dictation[-file] <text|path> | append <dir> --phase spec|plan --q[-file] <text|path> --answer[-file] <text|path> [--auto] | append <dir> --phase idea --kind decision|assumption|challenge --q[-file] <text|path> --answer[-file] <text|path> [--destination investigate|accept|drop] [--of <id> [--outcome holds|refuted --research <researcher file path>]] | append <dir> --phase idea --kind challenge --pass-file <challenger file> | card <dir> | discard <dir> --reason[-file] <text|path> (a reply to a challenge needs --of)';

// Questions marked auto (goal mode answers), in file order; [] without intent.json.
export function autoAnswers(dir) {
  const file = join(dir, 'intent.json');
  if (!existsSync(file)) return [];
  return readJson(file).rounds.flatMap((r) => r.questions).filter((q) => q.auto === true);
}

function save(file, intent) {
  const errs = validate(schema, intent);
  if (errs.length) throw err('invalid intent.json', 1, errs);
  writeJson(file, intent);
}

// Readiness card from the idea-phase questions alone; no score.
function card(intent) {
  const rounds = intent.rounds.filter((r) => r.questions.some((q) => q.phase === 'idea'));
  const qs = rounds.flatMap((r) => r.questions.filter((q) => q.phase === 'idea'));
  const assumptions = qs.filter((q) => q.kind === 'assumption' && !q.of);
  const destination = (a) => qs.filter((q) => q.kind === 'assumption' && q.of === a.id && q.destination).at(-1)?.destination ?? a.destination;
  const settled = (a) => ['accept', 'drop'].includes(destination(a)) || (destination(a) === 'investigate' && qs.some((q) => q.of === a.id && q.outcome));
  const openAssumptions = assumptions.filter((a) => !settled(a));
  const passes = rounds.filter((r) => r.questions.every((q) => q.kind === 'challenge' && q.answer === undefined));
  const openChallenges = (passes.at(-1)?.questions ?? []).filter((c) => !qs.some((q) => q.kind === 'challenge' && q.of === c.id));
  const nChallenges = passes.at(-1)?.questions.length ?? 0;
  return {
    rounds: rounds.length,
    decisions: qs.filter((q) => q.kind === 'decision').length,
    facts: qs.filter((q) => q.outcome === 'holds').length,
    assumptions: { destined: assumptions.length - openAssumptions.length, open: openAssumptions.length, ids: openAssumptions.map((a) => a.id) },
    challenges: { answered: nChallenges - openChallenges.length, open: openChallenges.length, ids: openChallenges.map((c) => c.id) },
    passes: passes.length,
    ready: !openAssumptions.length && !openChallenges.length,
  };
}

export function run(argv, { root }) {
  let p;
  try {
    const s = { type: 'string' };
    p = parseArgs({ args: argv, allowPositionals: true, options: { auto: { type: 'boolean' }, dictation: s, 'dictation-file': s, phase: s, kind: s, destination: s, of: s, outcome: s, research: s, 'pass-file': s, q: s, 'q-file': s, answer: s, 'answer-file': s, reason: s, 'reason-file': s } });
  } catch (e) { throw err(`${e.message}. ${USAGE}`, 2); }
  const [sub, dir] = p.positionals, v = p.values;
  for (const k of ['dictation', 'q', 'answer', 'reason']) if (v[`${k}-file`] !== undefined) v[k] = readFileSync(resolve(root, v[`${k}-file`]), 'utf8');
  const file = dir && join(resolve(root, dir), 'intent.json');

  if (sub === 'init' && dir && v.dictation) {
    if (existsSync(file)) throw err('intent.json exists and is append only', 1);
    save(file, { dictation: v.dictation, rounds: [] });
    return { path: file };
  }
  if (sub === 'card' && dir) {
    if (!existsSync(file)) throw err('no intent.json: run harness intent init first', 1);
    return card(readJson(file));
  }
  if (sub === 'discard' && dir && v.reason) {
    if (!existsSync(file)) throw err('no intent.json: run harness intent init first', 1);
    const marker = join(resolve(root, dir), 'discarded.json');
    if (existsSync(marker)) throw err('already discarded: the first reason stays', 1);
    writeJson(marker, { reason: v.reason, at: new Date().toISOString() });
    return { path: marker };
  }
  const pass = v['pass-file'];
  if (sub === 'append' && dir && v.phase === 'idea' && v.kind === 'challenge' && pass !== undefined && [v.q, v.answer, v.of, v.destination, v.outcome, v.research].every((x) => x === undefined)) {
    if (!existsSync(file)) throw err('no intent.json: run harness intent init first', 1);
    const result = readJson(resolve(root, pass));
    const errs = validate(challengerSchema, result);
    if (errs.length) throw err('invalid challenger pass', 1, errs);
    const { challenges } = result;
    const intent = readJson(file);
    if (!challenges.length) return { ids: [] };
    const n = Math.max(0, ...intent.rounds.map((r) => r.n)) + 1;
    const questions = challenges.map((c, i) => ({ id: `R${n}.Q${i + 1}`, q: `${c.challenge}\nEvidence: ${c.evidence.map((e) => `${e.file}:${e.lines}`).join(', ')}\n${c.question}`, recommended: c.recommended, phase: 'idea', kind: 'challenge' }));
    intent.rounds.push({ n, questions });
    save(file, intent);
    return { ids: questions.map((q) => q.id) };
  }
  const kindOk = v.phase === 'idea' ? ['decision', 'assumption', 'challenge'].includes(v.kind) : v.kind === undefined;
  const { destination, of, outcome, research } = v;
  const ideaOk = pass === undefined && (v.phase === 'idea'
    ? (v.kind !== 'challenge' || of !== undefined) && (destination === undefined || (v.kind === 'assumption' && ['investigate', 'accept', 'drop'].includes(destination)))
      && (outcome === undefined ? research === undefined : v.kind === 'assumption' && of !== undefined && research && ['holds', 'refuted'].includes(outcome))
    : [destination, of, outcome, research].every((x) => x === undefined));
  if (sub === 'append' && dir && ['spec', 'plan', 'idea'].includes(v.phase) && kindOk && ideaOk && v.q && v.answer) {
    if (!existsSync(file)) throw err('no intent.json: run harness intent init first', 1);
    const intent = readJson(file);
    if (of !== undefined && !intent.rounds.some((r) => r.questions.some((q) => q.id === of))) throw err(`--of ${of} names no question of intent.json`, 1);
    // ponytail: 1 round per call, id R<n>.Q1. Ceiling: a grilling round of 3 questions spans 3 rounds. Upgrade: --round <n>.
    const n = Math.max(0, ...intent.rounds.map((r) => r.n)) + 1;
    const id = `R${n}.Q1`;
    intent.rounds.push({ n, questions: [{ id, q: v.q, answer: v.answer, phase: v.phase, ...(v.kind && { kind: v.kind }), ...(destination && { destination }), ...(of && { of }), ...(outcome && { outcome, research }), ...(v.auto && { auto: true }) }] });
    save(file, intent);
    return { id };
  }
  throw err(USAGE, 2);
}
