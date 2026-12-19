// harness record <run> <item> --level <level> --status <status> [--impl a,b] [--explore f] [--round a,b]... [--rulings f] [--error <ref>] [--fixed <ids>] [--backlog <ids>] [--stop review] [--mode goal]
// Appends 1 record to .harness/runs/<run>/ledger.jsonl and writes memory entries from agent schema output.
// R105 minor, parked, skipped, observation. R108 outside-fence findings become observations. R127 refutations stay in the ledger.
// R131 deviations. R132 unresolved concerns. R128 facts with file, lines and blob.
// R5, R6, R8: with --status, fromFiles builds the outcome from the agent files the command names, the aggregation the workflow did.
//
// outcome: {level, status, commit?, stop?,
//   findings?: [ledger finding],            non-refuted Minor findings also become minor entries
//   concerns?: [string],                    implementer concerns review did not resolve
//   skipped?: [{what, add_when}],           implementer schema
//   outside_fence?: [{file, what}],         reviewer schema
//   deviations?: [{text, files, ref?}], facts?: [{text, file, lines?, blob?, rev?}],
//   rulings?: [adjudicator ruling]}         C6: the report and a resumed run read them from the ledger
// --fixed <memory ids>: those open minor, skipped and concern entries of this run become done.
// --backlog <memory ids> (final): the open minor entries the final reviewer kept; the record lists them in backlog (R7, R13).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJson, appendJsonl, blobOf, paths, git } from '../io.mjs';
import { validate } from '../validate.mjs';
import { writeEntry, all, setStatus, addEvidence } from '../memory.mjs';
import { NAME, ITEM_ID, loadState, itemBranch } from '../git-run.mjs';
import { fence } from './check.mjs';

const schema = (f) => readJson(new URL(`../../schemas/${f}`, import.meta.url));
const ledgerSchema = schema('ledger-record.schema.json');
const memorySchema = schema('memory-entry.schema.json');
const FLAGS = ['--level', '--status', '--impl', '--explore', '--rulings', '--error', '--fixed', '--backlog', '--stop', '--mode'];
// R1: file names the agent file at fault; the dispatcher prints it next to code and error_id.
const usage = (msg, file) => Object.assign(new Error(`${msg}; usage: harness record <run> <item> --level <level> --status <status> [--impl a,b] [--explore f] [--round a,b]... [--rulings f] [--error <ref>] [--fixed <memory ids>] [--backlog <memory ids>] [--stop review] [--mode goal]`), { exit: 2, ...(file && { file }) });
const errText = (errs) => errs.map((x) => `${x.pointer || '/'} ${x.message}`).join('; ');
const recordId = (runId, item) => `${runId}-${item}-${randomBytes(4).toString('hex')}`;
const isOpen = (f) => f.severity !== 'Minor' && !f.refuted && !f.ruling;

// R6: a name is a plain file name under .harness/runs/<run>/<item>/; its prefix gives the role and so the schema.
export const ROLE = /^(impl|explore|review|ponytail|refute|rulings|research|challenge)[\w.-]*\.json$|^(check|merge|finish)\.json$/;
export const SCHEMA = { impl: 'agents/implementer', explore: 'agents/explorer', review: 'agents/reviewer', ponytail: 'agents/reviewer', refute: 'agents/refuter', rulings: 'agents/adjudicator', research: 'agents/researcher', challenge: 'agents/challenger', check: 'findings-file', merge: 'findings-file', finish: 'findings-file' };
// A name repeated in 1 flag counts once, so a refute file never votes twice.
const list = (s) => (s ? [...new Set(s.split(','))] : []);

