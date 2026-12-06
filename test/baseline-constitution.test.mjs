import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const BASE = JSON.parse(readFileSync(new URL('../baseline/constitution.json', import.meta.url), 'utf8'));

// S3: the baseline has no test ratio principle, keeps the tests keys, and lints clean once onboard fills its commands.
test('S3: the baseline constitution has no test ratio principle, keeps the tests keys and lints clean once onboard fills its commands', () => {
  // then 0: no principle rule names tests.max_test_ratio.
  assert.ok(BASE.principles.every((p) => !/max_test_ratio/.test(`${p.rule} ${p.check}`)));

  // then 1: tests keeps the three keys the retro measures.
  assert.equal(typeof BASE.tests.max_test_ratio, 'number');
  assert.equal(typeof BASE.tests.test_floor, 'number');
  assert.equal(typeof BASE.tests.lines_per_planned_test, 'number');

  // then 2: the real lint passes on a copy with commands filled as harness onboard apply fills them.
  const dir = mkdtempSync(join(tmpdir(), 'harness s3 '));
  const copy = { ...BASE, commands: { ...BASE.commands, test: 'npm test', verify: 'npm test' } };
  const file = join(dir, 'constitution.json');
  writeFileSync(file, JSON.stringify(copy));
  const r = spawnSync(process.execPath, [BIN, 'lint', 'constitution', file], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).ok, true);
});
