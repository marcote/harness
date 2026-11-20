// Spec lint: runs each active scope=spec rule of baseline/lint-rules.json against <dir>/spec.json.
// Optional siblings: intent.json, lint-ignore.json, ../../glossary.json.
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readJson, blobOf, git } from './io.mjs';
import { validate } from './validate.mjs';
import { vague, weakModal, sentenceWarnings, find, unquote } from './ste.mjs';
import { specUncited, norm } from './coverage.mjs';

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..');
const esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');
const SRC = ['quote', 'answer', 'decision', 'assumption', 'fact'];

// Every spec text with its pointer and kind: req (requirement text), then (scenario then item), text (other).
function texts(spec) {
  const o = [['/goal/text', spec.goal?.text, 'text']];
  const add = (k, kind = 'text') => (spec[k] ?? []).forEach((x, i) => o.push([`/${k}/${i}/text`, x.text, kind]));
  add('outcomes'); add('decisions'); add('requirements', 'req'); add('out_of_scope');
  (spec.scenarios ?? []).forEach((s, i) => {
    (s.given ?? []).forEach((t, j) => o.push([`/scenarios/${i}/given/${j}`, t, 'text']));
    o.push([`/scenarios/${i}/when`, s.when, 'text']);
    (s.then ?? []).forEach((t, j) => o.push([`/scenarios/${i}/then/${j}`, t, 'then']));
  });
  return o.filter(([, t]) => typeof t === 'string');
}

function glossaryTerms(dir) {
  const f = join(dir, '..', '..', 'glossary.json');
  if (!existsSync(f)) return null;
  const g = readJson(f);
  // ponytail: accepts [{term, avoid[]}] or {terms: [...]}; W-later glossary writer may pin one shape.
  return Array.isArray(g) ? g : g.terms ?? [];
}

const ctx = (dir) => {
  const spec = readJson(join(dir, 'spec.json'));
  const ip = join(dir, 'intent.json');
  const intent = existsSync(ip) ? readJson(ip) : null;
  const answers = new Set((intent?.rounds ?? []).flatMap((r) => r.questions.map((q) => q.id)));
  return { dir, spec, intent, answers, glossary: glossaryTerms(dir) };
};

