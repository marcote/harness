import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lastError } from './support/last-error.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = fileURLToPath(new URL('../baseline/constitution.json', import.meta.url));
// R13: retro prints signal fields only; evidence, corrections and assumptions are read from retro.json.
const full = (dir, run) => JSON.parse(readFileSync(join(dir, '.harness/runs', run, 'retro.json'), 'utf8'));

test('a repeated principle finding becomes a pending proposal with evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };

  // given: P3 findings in 3 items, 1 correction at gate 1, a spec with 2 assumptions, A2 seen.
  const recs = ['W1', 'W2', 'W3'].map((item, i) => ({ id: `r1-${item}-x`, at: `2026-01-0${i + 1}T00:00:00Z`, run: 'r1', item, level: 'full', status: 'DONE', findings: [finding] }));
  put('.harness/runs/r1/ledger.jsonl', recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  put('.harness/runs/r1/corrections.json', ['Gate 1: spec language', 'Gate 1: scope']);
  put('.harness/runs/r1/assumptions-seen.json', { A2: ['commit by a second author'] });
  put('harness/specs/s/spec.json', { assumptions: [{ id: 'A1', text: 't', risk: 'r', signal: 's' }, { id: 'A2', text: 't', risk: 'r', signal: 's' }, { id: 'A3', text: 't', risk: 'r', signal: 's' }] });
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  const ids = recs.map((r) => r.id);

  // when: the retro phase runs.
  const retro = cli('retro', 'r1', '--tokens', 'implement=3000,review=900');
  assert.equal(retro.code, 0, JSON.stringify(retro.out));
  const p3 = full(dir, 'r1').signals.find((s) => s.signal === 'finding-P3');
  assert.deepEqual([p3.value, p3.threshold, p3.crossed, p3.evidence], [3, 3, true, ids]);
  assert.equal(retro.out.needs_proposer, true);
  assert.deepEqual(full(dir, 'r1').corrections, ['Gate 1: spec language', 'Gate 1: scope']);
  assert.deepEqual(full(dir, 'r1').open_corrections.map((c) => c.key), ['gate-r1-1', 'gate-r1-2']);
  const lesson = JSON.parse(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim());
  assert.deepEqual(lesson.budget, { implement: 3000, review: 900 }); // R146

  // then[4]: each assumption is held, broken or unseen.
  assert.deepEqual(full(dir, 'r1').assumptions.map((a) => [a.id, a.status]), [['A1', 'held'], ['A2', 'broken'], ['A3', 'held']]);
  assert.equal((cli('retro', 'empty', '--tokens', ''), full(dir, 'empty').assumptions[0].status), 'unseen');

  // then[0], then[1]: 1 pending proposal for P3 citing the 3 ledger ids.
  const added = cli('proposal', 'add', JSON.stringify({
    pattern: 'finding-P3', target: 'project', change: 'set principles.P3.enforced_by = "lint" ; set principles.P3.check = "lint rule L12" ; set merge.verify_max_seconds = 90',
    evidence: ids, expected_effect: 'P3 breaks fail at lint, not in review.',
  }));
  assert.equal(added.code, 0, JSON.stringify(added.out));
  const props = JSON.parse(readFileSync(join(dir, 'harness/proposals.json'), 'utf8'));
  assert.equal(props.length, 1);
  assert.deepEqual([props[0].status, props[0].evidence], ['pending', ids]);

  // then[2]: each gate correction gets 1 proposal or 1 no-lesson verdict, and then stops being open (R89).
  assert.equal(cli('proposal', 'add', JSON.stringify({ pattern: 'gate-r1-1', target: 'harness', change: 'Default the spec language to English.', evidence: ['Gate 1: spec language'], expected_effect: 'No language correction at gate 1.' })).code, 0);
  assert.equal(cli('proposal', 'verdict', 'gate-r1-2').code, 2); // no reason
  assert.equal(cli('proposal', 'verdict', 'gate-r1-9', '--reason', 'x').code, 2); // no such correction
  assert.equal(cli('proposal', 'verdict', 'gate-r1-2', '--reason', 'one-off scope call').code, 0);
  const closed = (cli('retro', 'r1', '--tokens', ''), full(dir, 'r1'));
  assert.deepEqual(closed.open_corrections, []);
  assert.equal(closed.needs_proposer, true); // A2 is broken and has no proposal yet

  // R93: accept patches the constitution and raises its version.
  const acc = cli('proposal', 'accept', 'finding-P3.1');
  assert.equal(acc.code, 0, JSON.stringify(acc.out));
  const c = JSON.parse(readFileSync(join(dir, 'harness/constitution.json'), 'utf8'));
  assert.equal(c.version, JSON.parse(readFileSync(BASE, 'utf8')).version + 1);
  assert.equal(c.principles.find((x) => x.id === 'P3').enforced_by, 'lint');
  assert.equal(c.merge.verify_max_seconds, 90); // a missing object key is created; the constitution schema rejects unknown keys

  // An accepted proposal is remembered: with A2 unseen, the proposer is not re-triggered for P3.
  put('.harness/runs/r1/assumptions-seen.json', {});
  assert.equal(cli('retro', 'r1', '--tokens', '').out.needs_proposer, false);

  // R94, R95: harness accept writes a dictation; a rejection stores its reason and doubles the threshold.
  cli('proposal', 'add', JSON.stringify({ target: 'harness', change: 'Tighten the reviewer rubric.', evidence: ['x'], expected_effect: 'Fewer refuted findings.' }));
  const h = JSON.parse(readFileSync(join(dir, 'harness/proposals.json'), 'utf8')).find((x) => x.change.startsWith('Tighten')).id;
  assert.equal(cli('proposal', 'accept', h).code, 0);
  assert.ok(readFileSync(join(dir, `harness/retro/${h}.dictation.json`), 'utf8').includes('Tighten'));
  cli('proposal', 'add', JSON.stringify({ pattern: 'finding-P3', target: 'project', change: 'set level = "lite"', evidence: ids, expected_effect: 'e' }));
  assert.equal(cli('proposal', 'reject', 'finding-P3.2').code, 2); // no reason
  writeFileSync(join(dir, '.harness/reason.txt'), '- review is $(fine)');
  assert.equal(cli('proposal', 'reject', 'finding-P3.2', '--reason-file', '.harness/reason.txt').out.reason, '- review is $(fine)');
  cli('retro', 'r1', '--tokens', '');
  const again = full(dir, 'r1').signals.find((s) => s.signal === 'finding-P3');
  assert.deepEqual([again.threshold, again.crossed], [6, false]);

  // R87: merge-fail and lite-failures are computed over the ledgers.
  const bad = { severity: 'Important', text: 'integration: merging x failed: conflicts' };
  put('.harness/runs/r2/ledger.jsonl', ['W1', 'W2'].map((item) => JSON.stringify({ id: `r2-${item}`, at: '2026-02-01T00:00:00Z', run: 'r2', item, level: 'lite', status: 'DONE', findings: [bad] })).join('\n') + '\n');
  cli('retro', 'r2', '--tokens', '');
  const sig = full(dir, 'r2').signals;
  const m = sig.find((x) => x.signal === 'merge-fail');
  assert.deepEqual([m.value, m.crossed, m.evidence], [2, true, ['r2-W1', 'r2-W2']]);
  assert.deepEqual([sig.find((x) => x.signal === 'lite-failures').value], [1]);
});

