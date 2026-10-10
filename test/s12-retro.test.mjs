import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = fileURLToPath(new URL('../baseline/constitution.json', import.meta.url));

test('a repeated principle finding becomes a pending proposal with evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s12 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), typeof o === 'string' ? o : JSON.stringify(o)); };
  const finding = { severity: 'Important', text: 'P3 output not one object', principle: 'P3' };

  // given: P3 findings in 3 items, 1 correction at gate 1, a spec with 2 assumptions, A2 seen.
  const recs = ['W1', 'W2', 'W3'].map((item, i) => ({ id: `r1-${item}-x`, at: `2026-01-0${i + 1}T00:00:00Z`, run: 'r1', item, level: 'full', status: 'DONE', findings: [finding] }));
  put('.harness/runs/r1/ledger.jsonl', recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  put('.harness/runs/r1/corrections.json', ['Gate 1: spec language']);
  put('.harness/runs/r1/assumptions-seen.json', { A2: ['commit by a second author'] });
  put('harness/specs/s/spec.json', { assumptions: [{ id: 'A1', text: 't', risk: 'r', signal: 's' }, { id: 'A2', text: 't', risk: 'r', signal: 's' }, { id: 'A3', text: 't', risk: 'r', signal: 's' }] });
  put('harness/constitution.json', readFileSync(BASE, 'utf8'));
  const ids = recs.map((r) => r.id);

  // when: the retro phase runs.
  const retro = cli('retro', 'r1', '--tokens', '{"implement":3000,"review":900}');
  assert.equal(retro.code, 0, JSON.stringify(retro.out));
  const p3 = retro.out.signals.find((s) => s.signal === 'finding-P3');
  assert.deepEqual([p3.value, p3.threshold, p3.crossed, p3.evidence], [3, 3, true, ids]);
  assert.equal(retro.out.needs_proposer, true);
  assert.deepEqual(retro.out.corrections, ['Gate 1: spec language']);
  const lesson = JSON.parse(readFileSync(join(dir, 'harness/lessons.jsonl'), 'utf8').trim());
  assert.deepEqual(lesson.budget, { implement: 3000, review: 900 }); // R146

  // then[4]: each assumption is held, broken or unseen.
  assert.deepEqual(retro.out.assumptions.map((a) => [a.id, a.status]), [['A1', 'held'], ['A2', 'broken'], ['A3', 'held']]);
  assert.equal(cli('retro', 'empty', '--tokens', '{}').out.assumptions[0].status, 'unseen');

  // then[0], then[1]: 1 pending proposal for P3 citing the 3 ledger ids.
  const added = cli('proposal', 'add', JSON.stringify({
    pattern: 'finding-P3', target: 'project', change: 'set principles.P3.enforced_by = "lint" ; set principles.P3.check = "lint rule L12"',
    evidence: ids, expected_effect: 'P3 breaks fail at lint, not in review.',
  }));
  assert.equal(added.code, 0, JSON.stringify(added.out));
  const props = JSON.parse(readFileSync(join(dir, 'harness/proposals.json'), 'utf8'));
  assert.equal(props.length, 1);
  assert.deepEqual([props[0].status, props[0].evidence], ['pending', ids]);

  // then[2]: the gate correction gets a proposal or a no-lesson verdict (the proposer's output); a pending proposal stops a second proposer run only when no correction remains.
  assert.equal(cli('retro', 'r1', '--tokens', '{}').out.needs_proposer, true);

  // R93: accept patches the constitution and raises its version.
  const acc = cli('proposal', 'accept', 'finding-P3.1');
  assert.equal(acc.code, 0, JSON.stringify(acc.out));
  const c = JSON.parse(readFileSync(join(dir, 'harness/constitution.json'), 'utf8'));
  assert.equal(c.version, 2);
  assert.equal(c.principles.find((x) => x.id === 'P3').enforced_by, 'lint');

  // R94, R95: harness accept writes a dictation; a rejection stores its reason and doubles the threshold.
  cli('proposal', 'add', JSON.stringify({ target: 'harness', change: 'Tighten the reviewer rubric.', evidence: ['x'], expected_effect: 'Fewer refuted findings.' }));
  const h = JSON.parse(readFileSync(join(dir, 'harness/proposals.json'), 'utf8'))[1].id;
  assert.equal(cli('proposal', 'accept', h).code, 0);
  assert.ok(readFileSync(join(dir, `harness/retro/${h}.dictation.json`), 'utf8').includes('Tighten'));
  cli('proposal', 'add', JSON.stringify({ pattern: 'finding-P3', target: 'project', change: 'set level = "lite"', evidence: ids, expected_effect: 'e' }));
  assert.equal(cli('proposal', 'reject', 'finding-P3.2').code, 2); // no reason
  assert.equal(cli('proposal', 'reject', 'finding-P3.2', '--reason', 'review is fine').code, 0);
  const again = cli('retro', 'r1', '--tokens', '{}').out.signals.find((s) => s.signal === 'finding-P3');
  assert.deepEqual([again.threshold, again.crossed], [6, false]);
});
