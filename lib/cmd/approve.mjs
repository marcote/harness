// harness approve spec|plan <dir> --by <round id>[,<round id>...]
// R148: writes approved {at, sha256, by}. R106/R129/R130: gate 1 writes memory from the spec.
import { join, basename, resolve } from 'node:path';
import { readJson, writeJson, sha256Artifact } from '../io.mjs';
import { writeEntry, setStatus, setFiles, all } from '../memory.mjs';
import { fence } from './check.mjs';

const usage = () => Object.assign(new Error('usage: harness approve spec|plan <dir> --by <round id>'), { exit: 2 });

export function run(args, { root }) {
  const [kind, dir] = args;
  const at = args.indexOf('--by');
  const by = at > 1 ? (args[at + 1] ?? '').split(',').filter(Boolean) : [];
  if (!['spec', 'plan'].includes(kind) || !dir || !by.length) throw usage();

  const file = join(root, dir, `${kind}.json`);
  const art = readJson(file);
  const slug = basename(resolve(root, dir));
  const known = kind === 'spec' ? all(root) : [];
  const has = (kind, ref) => known.some((e) => e.kind === kind && e.spec?.id === slug && e.spec.ref === ref);
  const fresh = (art.decisions ?? []).filter((d) => kind === 'spec' && !has('decision', d.id));

  // R130: resolve every supersedes ref before any write; an unresolved or ambiguous ref refuses gate 1 (exit 1).
  // A ref to another decision of this spec supersedes that one. A ref <spec>:<Dn> (or a memory entry id) names an
  // earlier spec's decision. Lint refuses a decision that names itself.
  const plan = [], bad = [];
  for (const d of fresh) for (const s of d.supersedes ?? []) {
    if (s === d.id) { bad.push({ decision: d.id, supersedes: s, candidates: [] }); continue; }
    if (art.decisions.some((x) => x.id === s)) { plan.push({ d, local: s }); continue; }
    const olds = known.filter((e) => e.kind === 'decision' && e.status !== 'superseded' && e.spec?.id !== slug
      && (e.id === s || `${e.spec?.id}:${e.spec?.ref}` === s));
    if (olds.length === 1) plan.push({ d, old: olds[0].id });
    else bad.push({ decision: d.id, supersedes: s, candidates: olds.map((e) => e.id) });
  }
  if (bad.length) throw Object.assign(new Error('supersedes refs do not resolve to exactly 1 active decision'), { code: 'SUPERSEDES', data: bad, exit: 1 });

  // R23: validate every amendment against the constitution before any write.
  const cfile = join(root, 'harness', 'constitution.json');
  const amend = kind === 'spec' ? art.amendments ?? [] : [];
  const cons = amend.length ? readJson(cfile) : null;
  const unknown = amend.filter((a) => !cons.principles?.some((p) => p.id === a.principle));
  if (unknown.length) throw Object.assign(new Error('amendments name unknown principles'), { code: 'AMENDMENT', data: unknown.map((a) => ({ amendment: a.id, principle: a.principle })), exit: 1 });

  const sha256 = sha256Artifact(art);
  const approved = { at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sha256, by };
  // The artifact is written last: a failed constitution or memory write leaves it unapproved, and a rerun finishes
  // (the changelog and has() skip what was already written).
  const approve = () => writeJson(file, { ...art, approved });
  if (kind !== 'spec') {
    // J7: gate 2 gives this spec's decisions and later entries without files the plan fence, so memory match finds them.
    const files = [...fence(art.items ?? [])];
    const filed = files.length ? all(root).filter((e) => ['decision', 'later'].includes(e.kind) && e.spec?.id === slug && !e.files?.length).map((e) => setFiles(root, e.id, files).id) : [];
    approve();
    return { approved: sha256, ...(filed.length && { filed }) };
  }

  // Apply each amendment once: replace the principle rule, raise the version, log it. ponytail: version +1 per approve, not per amendment.
  const todo = amend.filter((a) => !(cons.changelog ?? []).some((c) => c.amendment === a.id && c.spec === slug));
  if (todo.length) {
    for (const a of todo) {
      const p = cons.principles.find((q) => q.id === a.principle), old = p.rule;
      p.rule = a.change;
      (cons.changelog ??= []).push({ amendment: a.id, spec: slug, at: approved.at, old });
    }
    cons.version = (cons.version ?? 0) + 1;
    writeJson(cfile, cons);
  }

  const origin = { by: by.join(','), spec: slug };
  const factFile = (id) => art.facts?.find((f) => f.id === id)?.file;
  const written = { later: [], decisions: [], superseded: [] };

  // R106: each later requirement gets a pointer, no text copy (R151).
  for (const r of art.requirements ?? []) {
    if (r.priority !== 'later' || has('later', r.id)) continue;
    written.later.push(writeEntry(root, { kind: 'later', spec: { id: slug, ref: r.id }, add_when: r.add_when, evidence: [], files: [], origin }));
  }
  const ids = {};
  for (const d of fresh) {
    // ponytail: decision files come only from its source fact (spec decisions carry no files field). Upgrade: a files field on decisions.
    const f = factFile(d.source?.fact);
    ids[d.id] = writeEntry(root, { kind: 'decision', status: 'active', spec: { id: slug, ref: d.id }, evidence: [], files: f ? [f] : [], origin });
    written.decisions.push(ids[d.id]);
  }
  for (const { old, local } of plan) {
    const id = old ?? ids[local] ?? known.find((e) => e.kind === 'decision' && e.spec?.id === slug && e.spec.ref === local)?.id;
    if (!id || written.superseded.includes(id)) continue;
    setStatus(root, id, 'superseded');
    written.superseded.push(id);
  }
  approve();
  return { approved: sha256, ...written };
}
