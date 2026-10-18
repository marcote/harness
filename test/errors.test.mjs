import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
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
  assert.deepEqual([r.code, Object.keys(r.out).sort()], [1, ['code', 'command', 'error_id']]);
  const line = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8'));
  assert.deepEqual([line.id, line.command, line.code], [r.out.error_id, 'begin', 'ERROR']);
  assert.match(line.id, /^E-[0-9a-f]{8}$/);
  assert.ok(line.error.includes('it\'s "é".txt'));
  assert.equal(typeof cli(dir, 'memory', 'show', 'bad/id').out.error, 'string');
});

test('S1: harness begin .. W1 --from harness/s exits 2 with a usage error and writes no errors.jsonl outside .harness/runs/<run>', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness dots '));
  mkdirSync(join(dir, '.harness/runs'), { recursive: true });
  const r = cli(dir, 'begin', '..', 'W1', '--from', 'harness/s');
  assert.equal(r.code, 2);
  assert.equal(typeof r.out.error, 'string');
  assert.equal(existsSync(join(dir, '.harness/errors.jsonl')), false);
});

test('S7: a failing harness args run x r1 appends its error to .harness/runs/r1/errors.jsonl', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness argsrun '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  const r = cli(dir, 'args', 'run', 'x', 'r1');
  assert.deepEqual(Object.keys(r.out).sort(), ['code', 'command', 'error_id']);
  const line = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), 'utf8'));
  assert.deepEqual([line.id, line.command], [r.out.error_id, 'args']);
});

test('S11: the header comment of bin/harness.mjs says run commands print {code, command, error_id} on a thrown error', () => {
  const head = readFileSync(BIN, 'utf8').split('\n').slice(0, 6).join('\n');
  assert.ok(head.includes('{code, command, error_id}'));
  assert.ok(!head.includes('A thrown error prints {error, code?, data?}'));
});