const toFindings = (r) => [
  ...r.issues.map((i) => ({ id: i.id, severity: i.severity, text: `${i.file}:${i.line} ${i.what}`, files: [i.file], ...(i.principle && { principle: i.principle }) })),
  ...['missing', 'extra', 'misunderstood'].flatMap((k) => r.spec[k].map((s) => ({ id: s.id, severity: 'Important', text: `${k}: ${s.what}` }))),
];
const fromConcerns = (r) => r.concern_verdicts.filter((v) => v.verdict === 'finding').map((v) => ({ id: v.id, severity: 'Important', text: `concern: ${v.concern}: ${v.why}` }));
// The findings a file adds to its round, as fresh objects: refutation and rulings are set on them.
const findingsOf = ({ role, data }) => (role === 'review' ? [...toFindings(data), ...fromConcerns(data)]
  : role === 'ponytail' ? toFindings(data) : ['check', 'merge', 'finish'].includes(role) ? data.findings.map((f) => ({ ...f })) : []);

function fromFiles(f, root, runId, item, state) {
  const dir = join(paths(root).runs, runId, item);
  const read = new Map();
  // Only the named files are read, each once, and each must match the schema of its role before anything is written.
  const load = (name, roles) => {
    const m = ROLE.exec(name);
    const role = m?.[1] ?? m?.[2];
    if (!roles.includes(role)) throw usage(`${name} is not a ${roles.join(', ')} file name`, name);
    if (!read.has(name)) {
      let data;
      try { data = readJson(join(dir, name)); } catch (e) { throw usage(`cannot read ${name}: ${e.message}`, name); }
      const errs = validate(schema(`${SCHEMA[role]}.schema.json`), data);
      if (errs.length) throw usage(`${name} is invalid: ${errText(errs)}`, name);
      read.set(name, { role, data });
    }
    return read.get(name);
  };
  const impls = list(f['--impl']).map((n) => load(n, ['impl']).data);
  const explore = f['--explore'] && load(f['--explore'], ['explore']).data;
  const rulings = f['--rulings'] && load(f['--rulings'], ['rulings']).data.rulings;
  const rounds = f.rounds.map((r) => list(r).map((n) => load(n, ['review', 'ponytail', 'refute', 'check', 'merge', 'finish'])));

  // Rules 1-3: the last round is current. An Important finding is refuted when more than half of its refuters refute it.
  const cur = rounds.at(-1) ?? [];
  const reviewers = (r) => r.filter((x) => ['review', 'ponytail'].includes(x.role));
  const current = cur.flatMap(findingsOf);
  const refuters = cur.filter((x) => x.role === 'refute');
  if (refuters.length) {
    const judged = new Set(reviewers(cur).flatMap(findingsOf).map((y) => y.id)); // F22: an id names 1 file
    for (const x of current.filter((y) => y.severity === 'Important' && judged.has(y.id))) {
      const vs = refuters.map((r) => r.data.verdicts.find((v) => v.id === x.id)).filter(Boolean); // a missing verdict is doubt, never a refutation
      x.refuted = vs.filter((v) => v.refuted).length * 2 > refuters.length;
      x.refutation = vs.map((v) => v.why).join(' | ') || 'no verdict';
    }
  }

  // Rule 4: Minor findings, notes and the latest concern verdicts of every round, not only the last.
  const minors = new Map(), observed = new Map(), cannot = new Set(), verdicts = new Map();
  for (const r of rounds) {
    for (const m of reviewers(r).flatMap((x) => toFindings(x.data)).filter((m) => m.severity === 'Minor')) minors.set(m.text, m);
    for (const o of reviewers(r).flatMap((x) => x.data.outside_fence)) observed.set(`${o.file} ${o.what}`, o);
    for (const t of reviewers(r).flatMap((x) => x.data.cannot_verify)) cannot.add(`cannot verify: ${t}`);
    for (const v of r.filter((x) => x.role === 'review').flatMap((x) => x.data.concern_verdicts)) verdicts.set(v.concern, v.verdict);
  }

  // Rule 5: an implementer that asked for context and was followed by another adds no concerns.
  const last = impls.at(-1);
  const raised = [...new Set(impls.filter((x, i) => x.status !== 'NEEDS_CONTEXT' || i === impls.length - 1).flatMap((x) => x.concerns))];
  // R3: memory gets only the last impl file's open concerns and the last round's cannot verify notes; the ledger keeps every round.
  const open = (c) => !['resolved', 'not_applicable'].includes(verdicts.get(c));
  const toMemory = [
    ...[...new Set(last?.concerns ?? [])].filter(open).map((text) => ({ text, by: 'implementer' })),
    ...reviewers(cur).flatMap((x) => x.data.cannot_verify).map((t) => ({ text: `cannot verify: ${t}`, by: 'reviewer' })),
    ...(explore?.missing ?? []).map((m) => ({ text: `explorer could not find: ${m}`, by: 'explorer' })),
  ];
  // Rule 8: a blocked worker the adjudicator ruled on. Rule 9: a run error, with its errors.jsonl line when there is one.
  const added = [];
  if (rulings && ['NEEDS_CONTEXT', 'BLOCKED'].includes(last?.status)) {
    added.push({ id: `${item}-blocked`, severity: 'Important', text: `${last.status}: ${raised.join('; ') || 'no reason given'}` });
  }
  const ref = f['--error'];
  if (ref !== undefined) {
    if (!/^[\w.:-]+$/.test(ref)) throw usage(`bad --error ref ${ref}`);
    let e;
    try { e = readFileSync(join(paths(root).runs, runId, 'errors.jsonl'), 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { /* ponytail: bad line skipped, its error is lost; upgrade: record the parse failure */ } }).find((x) => x?.id === ref); } catch { /* ponytail: no errors.jsonl, the run error text lacks its detail; upgrade: record the read failure */ }
    added.push({ id: ref, severity: 'Important', text: `run error: ${ref}${e ? `: ${e.command} ${e.code}: ${e.error}` : ''}` });
  }
  current.push(...added);

  // Rule 12: finding ids are unique across the named files; a file named in 2 rounds counts once.
  const seen = new Set();
  for (const [name, v] of read) {
    for (const x of findingsOf(v)) {
      if (seen.has(x.id)) throw usage(`finding id ${x.id} repeats in the named files`, name);
      seen.add(x.id);
    }
  }
  for (const x of added) {
    if (seen.has(x.id)) throw usage(`finding id ${x.id} repeats in the named files`);
    seen.add(x.id);
  }

  const findings = [...current, ...[...minors.values()].filter((m) => !current.some((x) => x.text === m.text))];
  // Rule 7: each ruling sets ruling on its finding; a stop ruling stops the run.
  for (const r of rulings ?? []) {
    const x = findings.find((y) => y.id === r.id);
    if (!x) throw usage(`ruling ${r.id} matches no finding id`, f['--rulings']);
    x.ruling = r.ruling;
  }
  const s = rulings?.find((r) => r.action === 'stop');
  const stop = s ? { class: s.class ?? 'broken_plan', why: `${s.id}: ${s.ruling}`, ...(s.files && { files: s.files }) } : last?.stop;

  // Rule 6: facts are read at the commit the item branched from.
  let rev;
  try { rev = git(['merge-base', state.spec, itemBranch(state.slug, item)], { cwd: root }); } catch { /* ponytail: no merge-base, facts lose rev and fall back to the root blob; upgrade: record the failure */ }
  return {
    o: {
      level: f['--level'], status: f['--status'], findings,
      concerns: [...raised.filter(open), ...cannot, ...(explore?.missing ?? []).map((m) => `explorer could not find: ${m}`)],
      notes: [...new Set(impls.flatMap((x) => x.notes ?? []))],
      skipped: [...new Map(impls.flatMap((x) => x.skipped).map((x) => [x.what, x])).values()],
      ...(observed.size && { outside_fence: [...observed.values()] }),
      facts: (explore?.facts ?? []).map((x) => ({ text: x.claim, file: x.file, lines: x.lines.split('-').map(Number), ...(rev && { rev }) })),
      rulings: rulings ?? [],
      deviations: (rulings ?? []).filter((r) => r.deviation).map((r) => ({ text: `${r.id}: ${r.ruling}. ${r.why}`, files: [], ...(r.ref && { ref: r.ref }) })),
      ...(stop && { stop }),
    },
    current, toMemory,
  };
}

