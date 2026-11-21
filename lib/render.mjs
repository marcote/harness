// R4: one self-contained HTML file per spec, plan, report and constitution. Stdlib only.
import { existsSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { readJson, readJsonl, paths } from './io.mjs';
import { all, counts } from './memory.mjs';
import { waves as planWaves } from './lint-plan.mjs';
import { autoAnswers } from './cmd/intent.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const table = (rows, cols) => rows.length
  ? `<div class="tw"><table><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td>${r[c] ?? ''}</td>`).join('')}</tr>`).join('')}</table></div>`
  : '<p class="meta">none</p>';
const json = (f, d) => (existsSync(f) ? readJson(f) : d);

const CSS = `:root{--bg:#fbfbfa;--fg:#1d1d1f;--muted:#6b6b70;--line:#e3e3e0;--card:#fff;--hl:#b35900;--hlbg:#fff4e6}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--hl:#f0a050;--hlbg:#2b2013}}
:root[data-theme=dark]{--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--hl:#f0a050;--hlbg:#2b2013}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,sans-serif}
main{max-width:1100px;margin:0 auto;padding:32px 16px 80px}h1{font-size:28px;margin:0 0 4px}h2{font-size:18px;margin:36px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.meta{color:var(--muted);font-size:13px}code,.mono{font:13px ui-monospace,Menlo,monospace}.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}
th{text-align:left;color:var(--muted);font-weight:500;font-size:12px;text-transform:uppercase}th,td{padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}
.hl{background:var(--hlbg);border:1px solid var(--hl);border-radius:10px;padding:4px 14px}.fig{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;overflow-x:auto;margin:8px 0}
.fig svg{display:block}.fig text{fill:var(--fg);font-size:12px}.fig .h{fill:var(--muted)}
.fig rect{fill:var(--card);stroke:var(--line)}.fig .on rect{fill:var(--hlbg);stroke:var(--hl)}.fig path{fill:none;stroke:var(--muted);stroke-opacity:.35}.fig path.on{stroke:var(--hl);stroke-opacity:.9;stroke-width:2}.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:12px;color:var(--muted);margin-right:4px}`;

const page = (title, meta, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>
<p class="meta">${meta}</p><h1>${esc(title)}</h1>${body}</main></body></html>`;

// R92, R111: every gate page shows pending proposals and open memory counts by kind.
function gate(root) {
  const pending = json(paths(root).proposals, []).filter((p) => p.status === 'pending');
  const c = counts(root);
  return `<h2>Pending proposals</h2><div class="hl">${table(pending.map((p) => ({ id: esc(p.id), target: esc(p.target), change: esc(p.change), 'expected effect': esc(p.expected_effect) })), ['id', 'target', 'change', 'expected effect'])}</div>
<h2>Open backlog</h2>${Object.keys(c).length ? Object.entries(c).map(([k, n]) => `<span class="pill">${n} ${esc(k)}</span>`).join('') : '<p class="meta">none</p>'}`;
}

// R5: figures are drawn from the spec and plan data, so they always render and cost no tokens (R86.Q1).
// Columns left to right, 1 box per node, 1 curve per edge; hot boxes and edges are highlighted.
const BOX = 230, ROW = 44, COL = 310, TOP = 30;
function figure(cols, edges, hot) {
  const at = {};
  cols.forEach((c, k) => c.nodes.forEach((n, i) => (at[n.id] = [k * COL, TOP + i * ROW])));
  const w = (cols.length - 1) * COL + BOX, h = TOP + Math.max(1, ...cols.map((c) => c.nodes.length)) * ROW;
  const curve = ([a, b, on]) => {
    if (!at[a] || !at[b]) return '';
    const [x1, y1, x2, y2] = [at[a][0] + BOX, at[a][1] + 17, at[b][0], at[b][1] + 17], m = (x1 + x2) / 2;
    return `<path${on ? ' class="on"' : ''} data-e="${esc(`${a}>${b}`)}" d="M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}"/>`;
  };
  const clip = (t) => (t.length > 34 ? `${t.slice(0, 33)}…` : t);
  const box = (n) => { const [x, y] = at[n.id]; return `<g class="n${hot.has(n.id) ? ' on' : ''}" data-id="${esc(n.id)}"><title>${esc(n.tip)}</title><rect x="${x}" y="${y}" width="${BOX}" height="34" rx="8"/><text x="${x + 10}" y="${y + 21}">${esc(clip(n.label))}</text></g>`; };
  return `<div class="fig"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + cols.map((c, k) => `<text class="h" x="${k * COL}" y="16">${esc(c.title)}</text>`).join('')
    + edges.map(curve).join('') + cols.flatMap((c) => c.nodes.map(box)).join('') + '</svg></div>';
}

