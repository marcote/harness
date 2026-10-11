import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintSpec } from '../lib/lint-spec.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('a new spec sees past decisions and fresh facts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s15 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return JSON.parse(r.stdout); };
  const put = (p, o) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), JSON.stringify(o)); };
  put('src/x', {}); writeFileSync(join(dir, 'src/db.ts'), 'export const db = "pg";\n');
  const blob = execFileSync('git', ['hash-object', 'src/db.ts'], { cwd: dir, encoding: 'utf8' }).trim();

  // Spec A: decision D2 (use Postgres) tied to src/db.ts through its fact; explorer fact F9 stored in the run.
  put('harness/specs/a/spec.json', {
    id: 'a', facts: [{ id: 'F1', claim: 'db module', file: 'src/db.ts' }],
    decisions: [{ id: 'D2', text: 'Use Postgres.', source: { fact: 'F1' } }], requirements: [], approved: null,
  });
  const a = cli('approve', 'spec', 'harness/specs/a', '--by', 'R1.Q1');
  put('harness/memory/fact-f9.json', { id: 'fact-f9', kind: 'fact', status: 'open', text: 'db.ts exports db.', evidence: ['read'], files: ['src/db.ts'], blob, origin: { by: 'explorer', spec: 'a' } });

  // then[0], then[1]: round 1 sees D2 and F9 for src/db.ts.
  const m = cli('memory', 'match', 'src/db.ts');
  assert.deepEqual(m.decisions.map((e) => e.id), a.decisions);
  assert.deepEqual(m.facts.map((e) => e.id), ['fact-f9']);
  // then[3]: the entry points to spec A and D2 and holds no text copy.
  assert.deepEqual(m.decisions[0].spec, { id: 'a', ref: 'D2' });
  assert.equal(m.decisions[0].text, undefined);
  assert.equal(cli('memory', 'show', a.decisions[0]).dictation, 'Use Postgres.');

  // A stale blob drops the fact.
  writeFileSync(join(dir, 'src/db.ts'), 'changed\n');
  assert.deepEqual(cli('memory', 'match', 'src/db.ts').facts, []);

  // then[2]: spec B contradicts D2; gate 1 marks D2 superseded.
  put('harness/specs/b/spec.json', {
    id: 'b', facts: [], requirements: [], approved: null,
    decisions: [{ id: 'D2', text: 'Use SQLite.', source: { quote: 'q' }, supersedes: ['a:D2'] }],
  });
  // R130 reachable from a lint-valid spec: lint raises nothing on the supersedes pointer.
  const lb = lintSpec(join(dir, 'harness/specs/b')).failures;
  assert.ok(lb.every((f) => typeof f.pointer === 'string'), JSON.stringify(lb)); // every failure has a pointer, so the filter below means something
  assert.deepEqual(lb.filter((f) => f.pointer.includes('supersedes')), []);
  const b = cli('approve', 'spec', 'harness/specs/b', '--by', 'R1.Q1');
  assert.deepEqual(b.superseded, a.decisions);
  assert.deepEqual(cli('memory', 'match', 'src/db.ts').decisions, []);

  // A decision that names itself fails lint and refuses gate 1; an unresolved ref refuses gate 1 and writes nothing.
  const refuse = (slug, n) => {
    const r = spawnSync(process.execPath, [BIN, 'approve', 'spec', `harness/specs/${slug}`, '--by', 'R1.Q1'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const o = JSON.parse(r.stdout);
    assert.equal(o.code, 'SUPERSEDES');
    assert.equal(o.data[0].candidates.length, n);
  };
  const spec = (slug, sup) => put(`harness/specs/${slug}/spec.json`, { id: slug, facts: [], requirements: [], approved: null, decisions: [{ id: 'D9', text: 'x', source: { quote: 'q' }, ...(sup && { supersedes: [sup] }) }] });
  spec('c', 'D9');
  assert.ok(lintSpec(join(dir, 'harness/specs/c')).failures.some((f) => f.pointer === '/decisions/0/supersedes/0' && /supersedes itself/.test(f.message)));
  refuse('c', 0);
  spec('g', 'zz:D9'); refuse('g', 0);
  spec('e'); spec('f'); cli('approve', 'spec', 'harness/specs/e', '--by', 'R1.Q1'); cli('approve', 'spec', 'harness/specs/f', '--by', 'R1.Q1');
  // A cross-spec ref <spec>:<Dn> picks exactly 1 of the 2 active D9 entries.
  put('harness/specs/h/spec.json', { id: 'h', facts: [], requirements: [], approved: null, decisions: [{ id: 'D1', text: 'y', source: { quote: 'q' }, supersedes: ['e:D9'] }] });
  const h = cli('approve', 'spec', 'harness/specs/h', '--by', 'R1.Q1');
  assert.equal(h.superseded.length, 1);
  assert.equal(JSON.parse(readFileSync(join(dir, 'harness/memory', `${h.superseded[0]}.json`), 'utf8')).spec.id, 'e');
  assert.equal(JSON.parse(readFileSync(join(dir, 'harness/specs/g/spec.json'), 'utf8')).approved, null);
});