// prepare validates the whole outcome and returns its writes, so merge refuses a bad outcome before it merges.
// write records the full outcome; round (files only) records a fix-loop round: status and non-Minor current findings, no memory.
export function prepare(args, { root }) {
  const [runId, item] = args;
  if (!NAME.test(runId ?? '') || !ITEM_ID.test(item ?? '')) throw usage('bad arguments');
  const f = { rounds: [] };
  for (let i = 2; i < args.length; i += 2) {
    const [k, v] = [args[i], args[i + 1]];
    if (v === undefined || (k !== '--round' && (!FLAGS.includes(k) || k in f))) throw usage(`bad flag ${k}`);
    if (k === '--round') f.rounds.push(v); else f[k] = v;
  }
  // A spec pointer only when git state names the spec (R151).
  let state = {};
  try { state = loadState(root, runId); } catch { /* ponytail: no git state, the record loses its spec pointer (R151); upgrade: record the load failure */ }
  const { slug } = state;

  // R10: --outcome is gone; it fails above as a bad flag.
  if (f['--status'] === undefined) throw usage('--status is required');
  if (f['--stop'] !== undefined && (f['--stop'] !== 'review' || item !== 'final')) throw usage('--stop takes review, for item final only');
  if (f['--mode'] !== undefined && f['--mode'] !== 'goal') throw usage('--mode takes goal');
  const { o, current, toMemory } = fromFiles(f, root, runId, item, state);
  // R7: the goal-mode final gate; the run skill asks approve or revert.
  if (f['--stop']) o.stop = { class: 'review', why: 'goal mode: the final gate approves or reverts the run before harness finish' };
  const ids = new Set(list(f['--fixed']));
  const backlog = list(f['--backlog']);
  if (backlog.length && item !== 'final') throw usage('--backlog is for item final only');
  if (backlog.length) {
    const open = new Set(all(root).filter((e) => ['minor', 'skipped'].includes(e.kind) && e.status === 'open' && e.origin?.run === runId).map((e) => e.id));
    const nope = backlog.filter((id) => !open.has(id));
    if (nope.length) throw usage(`--backlog ids are not open minor or skipped entries of ${runId}: ${nope.join(', ')}`);
  }
  const fixed = ids.size ? (e) => ids.has(e.id) : undefined; // Rule 10

  const origin = { by: `${item} review`, run: runId, item };
  const evidence = [`ledger ${runId}/${item}`];
  // D2: an entry without files gets the item's fence (every item's for final), so harness memory match finds it from the files a spec touches.
  let itemFiles = [];
  try {
    const items = readJson(join(paths(root).specs, slug, 'plan.json')).items;
    itemFiles = [...fence(item === 'final' ? items : items.filter((i) => i.id === item))];
  } catch { /* ponytail: no plan.json, entries without files lose the item fence; upgrade: record the read failure */ }

  const entries = [
    ...(o.findings ?? []).filter((f) => f.severity === 'Minor' && !f.refuted).map((f) => ({
      kind: 'minor', text: f.text, files: f.files ?? [], add_when: item === 'final' ? 'The final fix wave fixes it.' : 'The final review triages it: fix in the final wave or keep in backlog.',
    })),
    ...toMemory.map(({ text, by }) => ({ kind: 'concern', text, files: [], origin: { ...origin, by: `${item} ${by}` } })),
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
      // R12: a goal-mode deviation with a ref, still open after its 2 extra fix rounds, is an auto amendment for the final gate.
      ...(f['--mode'] === 'goal' && d.ref && { auto_amendment: true }),
    })),
    // D14: the blob is the file at rev, the commit the explorer read; without rev, at the root. A file absent there is skipped.
    ...(o.facts ?? []).flatMap((f) => {
      let blob = f.blob;
      try { blob ??= f.rev ? git(['rev-parse', `${f.rev}:${f.file}`], { cwd: root }) : existsSync(join(root, f.file)) ? blobOf(f.file, { cwd: root }) : undefined; } catch { /* ponytail: a file absent at rev loses its fact, skipped as D14 says; upgrade: record the failure */ }
      return blob ? [{ kind: 'fact', text: f.text, files: [f.file], ...(f.lines && { lines: f.lines }), blob }] : [];
    }),
  ].map((e) => ({ evidence, origin, status: 'open', ...e, files: e.files?.length ? e.files : itemFiles, id: `${e.kind}-${randomBytes(4).toString('hex')}` }));

  // later-db8d7be1: a fix round that changed no code files the same Minor again. A minor at the file:line of an open minor
  // of this item joins that minor's evidence instead of counting twice toward the backlog threshold. Another item's minor
  // stays apart: the final wave handles final minors and W-item minors differently.
  const at = (t) => /^\S+:\d+ /.exec(t)?.[0];
  const openMinors = all(root).filter((e) => e.kind === 'minor' && e.status === 'open' && e.origin?.run === runId && e.origin?.item === item && at(e.text));
  const joins = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const m = e.kind === 'minor' && at(e.text) && openMinors.find((x) => at(x.text) === at(e.text));
    if (m) { joins.push([m.id, `${evidence[0]}: ${e.text}`]); entries.splice(i, 1); }
  }

  const record = {
    id: recordId(runId, item), at: new Date().toISOString(), run: runId, item,
    level: o.level, status: o.status, ...(o.commit && { commit: o.commit }), ...(o.stop && { stop: o.stop }),
    findings: o.findings ?? [], concerns: o.concerns ?? [], ...(o.notes?.length && { notes: o.notes }), ...(o.skipped?.length && { skipped: o.skipped }), ...(o.rulings?.length && { rulings: o.rulings }),
    ...(backlog.length && { backlog }),
  };

  // Validate everything before the first write, so a bad outcome leaves no partial memory.
  const bad = [
    ...validate(ledgerSchema, record).map((x) => ({ ...x, pointer: `/ledger${x.pointer}` })),
    ...entries.flatMap((e, i) => validate(memorySchema, e).map((x) => ({ ...x, pointer: `/entries/${i}(${e.kind})${x.pointer}` }))),
  ];
  if (bad.length) throw usage(`invalid outcome: ${errText(bad)}`);

  const ledger = join(paths(root).runs, runId, 'ledger.jsonl');
  // A new merge finding replaces the one of a merge.json the round names: same id, same file.
  const plus = (fs, extra) => [...fs.filter((x) => !extra.some((e) => e.id === x.id)), ...extra];
  return {
    open: current?.filter(isOpen).map((x) => x.id),
    ruled: f['--rulings'] !== undefined,
    write: (patch = {}, extra = []) => {
      Object.assign(record, patch, { findings: plus(record.findings, extra) });
      for (const e of entries) writeEntry(root, e);
      for (const [id, ev] of joins) addEvidence(root, id, ev);
      appendJsonl(ledger, record);
      // Each entry links back through origin and evidence, so the ledger does not list the entry ids.
      const closed = !fixed ? [] : all(root).filter((e) => ['minor', 'skipped', 'concern'].includes(e.kind) && e.status === 'open' && e.origin?.run === runId && fixed(e)).map((e) => setStatus(root, e.id, 'done').id);
      return { ledger: record.id, memory: entries.map((e) => e.id), ...(current && { open: record.findings.filter(isOpen).map((x) => x.id) }), ...(closed.length && { closed }) };
    },
    round: (extra = []) => {
      const r = { id: recordId(runId, item), at: new Date().toISOString(), run: runId, item, level: o.level, status: o.status, findings: plus(current, extra).filter((x) => x.severity !== 'Minor'), concerns: [] };
      appendJsonl(ledger, r);
      return r.id;
    },
  };
}

export const run = (args, ctx) => prepare(args, ctx).write();