// R87.Q1: outcomes > scenarios > requirement areas. An outcome no scenario reaches and a scenario without a requirement are hot.
function traceFigure(spec) {
  const reqs = spec.requirements ?? [], edges = new Map(), reached = new Set(), area = {};
  for (const r of reqs) {
    const a = `area:${r.area ?? 'none'}`;
    area[a] = (area[a] ?? 0) + 1;
    for (const s of r.scenarios ?? []) {
      edges.set(`${s}>${a}`, [s, a]); reached.add(s);
      for (const o of r.serves ?? []) { edges.set(`${o}>${s}`, [o, s]); reached.add(o); }
    }
  }
  const nodes = (xs) => xs.map((x) => ({ id: x.id, label: `${x.id} ${x.title ?? x.text ?? ''}`, tip: x.title ?? x.text ?? '' }));
  const os = spec.outcomes ?? [], ss = spec.scenarios ?? [];
  if (!ss.length) return '';
  const hot = new Set([...os, ...ss].map((x) => x.id).filter((id) => !reached.has(id)));
  return figure([{ title: 'Outcomes', nodes: nodes(os) }, { title: 'Scenarios', nodes: nodes(ss) },
    { title: 'Requirement areas', nodes: Object.entries(area).map(([id, n]) => ({ id, label: `${id.slice(5)} (${n})`, tip: `${n} requirements` })) }], [...edges.values()], hot);
}

// R87.Q1: 1 column per wave, an arrow per depends_on, the critical path hot.
function wavesFigure(items, waves, critical) {
  const by = Object.fromEntries(items.map((i) => [i.id, i])), cp = new Set(critical.slice(1).map((b, k) => `${critical[k]}>${b}`));
  return figure(waves.map((w, k) => ({ title: `Wave ${k + 1}`, nodes: w.filter((id) => by[id]).map((id) => ({ id, label: `${id} ${by[id].deliverable ?? ''}`, tip: by[id].deliverable ?? '' })) })),
    items.flatMap((i) => (i.depends_on ?? []).map((d) => [d, i.id, cp.has(`${d}>${i.id}`)])), new Set(critical));
}

const rootOfSpec = (dir) => dirname(dirname(dirname(dir))); // <root>/harness/specs/<id>
const out = (f, html) => (writeFileSync(f, html), f);
// R2: an answer source whose id is in `auto` (ids of goal-mode answers) gets the pill 'auto'.
const AUTO = ' <span class="pill">auto</span>';
const src = (s, auto) => { const [k, v] = Object.entries(s ?? {})[0] ?? []; return k ? `<span class="meta">${esc(k)} ${esc(typeof v === 'string' ? v.slice(0, 80) : '')}</span>${k === 'answer' && auto.has(v) ? AUTO : ''}` : ''; };
const approvedBy = (a, auto) => (a ? `approved by ${a.by.map((id) => esc(id) + (auto.has(id) ? AUTO : '')).join(', ')}` : 'not approved');

