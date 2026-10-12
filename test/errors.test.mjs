import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('an error of a command that names a run prints code, command and error_id and lands in errors.jsonl; others print their text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness errors '));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'it\'s "é".txt'), 'x');
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  const r = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(r.code, 1);
  assert.deepEqual(Object.keys(r.out).sort(), ['code', 'command', 'error_id']);
  assert.deepEqual([r.out.code, r.out.command, /^E-[0-9a-f]{8}$/.test(r.out.error_id)], ['ERROR', 'begin', true]);
  const line = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8').trim());
  assert.equal(line.id, r.out.error_id);
  assert.equal(line.command, 'begin');
  assert.match(line.error, /dirty tree/);
  assert.ok(line.error.includes('it\'s "é".txt'));
  const m = cli('memory', 'show', 'bad/id');
  assert.equal(typeof m.out.error, 'string');
  assert.equal(m.out.error_id, undefined);
});
