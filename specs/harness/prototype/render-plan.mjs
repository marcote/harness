// throwaway prototype of `harness render plan`
import { readFileSync, writeFileSync } from 'node:fs';
const con = JSON.parse(readFileSync('harness/constitution.json', 'utf8')), spec = JSON.parse(readFileSync('specs/harness/spec.json', 'utf8')), plan = JSON.parse(readFileSync('specs/harness/plan.json', 'utf8'));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const items = Object.fromEntries(plan.items.map(i => [i.id, i]));
const level = {}; const lv = id => level[id] ??= 1 + Math.max(0, ...items[id].depends_on.map(lv)); plan.items.forEach(i => lv(i.id));
const waves = []; for (const [id, l] of Object.entries(level)) (waves[l - 1] ??= []).push(id);
const req = Object.fromEntries(spec.requirements.map(r => [r.id, r]));
const table = (rows, cols) => `<div class="tw"><table><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${rows.map(r => `<tr>${cols.map(c => `<td>${r[c] ?? ''}</td>`).join('')}</tr>`).join('')}</table></div>`;
const tierCls = t => ({ design: 'design', integration: 'integ', transcription: 'trans' }[t]);
const card = i => `<div class="card ${i.tier === 'design' ? 'hot' : ''}" id="${i.id}"><div class="row"><b>${i.id}</b><span class="pill ${tierCls(i.tier)}">${i.tier} · ${i.model}</span><span class="pill">rung: ${esc(i.rung)}</span></div>
<p>${esc(i.deliverable)}</p>
<div class="k">depends on</div><div>${i.depends_on.map(d => `<a href="#${d}">${d}</a>`).join(' ') || '—'}</div>
<div class="k">scenarios</div><div>${i.scenarios.join(' ') || '—'}</div>
<div class="k">covers (${i.covers.length})</div><div class="mono small">${i.covers.map(r => `<span title="${esc(req[r].text)}">${r}</span>`).join(' ')}</div>
<details><summary>files, interfaces, tests</summary>
<div class="k">create</div><div class="mono small">${i.files.create.map(esc).join('<br>')}</div>
${i.files.modify.length ? `<div class="k">modify</div><div class="mono small">${i.files.modify.map(esc).join('<br>')}</div>` : ''}
<div class="k">produces</div><ul class="small">${i.interfaces.produces.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
<div class="k">tests</div><ul class="small">${i.tests.map(t => `<li>${t.scenario ? `<b>${t.scenario}</b> asserts then ${t.asserts.join(',')}` : `<i>${t.reason}</i>`}: ${esc(t.name)}</li>`).join('') || '<li>none: review only</li>'}</ul>
<div class="k">checks</div><div class="mono small">${i.checks.map(c => esc(c.run)).join('<br>') || '—'}</div></details></div>`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Harness Plan</title><style>
:root{--bg:#fbfbfa;--fg:#1d1d1f;--muted:#6b6b70;--line:#e3e3e0;--card:#fff;--hot:#6639ba;--asm:#b35900;--asmbg:#fff4e6;--link:#1f6feb}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--hot:#b392f0;--asm:#f0a050;--asmbg:#2b2013;--link:#58a6ff}}
:root[data-theme=dark]{--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--line:#2c2c30;--card:#1c1c1f;--hot:#b392f0;--asm:#f0a050;--asmbg:#2b2013;--link:#58a6ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Inter",sans-serif}a{color:var(--link)}
main{max-width:1200px;margin:0 auto;padding:32px 16px 80px}h1{font-size:28px;margin:0 0 4px}h2{font-size:18px;margin:40px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.meta{color:var(--muted);font-size:13px}.mono{font-family:ui-monospace,Menlo,monospace}.small{font-size:12.5px}
.stats{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.stat{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px}.stat b{display:block;font-size:22px}
.wave{display:grid;grid-template-columns:70px 1fr;gap:12px;margin-bottom:14px}.wl{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.05em;padding-top:12px}
.wi{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;font-size:14px}.card.hot{border-left:3px solid var(--hot)}.card p{margin:6px 0}
.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.k{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-top:6px}
.pill{border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:12px;color:var(--muted)}.pill.design{color:var(--hot);border-color:var(--hot)}
details summary{cursor:pointer;color:var(--muted);font-size:12.5px;margin-top:8px}ul{margin:2px 0;padding-left:18px}
.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}th{text-align:left;color:var(--muted);font-weight:500;font-size:12px;text-transform:uppercase}th,td{padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}
.asmbox{background:var(--asmbg);border:1px solid var(--asm);border-radius:10px;padding:4px 14px}
@media (max-width:600px){.wave{grid-template-columns:1fr}}
</style></head><body><main>
<p class="meta">plan · spec <span class="mono">${plan.spec.id}</span> sha256 <span class="mono">${plan.spec.sha256.slice(0, 12)}…</span> · base <span class="mono">${plan.base.slice(0, 7)}</span> · level ${plan.level} · <b>${plan.approved ? 'approved' : 'not approved'}</b></p>
<h1>Harness Implementation Plan</h1>
<div class="stats"><div class="stat"><b>${plan.items.length}</b>items</div><div class="stat"><b>${waves.length}</b>critical path (waves)</div><div class="stat"><b>${Math.max(...waves.map(w => w.length))}</b>max parallel width</div><div class="stat"><b>${new Set(plan.items.flatMap(i => i.covers)).size}/${spec.requirements.filter(r => r.priority === 'must').length}</b>must requirements covered</div><div class="stat"><b>${plan.items.filter(i => i.tier === 'design').length}</b>design items (review first)</div><div class="stat"><b>0</b>new dependencies</div></div>
<h2>Parallel waves</h2><p class="meta">Items in one wave have no dependency path. They run at the same time, up to run.max_parallel. Purple border: tier design.</p>
${waves.map((w, k) => `<div class="wave"><div class="wl">wave ${k + 1}</div><div class="wi">${w.map(id => card(items[id])).join('')}</div></div>`).join('')}
<h2>Constitution principles</h2><p class="meta">harness/constitution.json v${con.version}</p>${table(con.principles.map(c => ({ id: c.id, rule: esc(c.rule), 'enforced by': esc(c.enforced_by + ': ' + c.check) })), ['id', 'rule', 'enforced by'])}
<h2>Review focus</h2>${table(plan.review_focus.map(r => ({ input: esc(r.input), expect: esc(r.expect), 'test in': r.test_in })), ['input', 'expect', 'test in'])}
<h2>Facts</h2>${table(plan.facts.map(f => ({ id: f.id, claim: esc(f.claim), where: `<span class="mono small">${esc(f.file ? `${f.file}:${f.lines.join('-')}` : f.ref)}</span>` })), ['id', 'claim', 'where'])}
<h2>Final checks</h2><p class="mono">${plan.final.checks.join(', ')}</p>
</main></body></html>`;
writeFileSync('specs/harness/plan.html', html); console.log('wrote specs/harness/plan.html', html.length);