export function renderSpec(dir, root = rootOfSpec(dir)) {
  const spec = readJson(join(dir, 'spec.json'));
  const reqs = spec.requirements ?? [], auto = new Set(autoAnswers(dir).map((q) => q.id));
  const must = reqs.filter((r) => r.priority !== 'later'), later = reqs.filter((r) => r.priority === 'later');
  // R124: lint ignores in a highlighted block.
  const ignores = json(join(dir, 'lint-ignore.json'), []);
  const body = `<p class="goal">${esc(spec.goal?.text)}</p>${traceFigure(spec)}
<h2>Lint ignores</h2><div class="hl">${table(ignores.map((i) => ({ rule: esc(i.rule), pointer: esc(i.pointer), reason: esc(i.reason) })), ['rule', 'pointer', 'reason'])}</div>
${(spec.amendments ?? []).map((a) => {
    const cons = json(paths(root).constitution, {});
    const applied = (cons.changelog ?? []).find((c) => c.amendment === a.id && c.spec === basename(dir));
    const cur = (cons.principles ?? []).find((p) => p.id === a.principle)?.rule;
    const old = applied ? applied.old : cur;
    return `<div class="hl"><b>This spec breaks ${esc(a.principle)}</b>${table([{ principle: esc(a.principle), 'old rule': esc(old ?? 'not recorded'), 'new rule': esc(a.change), source: src(a.source, auto) }], ['principle', 'old rule', 'new rule', 'source'])}</div>`;
  }).join('')}
<h2>Assumptions</h2>${table((spec.assumptions ?? []).map((a) => ({ id: esc(a.id), assumption: esc(a.text), 'if wrong': esc(a.risk), signal: esc(a.signal) })), ['id', 'assumption', 'if wrong', 'signal'])}
<h2>Decisions</h2>${table((spec.decisions ?? []).map((d) => ({ id: esc(d.id), decision: esc(d.text), source: src(d.source, auto) })), ['id', 'decision', 'source'])}
<h2>Requirements</h2>${table(must.map((r) => ({ id: esc(r.id), area: esc(r.area), requirement: esc(r.text), source: src(r.source, auto), scenarios: esc((r.scenarios ?? []).join(' ')) })), ['id', 'area', 'requirement', 'source', 'scenarios'])}
<h2>Later (R56)</h2><div class="hl">${table(later.map((r) => ({ id: esc(r.id), requirement: esc(r.text), source: src(r.source, auto), 'add when': esc(r.add_when) })), ['id', 'requirement', 'source', 'add when'])}</div>
<h2>Scenarios</h2>${table((spec.scenarios ?? []).map((s) => ({ id: esc(s.id), title: esc(s.title), then: `<ul>${(s.then ?? []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` })), ['id', 'title', 'then'])}
<h2>Out of scope</h2>${table((spec.out_of_scope ?? []).map((o) => ({ item: esc(o.text) })), ['item'])}${gate(root)}`;
  return out(join(dir, 'spec.html'), page(spec.title ?? 'Spec', `spec · <span class="mono">${esc(spec.id)}</span> · ${approvedBy(spec.approved, auto)}`, body));
}

export function renderPlan(dir, { waves, root = rootOfSpec(dir) } = {}) {
  const plan = readJson(join(dir, 'plan.json')), items = plan.items ?? [];
  const by = Object.fromEntries(items.map((i) => [i.id, i]));
  const card = (i) => ({ id: `<b id="${esc(i.id)}">${esc(i.id)}</b>`, tier: esc(`${i.tier} · ${i.model}`), deliverable: esc(i.deliverable) + (adds(i) ? ' <span class="pill">adds dependency</span>' : ''), 'depends on': esc((i.depends_on ?? []).join(' ')), covers: esc((i.covers ?? []).join(' ')) });
  // R51: a caller may pass {waves}; otherwise waves, critical path and width come from depends_on.
  const w = planWaves(plan), ws = waves ?? w.waves;
  // R59. ponytail: an item adds a dependency when it creates or modifies package.json (PF11: the repo starts without one). Ceiling: no lockfile or manifest of other ecosystems. Upgrade: a dependency field on items.
  const adds = (i) => [...(i.files?.create ?? []), ...(i.files?.modify ?? [])].includes('package.json');
  // Flags lead: each needs the user's eye at gate 2 (accepted proposal gate-csv-stats-202610111837-1.1).
  const flags = plan.flags?.length ? `<h2>Flags</h2><div class="hl">${table(plan.flags.map((x) => ({ kind: esc(x.kind), requirement: esc(x.requirement ?? ''), text: esc(x.text) })), ['kind', 'requirement', 'text'])}</div>` : '';
  const body = `${flags}<p><span class="pill">critical path ${w.criticalPath.length}</span><span class="pill">max parallel width ${w.maxWidth}</span> <span class="meta">${esc(w.criticalPath.join(' > '))}</span></p>${wavesFigure(items, ws, w.criticalPath)}`
    + ws.map((w, k) => `<h2>Wave ${k + 1}</h2>${table(w.filter((id) => by[id]).map((id) => card(by[id])), ['id', 'tier', 'deliverable', 'depends on', 'covers'])}`).join('')
    + `<h2>Review focus</h2>${table((plan.review_focus ?? []).map((r) => ({ input: esc(r.input), expect: esc(r.expect), 'test in': esc(r.test_in) })), ['input', 'expect', 'test in'])}${gate(root)}`;
  return out(join(dir, 'plan.html'), page('Plan', `plan · spec <span class="mono">${esc(plan.spec?.id)}</span> · ${approvedBy(plan.approved, new Set(autoAnswers(dir).map((q) => q.id)))}`, body));
}

export function renderReport(runDir) {
  // Layout: <root>/.harness/runs/<run>.
  const root = resolve(runDir, '..', '..', '..'), run = basename(resolve(runDir));
  const ledgerF = join(runDir, 'ledger.jsonl');
  const ledger = readJsonl(ledgerF);
  const rulings = ledger.flatMap((r) => r.rulings ?? []);
  const lessonsF = paths(root).lessons;
  // The retro lesson and the harness tokens lesson of this run (R174).
  // A resumed run has 1 retro lesson per session: the latest value of each signal wins.
  const signals = [...new Map(readJsonl(lessonsF).filter((l) => l.run === run).flatMap((l) => l.signals).map((s) => [s.signal, s])).values()];
  const tok = json(join(runDir, 'tokens.json'), null);
  const mem = all(root);
  const later = mem.filter((e) => ['later', 'skipped'].includes(e.kind) && e.status === 'open');
  // Deviations of this run only. record writes 1 entry per deviation ruling, so the ledger rulings are not listed again.
  const dev = mem.filter((e) => e.kind === 'deviation' && e.status === 'open' && e.origin?.run === run);
  // A stop the item's last record still carries: a resumed run that got past it shows none.
  const stops = [...new Map(ledger.map((r) => [r.item, r])).values()].filter((r) => r.stop);
  // Auto decisions (R9, R5): auto answers of the spec intent and auto fence amendments of git.json.
  const state = json(join(runDir, 'git.json'), null);
  const autoQs = state?.slug ? autoAnswers(join(paths(root).specs, state.slug)) : [];
  const autoIds = new Set(autoQs.map((q) => q.id));
  const goal = autoQs.length ? `<h2>Auto decisions</h2>${table(autoQs.map((q) => ({ id: esc(q.id), question: esc(q.q), answer: esc(q.answer) })), ['id', 'question', 'answer'])}${table((state.fences ?? []).filter((x) => autoIds.has(x.by)).map((x) => ({ item: esc(x.item), files: esc(x.added.join(' ')), by: esc(x.by), why: esc(x.why ?? '') })), ['item', 'files', 'by', 'why'])}` : '';
  const body = `${stops.map((r) => `<div class="hl"><p>Stopped at ${esc(r.item)}: ${esc(r.stop.class)}. ${esc(r.stop.why)}</p></div>`).join('')}<h2>Items</h2>${table(ledger.map((r) => ({ item: esc(r.item), status: esc(r.status), commit: esc((r.commit ?? '').slice(0, 7)), concerns: esc((r.concerns ?? []).join('; ')), notes: esc((r.notes ?? []).join('; ')) })), ['item', 'status', 'commit', 'concerns', 'notes'])}
<h2>Rulings</h2>${table(rulings.map((r) => ({ id: esc(r.id), ruling: esc(r.ruling), why: esc(r.why), 'cost if wrong': esc(r.cost_if_wrong), deviation: r.deviation ? 'yes' : '' })), ['id', 'ruling', 'why', 'cost if wrong', 'deviation'])}
${goal}<h2>Deviations</h2><div class="hl">${table([...dev.map((e) => ({ ref: esc(e.spec?.ref ?? e.id), text: esc(e.text), 'auto amendment': e.auto_amendment ? 'yes' : '' }))], ['ref', 'text', 'auto amendment'])}</div>
<h2>Later and skipped</h2>${table(later.map((e) => ({ kind: esc(e.kind), text: esc(e.text ?? e.spec?.ref), 'add when': esc(e.add_when) })), ['kind', 'text', 'add when'])}
<h2>Retro signals</h2>${table(signals.map((s) => ({ signal: esc(s.signal), value: esc(s.value), threshold: esc(s.threshold), crossed: s.crossed ? 'yes' : '' })), ['signal', 'value', 'threshold', 'crossed'])}
<h2>Tokens</h2>${tok?.source === 'transcripts'
    ? `${table(Object.entries(tok.by_role).map(([role, u]) => ({ role: esc(role), input: u.input, 'cache write': u.cache_write, 'cache read': u.cache_read, output: u.output })), ['role', 'input', 'cache write', 'cache read', 'output'])}<p class="meta">${tok.per_item} tokens per item</p>`
    : `<p class="meta">output tokens only${tok?.reason ? `: ${esc(tok.reason)}` : ''}</p>`}
<h2>Open backlog</h2>${Object.entries(counts(root)).map(([k, n]) => `<span class="pill">${n} ${esc(k)}</span>`).join('') || '<p class="meta">none</p>'}`;
  return out(join(runDir, 'report.html'), page('Run report', `run <span class="mono">${esc(run)}</span>`, body));
}

export function renderConstitution(root) {
  const c = readJson(paths(root).constitution);
  const body = `<h2>Principles</h2>${table((c.principles ?? []).map((p) => ({ id: esc(p.id), rule: esc(p.rule), 'enforced by': esc(`${p.enforced_by}: ${p.check}`) })), ['id', 'rule', 'enforced by'])}
<h2>Commands</h2>${table(Object.entries(c.commands ?? {}).map(([k, v]) => ({ name: esc(k), command: `<code>${esc(v)}</code>` })), ['name', 'command'])}
<h2>Settings</h2><pre class="mono">${esc(JSON.stringify({ level: c.level, branching: c.branching, run: c.run, tests: c.tests, tools: c.tools }, null, 2))}</pre>${gate(root)}`;
  return out(join(dirname(paths(root).constitution), 'constitution.html'), page('Constitution', `version ${esc(c.version)}`, body));
}