// Each rule returns [{pointer, message}] (failures) or {failures, warnings}.
const CHECKS = {
  L1({ spec, intent, answers }) {
    const f = [];
    const schema = readJson(join(plugin, 'schemas', 'spec.schema.json'));
    f.push(...validate(schema, spec));
    if (intent) f.push(...validate(readJson(join(plugin, 'schemas', 'intent.schema.json')), intent).map((e) => ({ ...e, pointer: `/intent${e.pointer}` })));
    const ids = {};
    for (const k of ['outcomes', 'decisions', 'assumptions', 'facts', 'surfaces', 'requirements', 'scenarios']) {
      const seen = new Set();
      ids[k] = seen;
      (spec[k] ?? []).forEach((x, i) => {
        if (seen.has(x.id)) f.push({ pointer: `/${k}/${i}/id`, message: `duplicate id ${x.id}` });
        seen.add(x.id);
      });
    }
    const qseen = new Set();
    for (const [id] of (intent?.rounds ?? []).flatMap((r) => r.questions.map((q) => [q.id]))) {
      if (qseen.has(id)) f.push({ pointer: '/intent', message: `duplicate answer id ${id}` });
      qseen.add(id);
    }
    const need = (set, id, pointer, what) => { if (!set.has(id)) f.push({ pointer, message: `${what} ${id} does not exist` }); };
    const src = (p, s) => {
      if (!s) return;
      if (s.decision) need(ids.decisions, s.decision, `${p}/source/decision`, 'decision');
      if (s.assumption) need(ids.assumptions, s.assumption, `${p}/source/assumption`, 'assumption');
      if (s.fact) need(ids.facts, s.fact, `${p}/source/fact`, 'fact');
      if (s.answer && intent) need(answers, s.answer, `${p}/source/answer`, 'answer');
    };
    src('/goal', spec.goal?.source);
    for (const k of ['outcomes', 'decisions', 'assumptions', 'requirements', 'out_of_scope', 'amendments']) (spec[k] ?? []).forEach((x, i) => src(`/${k}/${i}`, x?.source));
    // R130: supersedes names a same-spec Dn or <spec>:<Dn>; approve resolves the cross-spec form against memory at gate 1.
    (spec.decisions ?? []).forEach((d, i) => (d.supersedes ?? []).forEach((s, j) => {
      const p = `/decisions/${i}/supersedes/${j}`;
      if (s === d.id) return f.push({ pointer: p, message: `${d.id} supersedes itself; an earlier spec's decision is <spec>:<Dn>` });
      if (!s.includes(':')) return need(ids.decisions, s, p, 'decision');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*:D[0-9]+$/.test(s)) f.push({ pointer: p, message: `supersedes ${s} is not <spec>:<Dn>` });
    }));
    (spec.requirements ?? []).forEach((r, i) => {
      (r.serves ?? []).forEach((o, j) => need(ids.outcomes, o, `/requirements/${i}/serves/${j}`, 'outcome'));
      (r.scenarios ?? []).forEach((s, j) => need(ids.scenarios, s, `/requirements/${i}/scenarios/${j}`, 'scenario'));
      for (const k of ['cut_by', 'amended_by']) if (r[k] && intent) need(answers, r[k], `/requirements/${i}/${k}`, 'answer');
    });
    const surf = new Set((spec.surfaces ?? []).map((s) => s.id));
    (spec.scenarios ?? []).forEach((s, i) => { if (s.surface) need(surf, s.surface, `/scenarios/${i}/surface`, 'surface'); });
    return f;
  },

  // R20: exactly one source per item. L2: quotes appear in dictation or an answer.
  L2({ spec, intent, answers }) {
    const f = [];
    const hay = intent ? [intent.dictation, ...intent.rounds.flatMap((r) => r.questions.map((q) => q.answer)).filter((a) => a !== undefined)].map(norm) : [];
    const items = [['/goal', spec.goal], ...['outcomes', 'decisions', 'requirements', 'out_of_scope', 'amendments'].flatMap((k) => (spec[k] ?? []).map((x, i) => [`/${k}/${i}`, x]))];
    for (const [p, x] of items) {
      const keys = SRC.filter((k) => x?.source && k in x.source);
      if (keys.length !== 1) f.push({ pointer: `${p}/source`, message: `needs exactly 1 source, has ${keys.length}` });
      if (x?.source?.quote !== undefined && intent && !hay.some((h) => h.includes(norm(x.source.quote)))) f.push({ pointer: `${p}/source/quote`, message: `quote not found in dictation or answers: ${x.source.quote}` });
    }
    return f;
  },

  L3({ spec }) {
    const f = [];
    const used = new Set();
    (spec.requirements ?? []).forEach((r, i) => {
      if (!r.scenarios?.length && !r.no_scenario && r.priority !== 'later') f.push({ pointer: `/requirements/${i}/scenarios`, message: 'requirement has no scenario' });
      (r.scenarios ?? []).forEach((s) => used.add(s));
    });
    (spec.scenarios ?? []).forEach((s, i) => {
      if (!used.has(s.id)) f.push({ pointer: `/scenarios/${i}`, message: `scenario ${s.id} has no requirement` });
    });
    return f;
  },

  // Fact file is relative to the git repo holding the spec, or ~/ for the home directory.
  L4({ dir, spec }) {
    const f = [];
    let root;
    (spec.facts ?? []).forEach((x, i) => {
      if (!x.file || !x.blob) return;
      root ??= git(['rev-parse', '--show-toplevel'], { cwd: dir });
      const p = x.file.startsWith('~/') ? join(homedir(), x.file.slice(2)) : join(root, x.file);
      if (!existsSync(p)) return f.push({ pointer: `/facts/${i}/file`, message: `file not found: ${x.file}` });
      if (blobOf(p, { cwd: root }) !== x.blob) f.push({ pointer: `/facts/${i}/blob`, message: `blob changed, fact ${x.id} is stale` });
    });
    return f;
  },

  L5({ spec }) {
    const warnings = [];
    for (const [pointer, t] of texts(spec)) for (const message of sentenceWarnings(t)) warnings.push({ pointer, message });
    return { failures: [], warnings };
  },

  L6({ spec }) {
    const f = [];
    for (const [pointer, t, kind] of texts(spec)) {
      for (const w of vague(t)) f.push({ pointer, message: `vague word without a number: ${w}` });
      if (kind !== 'text') for (const w of weakModal(t)) f.push({ pointer, message: `weak modal: ${w}` });
    }
    return f;
  },

  L7({ spec, glossary }) {
    if (!glossary) return [];
    const failures = [], warnings = [];
    const avoid = glossary.flatMap((g) => g.avoid ?? []);
    const known = new Set(glossary.map((g) => String(g.term).toLowerCase()));
    for (const [pointer, t, kind] of texts(spec)) {
      if (kind === 'req') for (const w of avoid.length ? find(t, avoid.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) : []) failures.push({ pointer, message: `glossary avoid term: ${w}` });
      // Warning: capitalized word inside a sentence that the glossary does not list.
      const seen = new Set();
      for (const m of unquote(t).matchAll(/(?<=[a-z,;:] )[A-Z][a-z]{3,}\b/g)) {
        const w = m[0].toLowerCase();
        if (!known.has(w) && !seen.has(w)) { seen.add(w); warnings.push({ pointer, message: `capitalized term missing from glossary: ${m[0]}` }); }
      }
    }
    return { failures, warnings };
  },

  // R23: an amendment names a principle of the project constitution; a requirement cites an amendment by id.
  L9({ dir, spec }) {
    const f = [], warnings = [];
    const cp = join(dir, '..', '..', 'constitution.json');
    // ponytail: spec dir is <root>/harness/specs/<id>, as in render. A missing constitution makes every principle unknown.
    const ids = new Set((existsSync(cp) ? readJson(cp).principles ?? [] : []).map((p) => p.id));
    const am = new Set((spec.amendments ?? []).map((a) => a.id));
    (spec.amendments ?? []).forEach((a, i) => { if (!ids.has(a.principle)) f.push({ pointer: `/amendments/${i}/principle`, message: `principle ${a.principle} does not exist in harness/constitution.json` }); });
    (spec.requirements ?? []).forEach((r, i) => { if (r.amendment && !am.has(r.amendment)) f.push({ pointer: `/requirements/${i}/amendment`, message: `amendment ${r.amendment} does not exist` }); });
    (spec.amendments ?? []).forEach((a, i) => { if (/\b(as written|holds|unchanged)\b/i.test(a.change ?? '')) warnings.push({ pointer: `/amendments/${i}/change`, message: 'change reads as a delta of the rule it replaces; write the full rule' }); });
    return { failures: f, warnings };
  },

  L10({ spec }) {
    const f = [];
    (spec.requirements ?? []).forEach((r, i) => {
      const p = `/requirements/${i}`;
      if (!r.serves?.length) f.push({ pointer: `${p}/serves`, message: 'requirement serves no outcome' });
      if (r.priority === 'later' && !r.add_when) f.push({ pointer: `${p}/add_when`, message: 'later requirement has no add_when' });
      // ponytail: "unless the user promotes them" is not stored in the schema; an ignore entry records the promotion.
      if (r.source?.assumption && r.priority === 'must') f.push({ pointer: `${p}/priority`, message: 'assumption-sourced requirement must start as later' });
    });
    return f;
  },

  L11({ spec }) {
    const f = [];
    (spec.requirements ?? []).forEach((r, i) => {
      // ponytail: "unless the user set later" is not stored; an ignore entry records that choice, as in L10.
      if ((r.source?.quote || r.source?.answer) && r.priority === 'later' && !r.cut_by) f.push({ pointer: `/requirements/${i}/priority`, message: 'quote- or answer-sourced requirement must be must unless the user set later' });
      if (r.cut_by && r.priority !== 'later') f.push({ pointer: `/requirements/${i}/cut_by`, message: 'cut_by on a requirement that is not later' });
    });
    return f;
  },

  L12({ spec, intent }) {
    if (!intent) return [];
    return specUncited(intent, spec).map((u) => ({ pointer: '/coverage', message: `uncited sentence in ${u.from}: ${u.sentence}` }));
  },

  // R72: guards (input validation, data-loss errors, security, accessibility) are never later.
  L14({ spec }) {
    return (spec.requirements ?? []).flatMap((r, i) => (r.guard && r.priority === 'later' ? [{ pointer: `/requirements/${i}/priority`, message: 'guard requirement cannot be later' }] : []));
  },

  // R3: the drafter never excludes a point alone. A missing decision id is L1's.
  L15({ spec }) {
    const own = (id) => (spec.decisions ?? []).find((d) => d.id === id)?.source;
    const note = 'the drafter excluded a point on its own; ask the user as a grilling question and cite the answer';
    return (spec.out_of_scope ?? []).flatMap((x, i) => {
      const s = x.source ?? {};
      const p = `/out_of_scope/${i}/source`;
      if (s.assumption) return [{ pointer: `${p}/assumption`, message: `out-of-scope item sourced by an assumption: ${note}` }];
      const d = s.decision && own(s.decision);
      if (d && !d.quote && !d.answer) return [{ pointer: `${p}/decision`, message: `out-of-scope item sourced by decision ${s.decision} whose source is not a quote or an answer: ${note}` }];
      return [];
    });
  },

  L13({ spec }) {
    return (spec.assumptions ?? []).flatMap((a, i) => (a.signal ? [] : [{ pointer: `/assumptions/${i}/signal`, message: 'assumption names no retro signal' }]));
  },
};