test('retro flags a verify-seconds jump of 50% over the last runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12v '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  mkdirSync(join(dir, 'harness'), { recursive: true });
  const les = (run, signal, value) => JSON.stringify({ run, at: 'x', signals: [{ signal, value, max: 60, threshold: 60, crossed: false }] });
  writeFileSync(join(dir, 'harness/lessons.jsonl'), [les('merge-a-W1', 'verify-seconds', 10), les('merge-b-W1', 'verify-seconds', 10), les('merge-c-W1', 'verify-seconds', 20), les('merge-c-W2', 'verify-seconds', 20)].join('\n') + '\n');
  const sig = (r) => cli('retro', r, '--tokens', '').out.signals;
  const v = sig('c').find((s) => s.signal === 'verify-seconds');
  assert.deepEqual([v.value, v.threshold, v.crossed], [100, 50, true]); // 20 vs mean(10, 10)
  assert.equal(sig('zz').find((s) => s.signal === 'verify-seconds'), undefined); // no merges in this run
  // Below the 10 s floor a jump is noise: 0.4 s to 0.6 s is +50% but gives no signal (smoke 2).
  writeFileSync(join(dir, 'harness/lessons.jsonl'), [les('merge-e-W1', 'verify-seconds', 0.4), les('merge-f-W1', 'verify-seconds', 0.6)].join('\n') + '\n');
  assert.equal(sig('f').find((s) => s.signal === 'verify-seconds'), undefined);
});

