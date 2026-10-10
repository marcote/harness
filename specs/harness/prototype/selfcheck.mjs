// throwaway: subset of L1/L2/L3/L5/L6 to self-review the harness spec
import { readFileSync } from 'node:fs';
const [specP, intentP, figP] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specP, 'utf8')), intent = JSON.parse(readFileSync(intentP, 'utf8')), fig = JSON.parse(readFileSync(figP, 'utf8'));
const norm = s => s.toLowerCase().replace(/\s+/g, ' ');
const texts = [intent.dictation, ...intent.rounds.flatMap(r => r.questions.map(q => q.answer))].map(norm);
const answers = new Set(intent.rounds.flatMap(r => r.questions.map(q => q.id)));
const ids = k => new Set(spec[k].map(x => x.id));
const D = ids('decisions'), A = ids('assumptions'), F = ids('facts'), Sc = ids('scenarios'), U = ids('surfaces');
const errs = [];
const src = (p, s) => {
  const [k, v] = Object.entries(s)[0];
  if (k === 'quote' && !texts.some(t => t.includes(norm(v)))) errs.push(`${p}: quote not found: ${v}`);
  if (k === 'answer' && !answers.has(v)) errs.push(`${p}: answer missing ${v}`);
  if (k === 'decision' && !D.has(v)) errs.push(`${p}: decision missing ${v}`);
  if (k === 'assumption' && !A.has(v)) errs.push(`${p}: assumption missing ${v}`);
  if (k === 'fact' && !F.has(v)) errs.push(`${p}: fact missing ${v}`);
};
src('/goal', spec.goal.source);
const O = ids('outcomes'); spec.outcomes.forEach((o, i) => src(`/outcomes/${i}`, o.source));
const warns = [];
for (const k of ['decisions', 'requirements', 'out_of_scope']) spec[k].forEach((x, i) => src(`/${k}/${i}`, x.source));
const used = new Set();
spec.requirements.forEach((r, i) => { if (!r.serves?.length || r.serves.some(o => !O.has(o))) errs.push(`/requirements/${i}: bad serves`); if (!['must','later'].includes(r.priority)) errs.push(`/requirements/${i}: bad priority`); if (r.priority === 'later' && !r.add_when) errs.push(`/requirements/${i}: later without add_when`); if (r.source.assumption && r.priority === 'must') errs.push(`/requirements/${i}: assumption-sourced must`); if (!r.scenarios.length) errs.push(`/requirements/${i}: no scenario`); r.scenarios.forEach(s => { used.add(s); if (!Sc.has(s)) errs.push(`/requirements/${i}: scenario missing ${s}`); }); });
spec.scenarios.forEach((s, i) => { if (!used.has(s.id)) errs.push(`/scenarios/${i}: unused`); if (!U.has(s.surface)) errs.push(`/scenarios/${i}: surface missing`); });
const steps = new Set(fig.props.steps.map(s => s.id));
for (const s of Sc) if (!steps.has(s)) errs.push(`figure: no step ${s}`);
for (const s of steps) if (!Sc.has(s)) errs.push(`figure: extra step ${s}`);
const all = ids('requirements'); if (all.size !== spec.requirements.length) errs.push('duplicate requirement id');
const vague = /(?<![\w-])(fast|robust|properly|gracefully|appropriate|scalable|efficient|as needed|etc)(?![\w-])/i, modal = /\b(should|may|might|could)\b/i;
const check = (p, t, strict) => {
  for (const sent of t.split(/(?<=\.)\s+/)) if (sent.split(/\s+/).length > 25) warns.push(`${p}: sentence > 25 words`);
  if (strict && modal.test(t)) errs.push(`${p}: weak modal`);
  if (vague.test(t) && !/\d/.test(t)) errs.push(`${p}: vague word`);
};
spec.requirements.forEach((r, i) => check(`/requirements/${i}`, r.text, true));
spec.decisions.forEach((r, i) => check(`/decisions/${i}`, r.text));
spec.scenarios.forEach((s, i) => { [...s.given, s.when].forEach((t, j) => check(`/scenarios/${i}/${j}`, t)); s.then.forEach((t, j) => check(`/scenarios/${i}/then/${j}`, t, true)); });
// L13: each assumption names a retro signal
spec.assumptions.forEach((a, i) => { if (!a.signal) errs.push(`/assumptions/${i}: no signal`); });
// L12: each sentence is cited, cut_by-cited, answer-cited or labeled
{ const all = [spec.goal, ...spec.decisions, ...spec.requirements, ...spec.out_of_scope, ...spec.outcomes];
  const qs = all.map(x => x.source?.quote).filter(Boolean).map(norm);
  const cited = new Set([...all.map(x => x.source?.answer), ...spec.requirements.map(r => r.cut_by), ...spec.requirements.map(r => r.amended_by)].filter(Boolean));
  const labeled = new Set((spec.coverage ?? []).map(c => norm(c.sentence)));
  const texts = [['dictation', intent.dictation], ...intent.rounds.flatMap(r => r.questions.map(q => [q.id, q.answer]))];
  for (const [id, t] of texts) { if (cited.has(id)) continue;
    for (const sent of t.split(/(?<=[.?!])\s+|\n+/).map(x => x.trim()).filter(x => x.length > 3))
      if (!qs.some(q => norm(sent).includes(q) || q.includes(norm(sent))) && !labeled.has(norm(sent))) errs.push(`L12 ${id}: uncited: ${sent}`); } }
console.log(JSON.stringify({ ok: !errs.length, errors: errs, warnings: warns, counts: { outcomes: O.size, later: spec.requirements.filter(r => r.priority === 'later').length, decisions: D.size, assumptions: A.size, requirements: all.size, scenarios: Sc.size } }, null, 1));