export function lintSpec(dir, { table = readJson(join(plugin, 'baseline', 'lint-rules.json')) } = {}) {
  const rules = table.filter((r) => r.scope === 'spec' && r.status === 'active');
  const c = ctx(dir);
  let failures = [], warnings = [];
  for (const { id } of rules) {
    const run = CHECKS[id];
    // An active rule without a check would pass unseen: it is a failure of the rule table itself.
    if (!run) { failures.push({ rule: id, pointer: '/', message: `active rule ${id} has no check in lib/lint-spec.mjs` }); continue; }
    const r = run(c);
    const fs = Array.isArray(r) ? r : r.failures;
    failures.push(...fs.map((x) => ({ rule: id, ...x })));
    if (!Array.isArray(r)) warnings.push(...r.warnings.map((x) => ({ rule: id, ...x })));
  }
  return applyIgnore(dir, failures, warnings);
}

// R96: ignore entries {rule, pointer, reason}; an entry missing any of the 3 is itself a failure. Ignores apply to warnings too.
export function applyIgnore(dir, failures, warnings) {
  const ip = join(dir, 'lint-ignore.json');
  const ignore = existsSync(ip) ? readJson(ip) : [];
  const whole = (e) => e?.rule && e.pointer && e.reason;
  ignore.forEach((e, i) => {
    if (!whole(e)) failures.push({ rule: 'L1', pointer: `/ignore/${i}`, message: 'ignore entry needs rule, pointer and reason' });
  });
  const live = ignore.filter(whole);
  const hit = (x) => live.some((e) => e.rule === x.rule && e.pointer === x.pointer);
  const ignored = [...failures, ...warnings].filter(hit);
  failures = failures.filter((x) => !hit(x));
  warnings = warnings.filter((x) => !hit(x));
  return { ok: failures.length === 0, failures, warnings, ignored };
}