test('the retro counts findings and NEEDS_CONTEXT from every round, and marks a crossed signal that already has a proposal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  // Each item: round 1 has a P3 finding, round 2 fixed it. W1 first answered NEEDS_CONTEXT, then the explorer filled the gap.
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };
  const recs = ['W1', 'W2', 'W3'].flatMap((item, i) => [
    ...(item === 'W1' ? [{ status: 'NEEDS_CONTEXT', findings: [] }] : []), { status: 'DONE', findings: [finding] }, { status: 'DONE', findings: [], commit: 'c' },
  ].map((x, k) => ({ id: `r1-${item}-${k}`, at: `2026-01-0${i + 1}T00:0${k}:00Z`, run: 'r1', item, level: 'full', ...x })));
  put('.harness/runs/r1/ledger.jsonl', recs.map((x) => JSON.stringify(x)).join('\n') + '\n');
  const sig = (name) => full(dir, 'r1').signals.find((s) => s.signal === name);
  cli('retro', 'r1', '--tokens', '');
  assert.deepEqual([sig('finding-P3').value, sig('finding-P3').crossed, sig('finding-P3').proposed], [3, true, undefined]);
  assert.equal(sig('needs-context').value, 33);
  assert.equal(cli('proposal', 'add', JSON.stringify({ pattern: 'finding-P3', target: 'project', change: 'c', evidence: ['r1-W1-2'], expected_effect: 'e' })).code, 0);
  cli('retro', 'r1', '--tokens', '');
  assert.equal(sig('finding-P3').proposed, true);
});

test('a correction of an earlier run stays open, and a crossed signal carries the reasons of its rejected proposals (D7, D15)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  // Given: run r0 had a gate correction and its retro never ran; a P3 proposal was rejected, so the threshold is 6.
  put('.harness/runs/r0/ledger.jsonl', JSON.stringify({ id: 'r0-W1', at: '2026-01-01T00:00:00Z', run: 'r0', item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
  put('.harness/runs/r0/corrections.json', ['Gate 2: split W3']);
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };
  put('.harness/runs/r1/ledger.jsonl', ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'].map((item) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-02T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', findings: [finding] })).join('\n') + '\n');
  put('harness/proposals.json', [{ id: 'finding-P3.1', status: 'rejected', target: 'project', change: 'set level = "lite"', reason: 'lite skips the refuter', evidence: [], expected_effect: 'e' }]);

  const out = (cli('retro', 'r1', '--tokens', ''), full(dir, 'r1'));
  assert.deepEqual(out.open_corrections, [{ key: 'gate-r0-1', text: 'Gate 2: split W3' }]);
  const p3 = out.signals.find((s) => s.signal === 'finding-P3');
  assert.deepEqual([p3.threshold, p3.crossed, p3.rejected], [6, true, [{ change: 'set level = "lite"', reason: 'lite skips the refuter' }]]);
});

