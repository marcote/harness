// Plan lint: runs each active scope=plan rule of baseline/lint-rules.json against <dir>/plan.json.
// <dir> holds plan.json and spec.json (a path to plan.json also works). Result: {ok, failures, warnings, ignored}.
import { existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readJson, git, blobOf } from './io.mjs';
import { validate } from './validate.mjs';
import { assertApproved } from './gate.mjs';
import { sentenceWarnings, split } from './ste.mjs';
import { applyIgnore } from './lint-spec.mjs';

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..');
const arr = (x) => x ?? [];

// Repo root resolves item paths and fact files. ponytail: git toplevel of the plan dir. Ceiling: a plan outside a git repo
// resolves against the plan dir itself. Upgrade: a root field in constitution.json.
function repoRoot(dir) {
  try { return git(['rev-parse', '--show-toplevel'], { cwd: dir }); } catch { return dir; }
}

const touched = (i) => [...arr(i.files?.create), ...arr(i.files?.modify)];

// R4: the 4 slice measures of an item. Sentences are cut with split of the L5 style warning.
export const measures = (i) => ({ covers: arr(i.covers).length, depends_on: arr(i.depends_on).length, files: touched(i).length, sentences: split(i.deliverable ?? '').length });
export const measureSum = (i) => Object.values(measures(i)).reduce((a, b) => a + b, 0);

// R9: plan.slice limits, the baseline merged per key with the project constitution.
export function sliceLimits(root) {
  const slice = (file) => (existsSync(file) ? readJson(file).plan?.slice : null) ?? {};
  return { ...slice(join(plugin, 'baseline', 'constitution.json')), ...slice(join(root, 'harness', 'constitution.json')) };
}

// Longest chain of depends_on per item. A cycle is cut at the back edge (P3 reports it).
function depth(plan) {
  const by = Object.fromEntries(arr(plan.items).map((i) => [i.id, i]));
  const memo = {}, busy = new Set();
  const d = (id) => {
    if (memo[id]) return memo[id];
    if (busy.has(id)) return { n: 0 };
    busy.add(id);
    const best = arr(by[id]?.depends_on).filter((x) => by[x]).reduce((m, x) => (d(x).n > m.n ? { n: d(x).n, prev: x } : m), { n: 0, prev: null });
    busy.delete(id);
    return (memo[id] = { n: best.n + 1, prev: best.prev });
  };
  arr(plan.items).forEach((i) => d(i.id));
  return memo;
}

// R51: wave k holds the items whose longest dependency chain has k items. criticalPath is that longest chain, as ids.
export function waves(plan) {
  const memo = depth(plan), items = arr(plan.items);
  const list = [];
  for (const i of items) (list[memo[i.id].n - 1] ??= []).push(i.id);
  let end = items.map((i) => i.id).reduce((a, b) => (memo[b].n > (memo[a]?.n ?? 0) ? b : a), null);
  const criticalPath = [];
  for (; end; end = memo[end].prev) criticalPath.unshift(end);
  const w = list.filter(Boolean);
  return { waves: w, criticalPath, maxWidth: Math.max(0, ...w.map((x) => x.length)) };
}

function reach(plan, from) {
  const by = Object.fromEntries(arr(plan.items).map((i) => [i.id, i]));
  const seen = new Set(), stack = [from];
  while (stack.length) for (const x of arr(by[stack.pop()]?.depends_on)) if (!seen.has(x)) { seen.add(x); stack.push(x); }
  return seen;
}

const laterIds = (spec) => new Set(arr(spec.requirements).filter((r) => r.priority === 'later').map((r) => r.id));

