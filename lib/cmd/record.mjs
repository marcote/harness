// harness record <run> <item> --outcome <json>
// Appends 1 record to .harness/runs/<run>/ledger.jsonl and writes memory entries from agent schema output.
// R105 minor, parked, skipped, observation. R108 outside-fence findings become observations. R127 refutations stay in the ledger.
// R131 deviations. R132 unresolved concerns. R128 facts with file, lines and blob.
//
// outcome: {level, status, commit?, stop?,
//   findings?: [ledger finding],            non-refuted Minor findings also become minor entries
//   concerns?: [string],                    implementer concerns review did not resolve
//   skipped?: [{what, add_when}],           implementer schema
//   outside_fence?: [{file, what}],         reviewer schema
//   deviations?: [{text, files, ref?}], facts?: [{text, file, lines?, blob?, rev?}],
//   rulings?: [adjudicator ruling],         C6: the report and a resumed run read them from the ledger
//   fixed?: [string]}                       open minor entries of this run with these texts become done
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJson, appendJsonl, blobOf, paths, git } from '../io.mjs';
import { validate } from '../validate.mjs';
import { writeEntry, all, setStatus } from '../memory.mjs';
import { NAME, ITEM_ID, loadState } from '../git-run.mjs';
import { fence } from './check.mjs';

const schema = (f) => readJson(new URL(`../../schemas/${f}`, import.meta.url));
const ledgerSchema = schema('ledger-record.schema.json');
const memorySchema = schema('memory-entry.schema.json');
const KEYS = ['level', 'status', 'commit', 'stop', 'findings', 'concerns', 'skipped', 'outside_fence', 'deviations', 'facts', 'rulings', 'fixed'];
const usage = (msg) => Object.assign(new Error(`${msg}; usage: harness record <run> <item> --outcome <json>`), { exit: 2 });
const errText = (errs) => errs.map((x) => `${x.pointer || '/'} ${x.message}`).join('; ');

// prepare validates the whole outcome and returns the write, so merge --outcome refuses a bad outcome before it merges.
export function prepare(args, { root }) {
  const [runId, item] = args;
  const at = args.indexOf('--outcome');
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '') || at < 2 || args[at + 1] === undefined) throw usage('bad arguments');
  let o;
  try { o = JSON.parse(args[at + 1]); } catch (e) { throw usage(`--outcome is not JSON: ${e.message}`); }
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw usage('--outcome must be an object');
  const extra = Object.keys(o).filter((k) => !KEYS.includes(k));
  if (extra.length) throw usage(`unknown outcome keys: ${extra.join(', ')}`);

  const origin = { by: `${item} review`, run: runId, item };
  const evidence = [`ledger ${runId}/${item}`];
  // A spec pointer only when git state names the spec (R151).
  let slug;
  try { slug = loadState(root, runId).slug; } catch {}
  // D2: an entry without files gets the item's fence (every item's for final), so harness memory match finds it from the files a spec touches.
  let itemFiles = [];
  try {
    const items = readJson(join(paths(root).specs, slug, 'plan.json')).items;
    itemFiles = [...fence(item === 'final' ? items : items.filter((i) => i.id === item))];
  } catch {}

  const entries = [
    ...(o.findings ?? []).filter((f) => f.severity === 'Minor' && !f.refuted).map((f) => ({
      kind: 'minor', text: f.text, files: f.files ?? [], add_when: 'The final review triages it: fix in the final wave or keep in backlog.',
    })),
    ...(o.concerns ?? []).map((text) => ({ kind: 'concern', text, files: [], origin: { ...origin, by: `${item} implementer` } })),
    ...(o.skipped ?? []).map((s) => ({ kind: 'skipped', text: s.what, add_when: s.add_when, files: [], origin: { ...origin, by: `${item} implementer` } })),
    ...(o.outside_fence ?? []).map((f) => ({
      kind: 'observation', text: f.what, files: [f.file], add_when: `A spec or item changes ${f.file}.`,
    })),
    // R10: a defer ruling parks the finding with the same id. R11: no add_when means the default text.
    ...(o.rulings ?? []).filter((r) => r.action === 'defer').map((r) => {
      const f = (o.findings ?? []).find((y) => y.id === r.id);
      if (!f) throw usage(`defer ruling ${r.id} matches no finding id`);
      const files = f.files ?? [];
      return { kind: 'parked', text: `${f.text} (${r.ruling})`, files, add_when: r.add_when ?? `A spec changes ${files.join(', ') || `work item ${item}`}.` };
    }),
    ...(o.deviations ?? []).map((d) => ({
      kind: 'deviation', text: d.text, files: d.files ?? [], ...(d.ref && slug && { spec: { id: slug, ref: d.ref } }),
    })),
    // D14: the blob is the file at rev, the commit the explorer read; without rev, at the root. A file absent there is skipped.
    ...(o.facts ?? []).flatMap((f) => {
      let blob = f.blob;
      try { blob ??= f.rev ? git(['rev-parse', `${f.rev}:${f.file}`], { cwd: root }) : existsSync(join(root, f.file)) ? blobOf(f.file, { cwd: root }) : undefined; } catch {}
      return blob ? [{ kind: 'fact', text: f.text, files: [f.file], ...(f.lines && { lines: f.lines }), blob }] : [];
    }),
  ].map((e) => ({ evidence, origin, status: 'open', ...e, files: e.files?.length ? e.files : itemFiles, id: `${e.kind}-${randomBytes(4).toString('hex')}` }));

  const record = {
    id: `${runId}-${item}-${randomBytes(4).toString('hex')}`, at: new Date().toISOString(), run: runId, item,
    level: o.level, status: o.status, ...(o.commit && { commit: o.commit }), ...(o.stop && { stop: o.stop }),
    findings: o.findings ?? [], concerns: o.concerns ?? [], ...(o.rulings?.length && { rulings: o.rulings }),
  };

  // Validate everything before the first write, so a bad outcome leaves no partial memory.
  const bad = [
    ...validate(ledgerSchema, record).map((x) => ({ ...x, pointer: `/ledger${x.pointer}` })),
    ...entries.flatMap((e, i) => validate(memorySchema, e).map((x) => ({ ...x, pointer: `/entries/${i}(${e.kind})${x.pointer}` }))),
  ];
  if (bad.length) throw usage(`invalid outcome: ${errText(bad)}`);

  return (patch = {}) => write(root, runId, Object.assign(record, patch), entries, o.fixed);
}

export const run = (args, ctx) => prepare(args, ctx)();

function write(root, runId, record, entries, fixedTexts) {
  for (const e of entries) writeEntry(root, e);
  appendJsonl(join(paths(root).runs, runId, 'ledger.jsonl'), record);
  // Each entry links back through origin and evidence, so the ledger does not list the entry ids.
  const fixed = new Set(fixedTexts ?? []);
  const closed = fixed.size ? all(root).filter((e) => e.kind === 'minor' && e.status === 'open' && e.origin?.run === runId && fixed.has(e.text)).map((e) => setStatus(root, e.id, 'done').id) : [];
  return { ledger: record.id, memory: entries.map((e) => e.id), ...(closed.length && { closed }) };
}