const decidedState = (items, split = false) => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };
  put('.harness/runs/r1/ledger.jsonl', items.map((item) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-02T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', findings: [finding] })).join('\n') + '\n');
  const ev = (ids) => ids.map((i) => `r1-${i}`);
  if (split) put('harness/proposals.json', [
    { id: 'finding-P3.1', status: 'accepted', target: 'project', change: 'c', reason: 'r', evidence: ev(['W1', 'W2', 'W3']), expected_effect: 'e' },
    { id: 'finding-P3.2', status: 'rejected', target: 'project', change: 'c', reason: 'r', evidence: ev(['W4', 'W5', 'W6']), expected_effect: 'e' }]);
  else put('harness/proposals.json', [{ id: 'finding-P3.1', status: 'rejected', target: 'project', change: 'set level = "lite"', reason: 'lite skips the refuter', evidence: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'].map((i) => `r1-${i}`), expected_effect: 'e' }]);
  const out = cli('retro', 'r1', '--tokens', '').out;
  return { out, p3: full(dir, 'r1').signals.find((s) => s.signal === 'finding-P3') };
};

test('S1: a crossed pattern whose evidence a rejected proposal cited does not reopen the proposer', () => {
  const { out, p3 } = decidedState(['W1', 'W2', 'W3', 'W4', 'W5', 'W6']);
  assert.deepEqual([p3.value, p3.threshold, p3.crossed, p3.proposed], [6, 6, true, true]);
  assert.equal(out.signals.find((s) => s.signal === 'finding-P3'), undefined);
  assert.equal(out.needs_proposer, false);
});

test('S2: one new finding reopens a rejected pattern at twice its threshold', () => {
  const { out, p3 } = decidedState(['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7']);
  assert.deepEqual([p3.value, p3.threshold, p3.crossed, p3.proposed], [7, 6, true, undefined]);
  assert.deepEqual(p3.evidence, ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'].map((i) => `r1-${i}`));
  assert.deepEqual(p3.rejected, [{ change: 'set level = "lite"', reason: 'lite skips the refuter' }]);
  assert.ok(out.signals.find((s) => s.signal === 'finding-P3'));
  assert.equal(out.needs_proposer, true);
});

test('harness tokens sums input, cache and output by role and phase from the transcripts, and falls back to output only (R174, T10)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  put('.harness/runs/r1/ledger.jsonl', ['W1', 'W2', 'final'].map((item) => JSON.stringify({ id: `r1-${item}`, at: '2026-01-02T00:00:00Z', run: 'r1', item, level: 'full', status: 'DONE', findings: [] })).join('\n') + '\n');
  put('harness/lessons.jsonl', JSON.stringify({ run: 'r0', at: '2026-01-01T00:00:00Z', signals: [{ signal: 'tokens-per-item', value: 1000, threshold: 0, crossed: false }] }) + '\n');
  // Given: 2 agents; the implementer's message is streamed twice and counts once.
  const msg = (id, u) => JSON.stringify({ type: 'assistant', message: { id, usage: u } });
  put('tx/agent-a.meta.json', { agentType: 'harness:implementer', workflowPhase: 'items' });
  put('tx/agent-a.jsonl', [msg('m1', { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 90 }), msg('m1', { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 90 })].join('\n') + '\n');
  put('tx/agent-b.meta.json', { agentType: 'harness:runner', workflowPhase: 'retro' });
  put('tx/agent-b.jsonl', msg('m2', { input_tokens: 5, cache_creation_input_tokens: 500, cache_read_input_tokens: 0, output_tokens: 5 }) + '\n');

  const t = cli('tokens', 'r1', '--transcripts', join(dir, 'tx'));
  assert.equal(t.code, 0, JSON.stringify(t.out));
  assert.deepEqual(t.out.total, { input: 15, cache_write: 1500, cache_read: 2000, output: 95 });
  assert.equal(t.out.per_item, 1805); // 3610 tokens over W1 and W2
  const growth = t.out.signals.find((s) => s.signal === 'tokens-growth');
  assert.deepEqual([growth.value, growth.crossed, growth.evidence], [81, true, ['phase items']]);
  const saved = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/tokens.json'), 'utf8'));
  assert.deepEqual(saved.by_role.runner, { input: 5, cache_write: 500, cache_read: 0, output: 5 });
  assert.match(readFileSync(cli('render', 'report', '.harness/runs/r1').out.path, 'utf8'), /1805 tokens per item/);

  // A missing transcript dir: output only, no signal, and the run still goes on (exit 0).
  put('.harness/runs/r2/ledger.jsonl', JSON.stringify({ id: 'r2-W1', at: '2026-01-02T00:00:00Z', run: 'r2', item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
  const f = cli('tokens', 'r2', '--transcripts', join(dir, 'nope'));
  assert.deepEqual([f.code, f.out.source, f.out.signals], [0, 'output only', []]);
  assert.equal(JSON.parse(readFileSync(join(dir, '.harness/runs/r2/tokens.json'), 'utf8')).source, 'output only');
});

test('fidelity refutations count once per spec across runs, and a run dir without ledger keeps its corrections open (J10, J14)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  // Given: 2 runs of spec s and its fidelity.json with 2 refutations and 1 pass.
  for (const [i, run] of ['s-202601010000', 's-202601020000'].entries()) {
    put(`.harness/runs/${run}/ledger.jsonl`, JSON.stringify({ id: `${run}-W1`, at: `2026-01-0${i + 1}T00:00:00Z`, run, item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
    put(`.harness/runs/${run}/git.json`, { spec: 'harness/s', slug: 's', base: 'x' });
  }
  put('.harness/specs/s/fidelity.json', [{ id: 'R1', refuted: true, why: 'a' }, { id: 'R2', refuted: true, why: 'b' }, { id: 'R3', refuted: false, key: 'k' }]);
  // A run that failed before any ledger record, with 1 gate correction.
  put('.harness/runs/s-202601030000/corrections.json', ['Gate 2: split W1']);

  const out = (cli('retro', 's-202601020000', '--tokens', ''), full(dir, 's-202601020000'));
  const fid = out.signals.find((x) => x.signal === 'fidelity-s');
  assert.deepEqual([fid.value, fid.evidence], [2, ['R1', 'R2']]);
  assert.ok(out.open_corrections.some((c) => c.key === 'gate-s-202601030000-1'));
});

test('proposal add ignores caller id and reason; a gate correction closes once; accept needs a constitution', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('.harness/runs/r1/corrections.json', ['Gate 1: scope']);
  const add = cli('proposal', 'add', JSON.stringify({ pattern: 'finding-P3', id: 'mine', reason: 'already decided', target: 'project', change: 'set level = "lite"', evidence: ['x'], expected_effect: 'e' }));
  assert.deepEqual([add.code, add.out.id, add.out.reason], [0, 'finding-P3.1', undefined]);
  assert.equal(cli('proposal', 'accept', 'finding-P3.1').code, 1); // no harness/constitution.json yet
  assert.equal(cli('proposal', 'verdict', 'gate-r1-1', '--reason', 'one-off').code, 0);
  const twice = cli('proposal', 'verdict', 'gate-r1-1', '--reason', 'again');
  assert.deepEqual([twice.code, /already closed/.test(twice.out.error)], [1, true]);
});

test('verify signals compare with earlier runs only; tokens history counts each run once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const les = (run, signal, value) => JSON.stringify({ run, at: 'x', signals: [{ signal, value, max: 60, threshold: 60, crossed: false }] });
  // Run a merged at 20 s, then run b at 40 s and run c at 10 s.
  put('harness/lessons.jsonl', [les('merge-a-W1', 'verify-seconds', 20), les('merge-b-W1', 'verify-seconds', 40), les('merge-c-W1', 'verify-seconds', 10)].join('\n') + '\n');
  const sig = (r) => cli('retro', r, '--tokens', '').out.signals;
  // Retro of b compares with a only (+100%), not with c that came later.
  assert.equal(sig('b').find((s) => s.signal === 'verify-seconds').value, 100);

  // Tokens: run r0 has 2 tokens lessons (1000 then 3000); only its last counts, so r1 at 3000 is +0%, not +50%.
  put('harness/lessons.jsonl', [
    JSON.stringify({ run: 'r0', at: 'x', signals: [{ signal: 'tokens-per-item', value: 1000, threshold: 0, crossed: false }] }),
    JSON.stringify({ run: 'r0', at: 'x', signals: [{ signal: 'tokens-per-item', value: 3000, threshold: 0, crossed: false }] }),
  ].join('\n') + '\n');
  put('.harness/runs/r1/ledger.jsonl', JSON.stringify({ id: 'r1-W1', at: 'x', run: 'r1', item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
  put('tx/agent-a.meta.json', { agentType: 'harness:implementer', workflowPhase: 'items' });
  put('tx/agent-a.jsonl', JSON.stringify({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 0, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0, output_tokens: 0 } } }) + '\n');
  // An accepted tokens-growth proposal citing the grown phase answers the signal.
  put('harness/proposals.json', [{ id: 'tokens-growth.1', status: 'accepted', target: 'harness', change: 'c', evidence: ['phase items'], expected_effect: 'e' }]);
  const g = cli('tokens', 'r1', '--transcripts', join(dir, 'tx')).out.signals.find((s) => s.signal === 'tokens-growth');
  assert.deepEqual([g.value, g.proposed], [0, true]);
  // A rejected tokens-growth proposal citing the grown phase answers it too, as the retro's done() does.
  put('harness/proposals.json', [{ id: 'tokens-growth.1', status: 'rejected', target: 'harness', change: 'c', evidence: ['phase items'], expected_effect: 'e', reason: 'r' }]);
  const rj = cli('tokens', 'r1', '--transcripts', join(dir, 'tx')).out.signals.find((s) => s.signal === 'tokens-growth');
  assert.deepEqual([rj.threshold, rj.proposed], [100, true]);
});

test('a run input with the wrong shape names its file (bad usage, exit 2)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/corrections.json'), JSON.stringify([{ text: 'Gate 1: scope' }]));
  const r = spawnSync(process.execPath, [BIN, 'retro', 'r1', '--tokens', ''], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(lastError(dir, 'r1').error, /corrections\.json must be an array of non-empty strings/);
});

test('S5: a retro that fails removes the retro.json of an earlier session, so summary does not report done', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/retro.json'), JSON.stringify({ status: 'done', signals: [] }));
  writeFileSync(join(dir, '.harness/runs/r1/corrections.json'), JSON.stringify([{ text: 'Gate 1: scope' }]));
  const r = spawnSync(process.execPath, [BIN, 'retro', 'r1', '--tokens', ''], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(existsSync(join(dir, '.harness/runs/r1/retro.json')), false);
  const s = spawnSync(process.execPath, [BIN, 'summary', 'r1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(JSON.parse(s.stdout).summary.split('\n')[0], 'run r1 (full): failed');
});

test('fix-rounds counts transcription items with 3+ fix rounds, and backlog-open counts later specs that left an entry open', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const rec = (run, item, n, at) => JSON.stringify({ id: `${run}-${item}-${n}`, at, run, item, level: 'full', status: 'DONE', findings: [] });
  // Run a1 of spec a: W1 (transcription) has 4 records = 3 fix rounds; W2 (design) has 4 too but does not count.
  put('harness/specs/a/plan.json', { items: [{ id: 'W1', tier: 'transcription' }, { id: 'W2', tier: 'design' }] });
  put('.harness/runs/a1/git.json', { spec: 'harness/a', slug: 'a', base: 'x' });
  put('.harness/runs/a1/ledger.jsonl', [1, 2, 3, 4].flatMap((n) => [rec('a1', 'W1', n, '2026-01-01T00:00:00Z'), rec('a1', 'W2', n, '2026-01-01T00:00:00Z')]).join('\n') + '\n');
  // A minor entry left open by run a1; then runs of 2 other specs (b, c).
  put('harness/memory/minor-0001.json', { id: 'minor-0001', kind: 'minor', status: 'open', text: 't', files: ['x'], evidence: ['e'], origin: { by: 'W1 review', run: 'a1', item: 'W1' } });
  for (const [run, slug, day] of [['b1', 'b', 2], ['c1', 'c', 3]]) {
    put(`.harness/runs/${run}/git.json`, { spec: `harness/${slug}`, slug, base: 'x' });
    put(`.harness/runs/${run}/ledger.jsonl`, rec(run, 'W1', 1, `2026-01-0${day}T00:00:00Z`) + '\n');
  }
  cli('retro', 'c1', '--tokens', '');
  const sig = full(dir, 'c1').signals;
  const fr = sig.find((s) => s.signal === 'fix-rounds');
  assert.deepEqual([fr.value, fr.evidence], [1, ['a1-W1-4']]);
  const bo = sig.find((s) => s.signal === 'backlog-open-minor-0001');
  assert.deepEqual([bo.value, bo.evidence], [2, ['minor-0001']]);
});

test('retro prints no free text and keeps its full result in retro.json (R13, S7)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout), raw: r.stdout }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const text = 'it\'s "quoted" é → fix';
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  put('.harness/runs/r1/ledger.jsonl', JSON.stringify({ id: 'r1-W1', at: '2026-01-01T00:00:00Z', run: 'r1', item: 'W1', level: 'full', status: 'DONE', findings: [] }) + '\n');
  put('.harness/runs/r1/corrections.json', [text]);
  const r = cli('retro', 'r1', '--tokens', '', '--status', 'done', '--error', 'e1');
  assert.equal(r.code, 0, r.raw);
  assert.ok(!r.raw.includes('quoted'));
  assert.deepEqual(Object.keys(r.out).sort(), ['needs_proposer', 'report', 'signals']);
  const allowed = new Set(['signal', 'value', 'threshold', 'crossed', 'proposed']);
  assert.ok(r.out.signals.every((s) => Object.keys(s).every((k) => allowed.has(k))));
  const saved = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/retro.json'), 'utf8'));
  assert.deepEqual(saved.corrections, [text]);
  assert.deepEqual(saved.assumptions, []);
  assert.deepEqual(saved.signals.find((s) => s.signal === 'gate-correction').evidence, [text]);
  assert.deepEqual([saved.status, saved.error], ['done', 'e1']);
  assert.equal(cli('retro', 'r1', '--tokens', '', '--status', 'bogus').code, 2);
});

test('S1: broken-plan evidence names each stop with its why and files, slice counts after', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const deliverable = 'One. Two. Three. Four. Five. Six. Seven.';
  put('harness/specs/a/plan.json', { items: [{ id: 'W2', deliverable, covers: ['R1', 'R2', 'R3', 'R4'], depends_on: ['W0', 'W1'], files: { create: ['a', 'b'], modify: ['c', 'd', 'e'] } }] });
  put('.harness/runs/a1/git.json', { spec: 'harness/a', slug: 'a', base: 'x' });
  const rec = (id, at, item, status, stop) => JSON.stringify({ id, at, run: 'a1', item, level: 'full', status, findings: [], ...(stop && { stop }) });
  put('.harness/runs/a1/ledger.jsonl', [
    rec('a1-W2-1', '2026-01-01T00:00:00Z', 'W2', 'BLOCKED', { class: 'broken_plan', why: 'fence miss', files: ['test/x.test.mjs'] }),
    rec('a1-W2-2', '2026-01-01T00:01:00Z', 'W2', 'DONE'),
    rec('a1-W9-1', '2026-01-01T00:02:00Z', 'W9', 'BLOCKED', { class: 'broken_plan', why: 'needs W8' }),
  ].join('\n') + '\n');
  spawnSync(process.execPath, [BIN, 'retro', 'a1', '--tokens', ''], { cwd: dir, encoding: 'utf8' });
  const s = full(dir, 'a1').signals.find((x) => x.signal === 'broken-plan');
  assert.deepEqual([s.value, s.crossed], [2, true]);
  assert.deepEqual(s.evidence, ['a1-W2-1: fence miss [files: test/x.test.mjs]; covers 4, depends_on 2, files 5, sentences 7', 'a1-W9-1: needs W8']);
});

test('S6: retro prints only the crossed, not-proposed signals and retro.json holds every signal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };
  put('.harness/runs/r1/ledger.jsonl', ['W1', 'W2', 'W3'].map((item, i) => JSON.stringify({ id: `r1-${item}-x`, at: `2026-01-0${i + 1}T00:00:00Z`, run: 'r1', item, level: 'full', status: 'DONE', findings: [finding] })).join('\n') + '\n');
  put('.harness/runs/r1/corrections.json', ['Gate 1: scope']);
  assert.equal(cli('proposal', 'add', JSON.stringify({ pattern: 'finding-P3', target: 'project', change: 'c', evidence: ['r1-W1-x', 'r1-W2-x', 'r1-W3-x'], expected_effect: 'e' })).code, 0);
  const out = cli('retro', 'r1', '--tokens', '').out;
  assert.deepEqual(out.signals, [{ signal: 'gate-correction', value: 1, threshold: 0, crossed: true }]);
  const all = full(dir, 'r1').signals;
  const get = (n) => all.find((s) => s.signal === n);
  assert.deepEqual([get('finding-P3').proposed, get('gate-correction').crossed, get('needs-context').crossed], [true, true, false]);
});

test('S3: evidence split between an accepted and a rejected proposal together covers the crossed pattern', () => {
  const { out, p3 } = decidedState(['W1', 'W2', 'W3', 'W4', 'W5', 'W6'], true);
  assert.deepEqual([p3.value, p3.crossed, p3.proposed], [6, true, true]);
  assert.equal(out.needs_proposer, false);
});

test('S4: the retro flags a merge over the verify budget as verify-slow', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12s4 '));
  mkdirSync(join(dir, 'harness'), { recursive: true });
  const les = (run, signal, value, crossed) => JSON.stringify({ run, at: 'x', signals: [{ signal, value, max: 60, threshold: 60, crossed }] });
  const lines = [les('merge-r0-W1', 'verify-skipped', 99, true), les('merge-r2-W1', 'verify-seconds', 90, true), les('merge-r2-W2', 'verify-seconds', 5, false)];
  writeFileSync(join(dir, 'harness/lessons.jsonl'), lines.join('\n') + '\n');
  spawnSync(process.execPath, [BIN, 'retro', 'r2', '--tokens', ''], { cwd: dir, encoding: 'utf8' });
  const sigs = full(dir, 'r2').signals;
  const v = sigs.find((s) => s.signal === 'verify-slow');
  assert.deepEqual([v.value, v.threshold, v.crossed, v.evidence], [1, 1, true, ['merge-r2-W1']]);
  assert.equal(sigs.some((s) => s.signal === 'verify-skipped-merges'), false);
  assert.ok(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').startsWith(lines.join('\n') + '\n')); // retro appends its own lesson; the seeded lines stay as they were
});

test('S5: the verify patterns ask for a faster suite, never a larger budget', () => {
  const pats = JSON.parse(readFileSync(fileURLToPath(new URL('../baseline/retro-patterns.json', import.meta.url)), 'utf8')).patterns;
  const slow = pats.find((x) => x.id === 'verify-slow'), secs = pats.find((x) => x.id === 'verify-seconds');
  assert.equal(slow.threshold, 1);
  for (const w of ['parallel', 'sleeps', 'network', 'split']) assert.match(slow.proposal, new RegExp(w));
  assert.deepEqual([secs.threshold, secs.floor_seconds], [50, 10]);
  for (const x of [slow, secs]) assert.doesNotMatch(x.proposal, /verify_max_seconds|raise/i);
  assert.equal(pats.some((x) => x.id === 'verify-skipped'), false);
});
