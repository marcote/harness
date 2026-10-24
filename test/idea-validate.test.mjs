import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S6: harness validate checks researcher and challenger files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s6 '));
  mkdirSync(join(dir, 'copy'));
  const ev = [{ file: 'a.mjs', lines: '1-2' }];
  const research = { assumption: 'R1.Q1', facts: [{ claim: 'x', file: 'a.mjs', lines: '1-2' }], refuted: { why: 'y', evidence: ev } };
  const challenge = (kind) => ({ challenges: [{ kind, challenge: 'c', evidence: ev, question: 'q?', recommended: 'r' }] });
  writeFileSync(join(dir, 'research-R1.Q1.json'), JSON.stringify(research));
  writeFileSync(join(dir, 'challenge-1.json'), JSON.stringify(challenge('cheaper')));
  const { assumption, ...noAssumption } = research;
  writeFileSync(join(dir, 'copy', 'research-R1.Q1.json'), JSON.stringify(noAssumption));
  const { question, ...noQuestion } = challenge('missing').challenges[0];
  writeFileSync(join(dir, 'copy', 'challenge-1.json'), JSON.stringify({ challenges: [noQuestion] }));
  mkdirSync(join(dir, 'other'));
  writeFileSync(join(dir, 'other', 'challenge-1.json'), JSON.stringify(challenge('other')));
  const cli = (f) => { const r = spawnSync(process.execPath, [BIN, 'validate', f], { cwd: dir, encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr }; };

  assert.equal(cli('research-R1.Q1.json').code, 0);
  assert.equal(cli('challenge-1.json').code, 0);
  for (const k of ['assumption', 'principle']) {
    writeFileSync(join(dir, 'challenge-2.json'), JSON.stringify(challenge(k)));
    assert.equal(cli('challenge-2.json').code, 0);
  }
  const a = cli('copy/research-R1.Q1.json');
  assert.equal(a.code, 2);
  assert.match(a.text, /missing required property assumption/);
  const b = cli('copy/challenge-1.json');
  assert.equal(b.code, 2);
  assert.match(b.text, /\/challenges\/0/);
  assert.match(b.text, /question/);
  const c = cli('other/challenge-1.json');
  assert.equal(c.code, 2);
  assert.match(c.text, /\/challenges\/0\/kind/);
});
