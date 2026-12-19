import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJson, writeJson, blobOf, paths } from './io.mjs';
import { validate } from './validate.mjs';

const schema = readJson(new URL('../schemas/memory-entry.schema.json', import.meta.url));
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // trust boundary: id becomes a file name
const bad = (msg, exit = 1) => Object.assign(new Error(msg), { exit });
const fileOf = (root, id) => {
  if (!SAFE_ID.test(String(id))) throw bad(`invalid memory id: ${id}`, 2);
  return join(paths(root).memory, `${id}.json`);
};

// R103: 1 file per entry. R151: a spec pointer stays a pointer; no text copy is stored.
export function writeEntry(root, entry) {
  const e = { status: 'open', ...entry };
  e.id ??= `${e.kind}-${randomBytes(4).toString('hex')}`;
  const errs = validate(schema, e);
  if (errs.length) throw bad(`invalid memory entry: ${errs.map((x) => `${x.pointer || '/'} ${x.message}`).join('; ')}`);
  if (existsSync(fileOf(root, e.id))) throw bad(`memory entry exists: ${e.id}`);
  writeJson(fileOf(root, e.id), e);
  return e.id;
}

export const readEntry = (root, id) => {
  const f = fileOf(root, id);
  if (!existsSync(f)) throw bad(`no memory entry: ${id}`);
  return readJson(f);
};

// Reads the pointed spec text: harness/specs/<spec.id>/spec.json, the object whose id is spec.ref.
// ponytail: scans top-level arrays one level deep, text from text|claim. Upgrade: JSON pointer refs if spec items nest deeper.
export function resolve(root, entry) {
  if (entry.text) return entry.text;
  const { id, ref } = entry.spec ?? {};
  if (!id) return null;
  const f = join(paths(root).specs, id, 'spec.json');
  if (!existsSync(f)) throw bad(`spec not found: ${id}`);
  const spec = readJson(f);
  for (const v of Object.values(spec)) {
    const hit = Array.isArray(v) && v.find((x) => x && x.id === ref);
    if (hit) return hit.text ?? hit.claim ?? null;
  }
  throw bad(`spec ${id} has no item ${ref}`);
}

// ponytail: reads every entry file per call. Ceiling: a few thousand entries. Upgrade: one index file.
export function all(root) {
  const dir = paths(root).memory;
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(join(dir, f)));
}

const fresh = (root, e) => {
  try { return !!e.blob && e.files.length > 0 && e.files.every((f) => blobOf(f, { cwd: root }) === e.blob); }
  catch { return false; } // file gone: stale
};

// R110: overlap by files; facts keep only entries whose blob still matches.
export function match(root, files) {
  const set = new Set(files);
  const hit = all(root).filter((e) => e.files.some((f) => set.has(f)));
  return {
    open: hit.filter((e) => e.status === 'open' && e.kind !== 'fact'),
    decisions: hit.filter((e) => e.kind === 'decision' && e.status === 'active'),
    facts: hit.filter((e) => e.kind === 'fact' && e.status !== 'superseded' && fresh(root, e)),
  };
}

function patch(root, id, fields) {
  const e = { ...readEntry(root, id), ...fields };
  const errs = validate(schema, e);
  if (errs.length) throw bad(`invalid ${Object.keys(fields).join(', ')}: ${JSON.stringify(Object.values(fields))}`, 2);
  writeJson(fileOf(root, id), e);
  return e;
}
export const setStatus = (root, id, status) => patch(root, id, { status });
export const close = (root, id, reason) => patch(root, id, { status: 'done', reason });
export const setFiles = (root, id, files) => patch(root, id, { files });
export const addEvidence = (root, id, ev) => patch(root, id, { evidence: [...(readEntry(root, id).evidence ?? []), ev] });

// R111: open entries by kind; facts excluded, as in match().open.
export const counts = (root) =>
  all(root).filter((e) => e.status === 'open' && e.kind !== 'fact').reduce((c, e) => ({ ...c, [e.kind]: (c[e.kind] ?? 0) + 1 }), {});
