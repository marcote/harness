// throwaway prototype of `harness render` for spec.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const [specP, intentP, svgP, outP] = process.argv.slice(2);
const raw = readFileSync(specP, 'utf8');
const spec = JSON.parse(raw), intent = JSON.parse(readFileSync(intentP, 'utf8'));
const svg = readFileSync(svgP, 'utf8').replace(/<\?xml[^>]*>/, '');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ans = Object.fromEntries(intent.rounds.flatMap(r => r.questions.map(q => [q.id, q])));
const byId = Object.fromEntries(['decisions', 'assumptions', 'facts'].flatMap(k => spec[k].map(x => [x.id, x])));
const source = s => {
  const [k, v] = Object.entries(s)[0];
  if (k === 'quote') return `<span class="src you" title="Your words">«${esc(v)}»</span>`;
  if (k === 'answer') return `<span class="src you" title="${esc(ans[v].q)}">${v}: «${esc(ans[v].answer.length > 70 ? ans[v].answer.slice(0, 70) + '…' : ans[v].answer)}»</span>`;
  if (k === 'decision') return `<a class="src dec" href="#${v}" title="${esc(byId[v].text)}">${v}</a>`;
  if (k === 'assumption') return `<a class="src asm" href="#${v}" title="${esc(byId[v].text)}">${v} assumption</a>`;
  if (k === 'fact') return `<a class="src fact" href="#${v}" title="${esc(byId[v].claim)}">${v} fact</a>`;
};
const table = (rows, cols) => `<div class="tw"><table><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${rows.map(r => `<tr>${cols.map(c => `<td>${r[c]}</td>`).join('')}</tr>`).join('')}</table></div>`;
const must = spec.requirements.filter(r => r.priority === 'must'), later = spec.requirements.filter(r => r.priority === 'later');
const areas = [...new Set(must.map(r => r.area))];
const sha = createHash('sha256').update(raw).digest('hex').slice(0, 12);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Harness Spec</title><style>
:root{--bg:#fbfbfa;--fg:#1d1d1f;--muted:#6b6b70;--line:#e3e3e0;--card:#fff;--you:#1f6feb;--asm:#b35900;--asmbg:#fff4e6;--dec:#6639ba;--fact:#1a7f37}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--you:#58a6ff;--asm:#f0a050;--asmbg:#2b2013;--dec:#b392f0;--fact:#56d364}}
:root[data-theme=dark]{--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--you:#58a6ff;--asm:#f0a050;--asmbg:#2b2013;--dec:#b392f0;--fact:#56d364}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Inter",sans-serif}
main{max-width:1100px;margin:0 auto;padding:32px 16px 80px}h1{font-size:28px;margin:0 0 4px}h2{font-size:18px;margin:40px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}h3{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:24px 0 8px}
.meta{color:var(--muted);font-size:13px}.goal{font-size:18px;margin:16px 0 4px}code,.mono{font:13px ui-monospace,SFMono-Regular,Menlo,monospace}
.fig{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;overflow-x:auto}.fig svg{display:block;width:100%;height:auto;min-width:720px}
.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}th{text-align:left;color:var(--muted);font-weight:500;font-size:12px;text-transform:uppercase;letter-spacing:.04em}th,td{padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}td:first-child{white-space:nowrap;font:13px ui-monospace,Menlo,monospace}
.src{font-size:12.5px;text-decoration:none;white-space:normal}.you{color:var(--you)}.dec{color:var(--dec)}.fact{color:var(--fact)}.asm{color:var(--asm);font-weight:600}
.asmbox{background:var(--asmbg);border:1px solid var(--asm);border-radius:10px;padding:4px 14px}
.sc{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;font-size:14px}.card b{display:block;margin-bottom:6px}.card .k{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-top:6px}.card ul{margin:2px 0;padding-left:18px}
.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:12px;color:var(--muted);margin-right:4px}
:target{outline:2px solid var(--you);outline-offset:2px}
</style></head><body><main>
<p class="meta">spec · <span class="mono">${esc(spec.id)}</span> · profile ${esc(spec.profile)} · sha256 <span class="mono">${sha}…</span> · <b>${spec.approved ? 'approved' : 'not approved'}</b></p>
<h1>Harness for Claude Code</h1>
<p class="goal">${esc(spec.goal.text)}</p><p>${source(spec.goal.source)}</p>
<p>${[['outcomes', spec.outcomes.length], ['decisions', spec.decisions.length], ['assumptions', spec.assumptions.length], ['must', must.length], ['later', later.length], ['scenarios', spec.scenarios.length], ['out of scope', spec.out_of_scope.length]].map(([k, n]) => `<span class="pill">${n} ${k}</span>`).join('')}</p>
<h2>Outcomes</h2>${table(spec.outcomes.map(o => ({ id: o.id, outcome: esc(o.text), source: source(o.source), requirements: String(must.filter(r => r.serves.includes(o.id)).length) })), ['id', 'outcome', 'source', 'requirements'])}
<h2>Flow</h2><p class="meta">One step per scenario. The figure loops through S1–S${spec.scenarios.length}.</p><div class="fig">${svg}</div>
<h2>Assumptions</h2><div class="asmbox">${table(spec.assumptions.map(a => ({ id: `<span id="${a.id}">${a.id}</span>`, assumption: esc(a.text), 'if wrong': esc(a.risk), 'retro signal': esc(a.signal ?? '') })), ['id', 'assumption', 'if wrong', 'retro signal'])}</div>
<h2>Decisions</h2>${table(spec.decisions.map(d => ({ id: `<span id="${d.id}">${d.id}</span>`, decision: esc(d.text), source: source(d.source) })), ['id', 'decision', 'source'])}
<h2>Requirements</h2>${areas.map(a => `<h3>${a}</h3>` + table(must.filter(r => r.area === a).map(r => ({ id: r.id, requirement: esc(r.text), source: source(r.source), serves: r.serves.join(' '), scenarios: r.scenarios.map(s => `<a class="src" href="#${s}">${s}</a>`).join(' ') })), ['id', 'requirement', 'source', 'serves', 'scenarios'])).join('')}
<h2>Later — cut from this plan</h2><div class="asmbox">${table(later.map(r => ({ id: r.id, requirement: esc(r.text), 'add when': esc(r.add_when), source: source(r.source) })), ['id', 'requirement', 'add when', 'source'])}</div>
<h2>Scenarios</h2><div class="sc">${spec.scenarios.map(s => `<div class="card" id="${s.id}"><b>${s.id} · ${esc(s.title)}</b><span class="pill">${s.surface} ${esc(spec.surfaces.find(u => u.id === s.surface).name)}</span><div class="k">given</div><ul>${s.given.map(g => `<li>${esc(g)}</li>`).join('')}</ul><div class="k">when</div><ul><li>${esc(s.when)}</li></ul><div class="k">then</div><ul>${s.then.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}</div>
<h2>Coverage</h2><p class="meta">Sentences of the dictation and answers that no requirement cites, with their label.</p>${table((spec.coverage ?? []).map(c => ({ from: esc(c.from), sentence: `«${esc(c.sentence)}»`, label: esc(c.label) + (c.ref ? ' → ' + esc(c.ref) : '') })), ['from', 'sentence', 'label'])}
<h2>Out of scope</h2>${table(spec.out_of_scope.map(o => ({ item: esc(o.text), source: source(o.source) })), ['item', 'source'])}
<h2>Surfaces</h2>${table(spec.surfaces.map(u => ({ id: u.id, surface: `<code>${esc(u.name)}</code>` })), ['id', 'surface'])}
<h2>Reference</h2><h3>Artifact layout</h3>${table(spec.reference.layout.map(l => ({ path: esc(l.path), writer: esc(l.writer), reader: esc(l.reader) })), ['path', 'writer', 'reader'])}
<h3>Spec lint</h3>${table(spec.reference.lint_spec.map(l => ({ id: l.id, rule: esc(l.rule) })), ['id', 'rule'])}
<h3>Plan lint</h3>${table(spec.reference.lint_plan.map(l => ({ id: l.id, rule: esc(l.rule) })), ['id', 'rule'])}
<h3>Levels</h3>${table(spec.reference.levels.map(m => ({ setting: esc(m.setting), lite: esc(m.lite), full: esc(m.full), ultra: esc(m.ultra) })), ['setting', 'lite', 'full', 'ultra'])}
<h3>Retro patterns</h3>${table(spec.reference.retro_patterns.map(m => ({ signal: esc(m.signal), threshold: esc(m.threshold), proposal: esc(m.proposal) })), ['signal', 'threshold', 'proposal'])}
<h3>ponytail map</h3>${table(spec.reference.ponytail_map.map(m => ({ ponytail: esc(m.ponytail), harness: esc(m.harness), where: esc(m.where) })), ['ponytail', 'harness', 'where'])}
<h3>Constitution lint</h3>${table((spec.reference.lint_constitution ?? []).map(l => ({ id: l.id, rule: esc(l.rule) })), ['id', 'rule'])}
<h3>Run roles</h3>${table(spec.reference.run_roles.map(r => ({ role: esc(r.role), model: esc(r.model), does: esc(r.does) })), ['role', 'model', 'does'])}
<h2>Facts</h2>${table(spec.facts.map(f => ({ id: `<span id="${f.id}">${f.id}</span>`, claim: esc(f.claim), where: `<code>${esc(f.file ? `${f.file}:${f.lines.join('-')}` : f.ref)}</code>` })), ['id', 'claim', 'where'])}
</main></body></html>`;
writeFileSync(outP, html);
console.log(`wrote ${outP} (${html.length} bytes)`);
