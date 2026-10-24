// harness coverage set <dir> <labels.json>: merges coverage labels [{from, at | sentence, label, ref}] into <dir>/spec.json.
// A label from the spec-check workflow names its sentence by from and at; the sentence is read from intent.json here.
// harness coverage uncited <dir>: the dictation and spec-phase answer sentences no quote, answer source or label covers (L12).
// R122: labels persist in spec.coverage. R123: a lost_intent label names the item it became.
import { join, resolve } from 'node:path';
import { readJson, writeJson } from '../io.mjs';
import { validate } from '../validate.mjs';
import { norm, specUncited, sourceSentences } from '../coverage.mjs';

const specSchema = readJson(new URL('../../schemas/spec.schema.json', import.meta.url));
const item = specSchema.properties.coverage.items;
const err = (message, exit, data) => Object.assign(new Error(message), { exit, ...(data && { data }) });

export function run([sub, dir, labelsFile], { root }) {
  if (sub === 'uncited' && dir) return specUncited(readJson(join(resolve(root, dir), 'intent.json')), readJson(join(resolve(root, dir), 'spec.json')));
  if (sub !== 'set' || !dir || !labelsFile) throw err('usage: harness coverage set <dir> <labels.json> | uncited <dir>', 2);
  const path = join(resolve(root, dir), 'spec.json');
  const spec = readJson(path);
  const raw = readJson(resolve(root, labelsFile));
  if (!Array.isArray(raw)) throw err('labels.json must be an array of {from, at | sentence, label, ref}', 2);

  const errs = [];
  const intent = raw.some((l) => l?.at !== undefined) && readJson(join(resolve(root, dir), 'intent.json'));
  const labels = raw.map(({ at, ...l }, i) => {
    if (at === undefined) return l;
    const sentence = Number.isInteger(at) && at > 0 && sourceSentences(intent, l.from)[at - 1];
    if (!sentence) errs.push({ pointer: `/${i}/at`, message: `${l.from} has no sentence ${at}` });
    return { ...l, sentence: sentence || '' };
  });
  errs.push(...labels.flatMap((l, i) => validate(item, l, `/${i}`, specSchema)));
  // A requirement id covers later items too; out-of-scope items have no id, so they are named by pointer.
  const refs = new Set([...(spec.requirements ?? []).map((r) => r.id), ...(spec.out_of_scope ?? []).map((_, i) => `/out_of_scope/${i}`)]);
  labels.forEach((l, i) => {
    if (l.label === 'lost_intent' && !refs.has(l.ref)) errs.push({ pointer: `/${i}/ref`, message: 'lost_intent needs ref to a requirement id or /out_of_scope/<i> it became' });
  });
  if (errs.length) throw err('invalid coverage labels', 1, errs);

  // A new label for the same sentence replaces the old one.
  const key = (l) => `${l.from}\n${norm(l.sentence)}`;
  const coverage = [...new Map([...(spec.coverage ?? []), ...labels].map((l) => [key(l), l])).values()];
  writeJson(path, { ...spec, coverage });
  return { coverage: coverage.length };
}
