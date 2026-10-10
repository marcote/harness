// harness approve spec|plan <dir> --by <round id>[,<round id>...]
// R148: writes approved {at, sha256, by}. R106/R129/R130: gate 1 writes memory from the spec.
import { join, basename, resolve } from 'node:path';
import { readJson, writeJson, sha256Artifact } from '../io.mjs';
import { writeEntry, setStatus, all } from '../memory.mjs';

const usage = () => Object.assign(new Error('usage: harness approve spec|plan <dir> --by <round id>'), { exit: 2 });

export function run(args, { root }) {
  const [kind, dir] = args;
  const at = args.indexOf('--by');
  const by = at > 1 ? (args[at + 1] ?? '').split(',').filter(Boolean) : [];
  if (!['spec', 'plan'].includes(kind) || !dir || !by.length) throw usage();

  const file = join(root, dir, `${kind}.json`);
  const art = readJson(file);
  const sha256 = sha256Artifact(art);
  const approved = { at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sha256, by };
  writeJson(file, { ...art, approved });
  if (kind !== 'spec') return { approved: sha256 };

  const slug = basename(resolve(root, dir));
  const known = all(root);
  const has = (kind, ref) => known.some((e) => e.kind === kind && e.spec?.id === slug && e.spec.ref === ref);
  const origin = { by: by.join(','), spec: slug };
  const factFile = (id) => art.facts?.find((f) => f.id === id)?.file;
  const written = { later: [], decisions: [], superseded: [], unresolved: [] };

  // R106: each later requirement gets a pointer, no text copy (R151).
  for (const r of art.requirements ?? []) {
    if (r.priority !== 'later' || has('later', r.id)) continue;
    written.later.push(writeEntry(root, { kind: 'later', spec: { id: slug, ref: r.id }, add_when: r.add_when, evidence: [], files: [], origin }));
  }
  for (const d of art.decisions ?? []) {
    if (has('decision', d.id)) continue;
    // ponytail: decision files come only from its source fact (spec decisions carry no files field). Upgrade: a files field on decisions.
    const f = factFile(d.source?.fact);
    const id = writeEntry(root, { kind: 'decision', status: 'active', spec: { id: slug, ref: d.id }, evidence: [], files: f ? [f] : [], origin });
    written.decisions.push(id);
    // R130: lint-spec accepts only same-spec ids, so a lint-valid "Dn" supersedes the decision with ref Dn in an earlier spec (a restated decision).
    // Also accepts a memory id or "<spec>:<Dn>". ponytail: restating the same Dn is the only lint-valid cross-spec link. Upgrade: lint accepts "<spec>:<Dn>".
    for (const s of d.supersedes ?? []) {
      const olds = known.filter((e) => e.id === s || (e.kind === 'decision' && (`${e.spec?.id}:${e.spec?.ref}` === s || (e.spec?.ref === s && e.spec.id !== slug))));
      if (!olds.length) written.unresolved.push(`${d.id}:${s}`);
      for (const old of olds) if (old.status !== 'superseded') { setStatus(root, old.id, 'superseded'); written.superseded.push(old.id); }
    }
  }
  return { approved: sha256, ...written };
}