// A producer names a file by its path or basename inside a produces string, by a leading glob (schemas/*.schema.json, agents/<role>.md), or by a test entry of its own.
// ponytail: substring and glob matching on free text. Ceiling: a path that is a prefix of a longer named path passes. Upgrade: a path field in interfaces.
const names = (o, p) => arr(o.interfaces?.produces).some((s) => {
  if (s.includes(p) || s.includes(p.split('/').pop())) return true;
  const glob = s.split(/[:\s]/)[0].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*|<[^>]*>/g, '[^/]*');
  return new RegExp(`^${glob}$`).test(p);
}) || arr(o.tests).some((t) => t.path === p);
const CHECKS = {
  P1({ dir, spec, plan }) {
    try {
      const { current } = assertApproved(join(dir, 'spec.json'));
      return plan.spec?.sha256 === current ? [] : [{ pointer: '/spec/sha256', message: `plan spec hash ${plan.spec?.sha256} differs from spec ${current}` }];
    } catch (e) { return [{ pointer: '/spec/sha256', message: e.message }]; }
  },

  P2({ spec, plan }) {
    const f = [], later = laterIds(spec);
    const covered = new Set(arr(plan.items).flatMap((i) => arr(i.covers)));
    for (const r of arr(spec.requirements)) if (!later.has(r.id) && !covered.has(r.id)) f.push({ pointer: '/items', message: `requirement ${r.id} has no covering item` });
    const tested = new Set(arr(plan.items).flatMap((i) => arr(i.tests).map((t) => t.scenario)));
    for (const s of arr(spec.scenarios)) if (!tested.has(s.id)) f.push({ pointer: '/items', message: `scenario ${s.id} has no acceptance test` });
    arr(plan.items).forEach((i, k) => { if (!arr(i.covers).length) f.push({ pointer: `/items/${k}/covers`, message: `${i.id} covers no requirement` }); });
    return f;
  },

  P3({ plan }) {
    const f = [], items = arr(plan.items);
    items.forEach((i, k) => { if (reach(plan, i.id).has(i.id)) f.push({ pointer: `/items/${k}/depends_on`, message: `${i.id} depends on itself through a cycle` }); });
    items.forEach((a, x) => items.slice(x + 1).forEach((b, y) => {
      const shared = touched(a).filter((p) => touched(b).includes(p));
      if (shared.length && !reach(plan, a.id).has(b.id) && !reach(plan, b.id).has(a.id)) f.push({ pointer: `/items/${x + 1 + y}/depends_on`, message: `${a.id} and ${b.id} both touch ${shared[0]} with no dependency path` });
    }));
    return f;
  },

  P4({ root, plan }) {
    const f = [], made = new Set(arr(plan.items).flatMap((i) => arr(i.files?.create)));
    const there = (p) => made.has(p) || existsSync(resolve(root, p.replace(/^~(?=\/|$)/, homedir())));
    // The fence is an exact set of files: a directory or glob entry leaves the files inside it out. Brackets and braces stay legal.
    const wide = (p) => /\/$|[*?]/.test(p) || (existsSync(resolve(root, p)) && statSync(resolve(root, p)).isDirectory());
    arr(plan.items).forEach((i, k) => {
      for (const kind of ['create', 'modify']) arr(i.files?.[kind]).forEach((p, j) => wide(p) && f.push({ pointer: `/items/${k}/files/${kind}/${j}`, message: `${i.id} files.${kind} entry ${p} is a directory or a glob: list the files one by one` }));
      arr(i.files?.modify).forEach((p, j) => there(p) || f.push({ pointer: `/items/${k}/files/modify/${j}`, message: `modify path not found: ${p}` }));
      arr(i.context?.read).forEach((r, j) => there(r.path) || f.push({ pointer: `/items/${k}/context/read/${j}/path`, message: `read path not found: ${r.path}` }));
    });
    // A fact is referenced when an item lists it in context.facts or rung_facts. Fact file is repo-relative or ~/.
    const facts = Object.fromEntries(arr(plan.facts).map((x, n) => [x.id, [x, n]]));
    arr(plan.items).forEach((i, k) => {
      for (const [where, ids] of [['context/facts', arr(i.context?.facts)], ['rung_facts', arr(i.rung_facts)]]) ids.forEach((id, j) => {
        const p = `/items/${k}/${where}/${j}`;
        if (!facts[id]) return f.push({ pointer: p, message: `unknown fact ${id}` });
        const [x, n] = facts[id];
        if (!x.file || !x.blob) return;
        const file = x.file.replace(/^~(?=\/|$)/, homedir());
        if (!existsSync(resolve(root, file))) return f.push({ pointer: `/facts/${n}/file`, message: `fact ${id} file not found: ${x.file}` });
        if (blobOf(resolve(root, file), { cwd: root }) !== x.blob) f.push({ pointer: `/facts/${n}/blob`, message: `fact ${id} is stale: blob of ${x.file} changed` });
      });
    });
    return f;
  },

  P5({ spec, plan }) {
    const f = [], items = arr(plan.items);
    const surfaces = new Set(arr(spec.surfaces).map((s) => s.id));
    const sc = Object.fromEntries(arr(spec.scenarios).map((s) => [s.id, s]));
    const asserted = {};
    items.forEach((i, k) => arr(i.tests).forEach((t, j) => {
      if (!t.scenario) return;
      const p = `/items/${k}/tests/${j}`, s = sc[t.scenario];
      if (!s) return f.push({ pointer: `${p}/scenario`, message: `unknown scenario ${t.scenario}` });
      if (!surfaces.has(s.surface)) f.push({ pointer: `${p}/scenario`, message: `surface ${s.surface} of ${s.id} does not exist` });
      if (!arr(t.asserts).length) f.push({ pointer: `${p}/asserts`, message: `acceptance test lists no then items` });
      arr(t.asserts).forEach((n, m) => {
        if (!Number.isInteger(n) || n < 0 || n >= arr(s.then).length) f.push({ pointer: `${p}/asserts/${m}`, message: `${s.id} has no then item ${n}` });
        else (asserted[s.id] ??= new Set()).add(n);
      });
    }));
    for (const s of arr(spec.scenarios)) arr(s.then).forEach((_, n) => asserted[s.id]?.has(n) || f.push({ pointer: '/items', message: `${s.id} then ${n} has no test` }));
    // R154: each review_focus entry names an item that has a test.
    arr(plan.review_focus).forEach((r, k) => {
      const it = items.find((i) => i.id === r.test_in);
      if (!it) f.push({ pointer: `/review_focus/${k}/test_in`, message: `no item ${r.test_in}` });
      else if (!arr(it.tests).length) f.push({ pointer: `/review_focus/${k}/test_in`, message: `${it.id} has no test` });
    });
    return f;
  },

  P6({ plan }) {
    const f = [];
    arr(plan.items).forEach((i, k) => {
      if (!i.model) f.push({ pointer: `/items/${k}/model`, message: `${i.id} has no model` });
      if (!i.tier) f.push({ pointer: `/items/${k}/tier`, message: `${i.id} has no tier` });
      // ponytail: the schema's top model is "opus". Upgrade: read the name from constitution if models are renamed.
      if (i.model === 'opus' && i.tier !== 'design') f.push({ pointer: `/items/${k}/tier`, message: `${i.id} has model opus and needs tier design` });
    });
    return f;
  },

  P7({ plan }) {
    const failures = [], warnings = [];
    arr(plan.items).forEach((i, k) => {
      for (const m of sentenceWarnings(i.deliverable ?? '')) warnings.push({ pointer: `/items/${k}/deliverable`, message: m });
      if (arr(i.files?.modify).length > 5) warnings.push({ pointer: `/items/${k}/files/modify`, message: `${i.id} modifies ${i.files.modify.length} files, over 5` });
    });
    return { failures, warnings };
  },

  // R1-R3: limits come per key from the project constitution plan.slice, else from the baseline.
  P15({ root, plan }) {
    const lim = sliceLimits(root);
    const f = [];
    arr(plan.items).forEach((i, k) => {
      const m = measures(i);
      const over = Object.keys(m).filter((x) => m[x] > lim[x]).map((x) => `${x} ${m[x]} over ${lim[x]}`);
      if (over.length >= lim.breach) f.push({ pointer: `/items/${k}`, message: `${i.id} breaches ${over.length} plan.slice limits: ${over.join(', ')}` });
    });
    return f;
  },

  P9({ plan }) {
    const f = [];
    arr(plan.items).forEach((i, k) => arr(i.tests).forEach((t, j) => {
      if (!t.scenario && !t.reason) f.push({ pointer: `/items/${k}/tests/${j}`, message: 'test has no scenario and no reason non_trivial_logic or regression' });
    }));
    return f;
  },

  P10({ spec, plan }) {
    const f = [], later = laterIds(spec);
    arr(plan.items).forEach((i, k) => {
      arr(i.covers).forEach((r, j) => later.has(r) && f.push({ pointer: `/items/${k}/covers/${j}`, message: `${i.id} covers later requirement ${r}` }));
      if (!i.rung) f.push({ pointer: `/items/${k}/rung`, message: `${i.id} has no rung` });
      // ponytail: the schema has no package field, so the package name goes in rung_facts. Upgrade: a package field.
      else if (i.rung === 'installed' && !arr(i.rung_facts).length) f.push({ pointer: `/items/${k}/rung_facts`, message: `${i.id} rung installed names no package` });
    });
    return f;
  },

  // R158: a reader or modifier of a file another item creates needs the producer to name it in interfaces.produces.
  P12({ plan }) {
    const f = [], items = arr(plan.items);
    items.forEach((i, k) => {
      const reads = [...arr(i.files?.modify).map((p, j) => [p, `/items/${k}/files/modify/${j}`]), ...arr(i.context?.read).map((r, j) => [r.path, `/items/${k}/context/read/${j}/path`])];
      for (const [p, pointer] of reads) {
        const makers = items.filter((o) => o !== i && arr(o.files?.create).includes(p));
        if (makers.length && !makers.some((o) => names(o, p))) f.push({ pointer, message: `${i.id} uses ${p} created by ${makers[0].id}, and ${makers[0].id} interfaces.produces does not name it` });
      }
    });
    return f;
  },

  // R160: each plan-phase answer in intent.json is named by plan.approved.by (an entry is the id, or the id then a space and a note) or by an item amended_by.
  // ponytail: runs once the plan is approved, since by is written at approval. amended_by is not in plan.schema.json, so only a plan that carries it can use it.
  P13({ dir, plan }) {
    if (!plan.approved || !existsSync(join(dir, 'intent.json'))) return [];
    const named = [...[plan.approved.by].flat(), ...arr(plan.items).flatMap((i) => [i.amended_by].flat())].filter(Boolean);
    const f = [];
    readJson(join(dir, 'intent.json')).rounds.forEach((r, a) => r.questions.forEach((q, b) => {
      if (q.phase === 'plan' && !named.some((n) => n === q.id || String(n).startsWith(`${q.id} `))) f.push({ pointer: `/approved/by`, message: `plan-phase answer ${q.id} (rounds/${a}/questions/${b}) is named by neither plan.approved.by nor an item amended_by` });
    }));
    return f;
  },

  // Accepted proposal gate-csv-stats-202610111837-1.1: a cited requirement is one the item implements, or one the spec has.
  // ponytail: R<n> found by regex in free text. Ceiling: an id inside quoted text counts as a citation. Upgrade: a cites field.
  P14({ spec, plan }) {
    const known = new Set(arr(spec.requirements).map((r) => r.id)), f = [];
    const cited = (x) => [...new Set(JSON.stringify(x ?? '').match(/\bR\d+\b(?!\.Q)/g) ?? [])]; // R3.Q1 is an intent answer id
    arr(plan.items).forEach((i, k) => {
      const { covers, amended_by, ...rest } = i; // amended_by holds intent answer ids such as R3.Q1
      for (const id of cited(rest)) if (!arr(covers).includes(id)) f.push({ pointer: `/items/${k}`, message: `${i.id} cites ${id}, which is not in its covers` });
    });
    for (const key of ['review_focus', 'final']) for (const id of cited(plan[key])) if (!known.has(id)) f.push({ pointer: `/${key}`, message: `${key} cites ${id}, which the spec does not have` });
    arr(plan.flags).forEach((x, k) => { for (const id of cited(x)) if (!known.has(id)) f.push({ pointer: `/flags/${k}`, message: `flag cites ${id}, which the spec does not have` }); });
    return f;
  },

  P11({ plan }) {
    const f = [], ids = new Set(arr(plan.facts).map((x) => x.id));
    arr(plan.items).forEach((i, k) => {
      if (i.rung === 'new code' && !arr(i.rung_facts).length) f.push({ pointer: `/items/${k}/rung_facts`, message: `${i.id} is new code and lists no fact that rules out reuse` });
      if (arr(i.tests).some((t) => t.reason === 'regression') && !arr(i.context?.facts).some((x) => ids.has(x))) f.push({ pointer: `/items/${k}/context/facts`, message: `${i.id} is a regression item and lists no caller fact` });
    });
    return f;
  },
};

