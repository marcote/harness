import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Real dispatcher copied beside throwaway commands, so it loads them by name.
const dir = mkdtempSync(join(tmpdir(), 'disp-'));
mkdirSync(join(dir, 'bin')); mkdirSync(join(dir, 'lib/cmd'), { recursive: true });
copyFileSync(new URL('../bin/harness.mjs', import.meta.url), join(dir, 'bin/harness.mjs'));
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
writeFileSync(join(dir, 'lib/cmd/usage.mjs'),
  "export const run = () => { throw Object.assign(new Error('bad'), { exit: 2, code: 'USAGE', data: { a: 1 } }); };");
writeFileSync(join(dir, 'lib/cmd/plain.mjs'), "export const run = () => { throw new Error('boom'); };");
const cli = (c) => {
  const r = spawnSync(process.execPath, [join(dir, 'bin/harness.mjs'), c], { encoding: 'utf8' });
  return { status: r.status, json: JSON.parse(r.stdout) };
};

test('a command that throws with exit 2 makes the CLI exit 2; one without exit makes it exit 1', () => {
  const a = cli('usage');
  assert.equal(a.status, 2);
  assert.deepEqual(a.json, { error: 'bad', code: 'USAGE', data: { a: 1 } });
  const b = cli('plain');
  assert.equal(b.status, 1);
  assert.deepEqual(b.json, { error: 'boom' });
});
