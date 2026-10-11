// harness proposal add <json> | accept <id> | reject <id> --reason <text> | verdict <gate-run-n> --reason <text>   (R89, R91, R93, R94, R95)
// Free text also reads from a file: add --file <path>, --reason-file <path>. It then never passes through a shell.
// harness/proposals.json is an array of schemas/proposal.schema.json objects.
// add takes the schema fields plus optional pattern: the retro signal key. The id becomes <pattern>.<n>, so retro finds rejections (R95).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJson, writeJson, appendJsonl, paths } from '../io.mjs';
import { validate } from '../validate.mjs';

const schema = (f) => readJson(new URL(`../../schemas/${f}`, import.meta.url));
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // trust boundary: id becomes a file name
const usage = (m) => Object.assign(new Error(`${m}; usage: harness proposal add <json> | add --file <path> | accept <id> | reject <id> --reason[-file] <text|path> | verdict <gate-run-n> --reason[-file] <text|path>`), { exit: 2 });
const errText = (errs) => errs.map((x) => `${x.pointer || '/'} ${x.message}`).join('; ');

// ponytail: project change grammar is "set <path> = <json>[ ; ...]"; a path segment matches an array element by id.
// A missing object key on the path is created; the constitution schema then rejects a key it does not know.
// Ceiling: sets values only, no add or remove. Upgrade: JSON Patch when a proposal needs structural edits.
function applyChange(doc, change) {
  for (const part of change.split(/\s;\s/)) {
    const m = /^set\s+(\S+)\s*=\s*([\s\S]+)$/.exec(part.trim());
    if (!m) throw usage(`project change must read "set <path> = <json>": ${part}`);
    let value;
    try { value = JSON.parse(m[2]); } catch { throw usage(`change value is not JSON: ${m[2]}`); }
    const segs = m[1].split('.');
    const last = segs.pop();
    let node = doc;
    for (const s of segs) {
      if (node && typeof node === 'object' && !Array.isArray(node) && !(s in node)) node[s] = {};
      node = Array.isArray(node) ? node.find((x) => x?.id === s) : node?.[s];
      if (node === undefined || node === null || typeof node !== 'object') throw usage(`no such path: ${m[1]}`);
    }
    if (Array.isArray(node)) throw usage(`path ends on an array: ${m[1]}`);
    node[last] = value;
  }
}

export function run([sub, arg, ...rest], { root }) {
  const p = paths(root);
  const list = existsSync(p.proposals) ? readJson(p.proposals) : [];
  const find = () => {
    const x = list.find((q) => q.id === arg);
    if (!x) throw usage(`no proposal: ${arg}`);
    if (x.status !== 'pending') throw usage(`proposal ${arg} is ${x.status}`);
    return x;
  };
  const at = new Date().toISOString();
  const read = (f) => readFileSync(resolve(root, f), 'utf8');
  const reason = rest[0] === '--reason' ? rest[1] : rest[0] === '--reason-file' && rest[1] ? read(rest[1]) : undefined;

  if (sub === 'add' && arg) {
    let o;
    try { o = JSON.parse(arg === '--file' && rest[0] ? read(rest[0]) : arg); } catch (e) { throw usage(`not JSON: ${e.message}`); }
    // id, status, at and reason are the harness's own fields: a caller never sets them.
    const { pattern, id: _id, status: _s, at: _at, reason: _r, ...fields } = o ?? {};
    if (pattern !== undefined && !SAFE_ID.test(String(pattern))) throw usage(`invalid pattern: ${pattern}`);
    const n = list.filter((q) => q.id.startsWith(`${pattern}.`)).length + 1;
    const prop = { ...fields, id: pattern ? `${pattern}.${n}` : `p-${randomBytes(4).toString('hex')}`, status: 'pending', at };
    const errs = validate(schema('proposal.schema.json'), prop);
    if (errs.length) throw usage(`invalid proposal: ${errText(errs)}`);
    if (!SAFE_ID.test(prop.id)) throw usage(`invalid id: ${prop.id}`);
    if (list.some((q) => q.id === prop.id)) throw usage(`proposal exists: ${prop.id}`);
    writeJson(p.proposals, [...list, prop]);
    return prop;
  }

  if (sub === 'accept' && arg) {
    const x = find();
    let result;
    if (x.target === 'project') {
      if (!existsSync(p.constitution)) throw Object.assign(new Error(`no ${p.constitution}: run /harness:onboard first`), { exit: 1 });
      const c = readJson(p.constitution);
      applyChange(c, x.change);
      c.version += 1; // R93
      const errs = validate(schema('constitution.schema.json'), c);
      if (errs.length) throw usage(`change makes the constitution invalid: ${errText(errs)}`);
      writeJson(p.constitution, c);
      appendJsonl(p.lessons, { run: `proposal-${x.id}`, at, signals: [{ signal: `accepted-${x.id}`, value: x.evidence.length, threshold: 0, crossed: true, evidence: x.evidence }] });
      result = { constitution_version: c.version };
    } else {
      // R94: the dictation for /spec in the harness repo.
      const file = join(p.harness, 'retro', `${x.id}.dictation.json`);
      writeJson(file, { id: x.id, dictation: `${x.change} Expected effect: ${x.expected_effect}`, evidence: x.evidence });
      result = { dictation: `harness/retro/${x.id}.dictation.json` };
    }
    x.status = 'accepted';
    x.at = at;
    writeJson(p.proposals, list);
    return { id: x.id, status: x.status, ...result };
  }

  if (sub === 'reject' && arg) {
    if (!reason?.trim()) throw usage('reject needs --reason <text>');
    const x = find();
    Object.assign(x, { status: 'rejected', reason, at });
    writeJson(p.proposals, list);
    return { id: x.id, status: x.status, reason };
  }
  // R89: no-lesson verdict for gate correction n of a run; retro reads it back from lessons.jsonl (reason kept as evidence).
  if (sub === 'verdict' && arg) {
    const m = /^gate-([A-Za-z0-9_-]+)-(\d+)$/.exec(arg);
    if (!m || !reason?.trim()) throw usage('verdict needs gate-<run>-<n> and --reason <text>');
    const f = join(p.runs, m[1], 'corrections.json');
    const n = existsSync(f) ? readJson(f).length : 0;
    if (m[2] < 1 || m[2] > n) throw usage(`no gate correction: ${arg}`);
    // R89: a correction is closed by 1 proposal or 1 verdict, never both or twice.
    const lessons = existsSync(p.lessons) ? readFileSync(p.lessons, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    if (list.some((q) => q.id.startsWith(`${arg}.`)) || lessons.some((l) => l.run === `verdict-${arg}`)) throw Object.assign(new Error(`gate correction ${arg} is already closed`), { exit: 1 });
    appendJsonl(p.lessons, { run: `verdict-${arg}`, at, signals: [{ signal: `no-lesson-${arg}`, value: 1, threshold: 0, crossed: false, evidence: [reason] }] });
    return { id: arg, verdict: 'no-lesson', reason };
  }
  throw usage('bad arguments');
}