export function lintPlan(path) {
  const dir = existsSync(path) && statSync(path).isFile() ? dirname(path) : path;
  const plan = readJson(join(dir, 'plan.json'));
  const failures = validate(readJson(join(plugin, 'schemas', 'plan.schema.json')), plan).map((e) => ({ rule: 'L1', ...e }));
  const warnings = [];
  // A plan that fails its schema cannot be walked safely; the other rules wait for a valid shape.
  if (!failures.length) {
    const spec = readJson(join(dir, 'spec.json'));
    const c = { dir, root: repoRoot(dir), spec, plan };
    const rules = readJson(join(plugin, 'baseline', 'lint-rules.json')).filter((r) => r.scope === 'plan' && r.status === 'active');
    for (const { id } of rules) {
      // An active rule without a check would pass unseen: it is a failure of the rule table itself.
      if (!CHECKS[id]) { failures.push({ rule: id, pointer: '/', message: `active rule ${id} has no check in lib/lint-plan.mjs` }); continue; }
      const r = CHECKS[id](c);
      if (!r) continue;
      const fs = Array.isArray(r) ? r : r.failures;
      failures.push(...fs.map((x) => ({ rule: id, ...x })));
      if (!Array.isArray(r)) warnings.push(...r.warnings.map((x) => ({ rule: id, ...x })));
    }
  }
  return applyIgnore(dir, failures, warnings);
}
