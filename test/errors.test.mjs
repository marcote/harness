import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const cli = (cwd, ...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };

test('a run command error prints code, command and error_id and lands in errors.jsonl; others print their text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness errors '));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  writeFileSync(join(dir, 'it\'s "é".txt'), 'x');
  const r = cli(dir, 'begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(r.code, 1);
  assert.deepEqual(Object.keys(r.out).sort(), ['code', 'command', 'error_id']);
  const line = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8'));
  assert.deepEqual([line.id, line.command, line.code], [r.out.error_id, 'begin', 'ERROR']);
  assert.match(line.id, /^E-[0-9a-f]{8}$/);
  assert.ok(line.error.includes('it\'s "é".txt'));
  assert.equal(typeof cli(dir, 'memory', 'show', 'bad/id').out.error, 'string');
});
