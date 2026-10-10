// harness intent init <dir> --dictation <text>
// harness intent append <dir> --phase spec|plan --q <text> --answer <text>
// R18, R143: <dir>/intent.json keeps the dictation and each answer verbatim, append only.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readJson, writeJson } from '../io.mjs';
import { validate } from '../validate.mjs';

const schema = readJson(new URL('../../schemas/intent.schema.json', import.meta.url));
const err = (message, exit, data) => Object.assign(new Error(message), { exit, ...(data && { data }) });
const USAGE = 'usage: harness intent init <dir> --dictation <text> | append <dir> --phase spec|plan --q <text> --answer <text>';

function save(file, intent) {
  const errs = validate(schema, intent);
  if (errs.length) throw err('invalid intent.json', 1, errs);
  writeJson(file, intent);
}

export function run(argv, { root }) {
  let p;
  try {
    p = parseArgs({ args: argv, allowPositionals: true, options: { dictation: { type: 'string' }, phase: { type: 'string' }, q: { type: 'string' }, answer: { type: 'string' } } });
  } catch (e) { throw err(`${e.message}. ${USAGE}`, 2); }
  const [sub, dir] = p.positionals, v = p.values;
  const file = dir && join(resolve(root, dir), 'intent.json');

  if (sub === 'init' && dir && v.dictation) {
    if (existsSync(file)) throw err('intent.json exists and is append only', 1);
    save(file, { dictation: v.dictation, rounds: [] });
    return { path: file };
  }
  if (sub === 'append' && dir && ['spec', 'plan'].includes(v.phase) && v.q && v.answer) {
    if (!existsSync(file)) throw err('no intent.json: run harness intent init first', 1);
    const intent = readJson(file);
    // ponytail: 1 round per call, id R<n>.Q1. Ceiling: a grilling round of 3 questions spans 3 rounds. Upgrade: --round <n>.
    const n = Math.max(0, ...intent.rounds.map((r) => r.n)) + 1;
    const id = `R${n}.Q1`;
    intent.rounds.push({ n, questions: [{ id, q: v.q, answer: v.answer, phase: v.phase }] });
    save(file, intent);
    return { id };
  }
  throw err(USAGE, 2);
}
