import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S5: harness validate checks the role schema and the id prefix', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s5 '));
  const good = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [{ id: 'W1-r0-1', severity: 'Minor', file: 'a.mjs', line: 1, what: 'x' }], cannot_verify: [], outside_fence: [] };
  const { issues, ...bad } = good;
  writeFileSync(join(dir, 'review-0.json'), JSON.stringify(good));
  mkdirSync(join(dir, 'copy'));
  writeFileSync(join(dir, 'copy', 'review-0.json'), JSON.stringify(bad));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, 'validate', ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, text: r.stdout }; };

  const a = cli('review-0.json', '--prefix', 'W1-r0-');
  assert.equal(a.code, 0);
  const b = cli('review-0.json', '--prefix', 'W1-p0-');
  assert.equal(b.code, 2);
  assert.match(b.text, /W1-r0-1/);
  const c = cli('copy/review-0.json');
  assert.equal(c.code, 2);
  assert.match(c.text, /missing required property issues/);
});
