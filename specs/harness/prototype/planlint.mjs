// throwaway: subset of P1-P11 plus waves for the harness plan
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
const spec = JSON.parse(readFileSync('specs/harness/spec.json', 'utf8')), plan = JSON.parse(readFileSync('specs/harness/plan.json', 'utf8'));
const errs = [], warns = [];
const sha = createHash('sha256').update(JSON.stringify({ ...spec, approved: null }, null, 2) + '\n').digest('hex');
if (sha !== spec.approved.sha256 || plan.spec.sha256 !== sha) errs.push(`P1 spec sha ${sha} vs approved ${spec.approved.sha256} vs plan ${plan.spec.sha256}`);
const items = Object.fromEntries(plan.items.map(i => [i.id, i]));
const must = spec.requirements.filter(r => r.priority === 'must').map(r => r.id), later = new Set(spec.requirements.filter(r => r.priority === 'later').map(r => r.id));
const covered = new Set(plan.items.flatMap(i => i.covers));
for (const r of must) if (!covered.has(r)) errs.push(`P2 uncovered ${r}`);
for (const i of plan.items) { if (!i.covers.length) errs.push(`P2 ${i.id} covers nothing`); for (const r of i.covers) if (later.has(r)) errs.push(`P10 ${i.id} covers later ${r}`); }
const sc = Object.fromEntries(spec.scenarios.map(s => [s.id, s]));
const accept = {}; const asserted = {};
for (const i of plan.items) for (const t of i.tests) {
  if (t.scenario) { (accept[t.scenario] ??= []).push(`${i.id}:${t.path}`); if (!sc[t.scenario]) errs.push(`P5 ${i.id} bad scenario`); for (const a of t.asserts) { if (a >= sc[t.scenario].then.length) errs.push(`P5 ${i.id} assert ${t.scenario}[${a}] out of range`); (asserted[t.scenario] ??= new Set()).add(a); } }
  else if (!['non_trivial_logic', 'regression'].includes(t.reason)) errs.push(`P9 ${i.id} ${t.path} no scenario or reason`); }
for (const s of spec.scenarios) { const n = accept[s.id]?.length ?? 0; if (n !== 1) errs.push(`P2/R40 ${s.id} has ${n} acceptance tests`); s.then.forEach((_, k) => { if (!asserted[s.id]?.has(k)) errs.push(`R125 ${s.id} then[${k}] unasserted`); }); }
// P3
const seen = new Set(), stack = new Set();
const visit = id => { if (stack.has(id)) errs.push(`P3 cycle at ${id}`); if (seen.has(id)) return; stack.add(id); for (const d of items[id].depends_on) { if (!items[d]) errs.push(`P3 ${id} unknown dep ${d}`); else visit(d); } stack.delete(id); seen.add(id); };
plan.items.forEach(i => visit(i.id));
const anc = id => { const out = new Set(); const go = x => items[x].depends_on.forEach(d => { if (!out.has(d)) { out.add(d); go(d); } }); go(id); return out; };
const files = i => [...i.files.create, ...i.files.modify];
for (const a of plan.items) for (const b of plan.items) if (a.id < b.id) { const shared = files(a).filter(f => files(b).includes(f)); if (shared.length && !anc(a.id).has(b.id) && !anc(b.id).has(a.id)) errs.push(`P3 ${a.id} and ${b.id} share ${shared} without a path`); }
const created = new Map(); for (const i of plan.items) for (const f of i.files.create) { if (created.has(f)) errs.push(`P3 ${f} created by ${created.get(f)} and ${i.id}`); created.set(f, i.id); }
// P4
const exp = p => p.replace(/^~/, homedir());
const factIds = new Set(plan.facts.map(f => f.id));
for (const i of plan.items) { for (const r of i.context.read) if (!existsSync(exp(r.path)) && !created.has(r.path)) errs.push(`P4 ${i.id} missing ${r.path}`); for (const f of [...i.context.facts, ...(i.rung_facts ?? [])]) if (!factIds.has(f)) errs.push(`P4 ${i.id} unknown fact ${f}`);
  for (const m of i.files.modify) if (!created.has(m) && !existsSync(m)) errs.push(`P4 ${i.id} modifies missing ${m}`); }
for (const f of plan.facts) if (f.blob && execFileSync('git', ['hash-object', exp(f.file)]).toString().trim() !== f.blob) errs.push(`P4 stale ${f.id}`);
// P6 P7 P11
for (const i of plan.items) { if ((i.model === 'opus') !== (i.tier === 'design')) errs.push(`P6 ${i.id} ${i.model}/${i.tier}`);
  if (i.deliverable.split(/\s+/).length > 25) warns.push(`P7 ${i.id} deliverable ${i.deliverable.split(/\s+/).length} words`); if (i.files.modify.length > 5) warns.push(`P7 ${i.id} modifies > 5`);
  if (!i.rung) errs.push(`P10 ${i.id} no rung`); if (i.rung === 'new code' && !i.rung_facts?.length) errs.push(`P11 ${i.id} new code without facts`); }
// waves
const level = {}; const lv = id => level[id] ??= 1 + Math.max(0, ...items[id].depends_on.map(lv));
plan.items.forEach(i => lv(i.id));
const waves = []; for (const [id, l] of Object.entries(level)) (waves[l - 1] ??= []).push(id);
console.log(JSON.stringify({ ok: !errs.length, errors: errs, warnings: warns, waves, criticalPath: waves.length, maxWidth: Math.max(...waves.map(w => w.length)), mustCovered: `${must.filter(r => covered.has(r)).length}/${must.length}` }, null, 1));
