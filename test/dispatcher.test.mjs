import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

// The real CLI in a throwaway project root.
const real = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const lib = new URL('../lib/cmd/args-check.mjs', import.meta.url);
const rec = ['record', 'r1', 'W5', '--level', 'lite', '--status', 'DONE', '--impl', 'impl-0-1.json'];
// A project whose W5 implementer file carries 1 concern, so record writes 1 memory entry.
const project = () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fp-'));
  mkdirSync(join(cwd, '.harness/runs/r1/W5'), { recursive: true });
  writeFileSync(join(cwd, '.harness/runs/r1/W5/impl-0-1.json'), JSON.stringify({ status: 'DONE', concerns: ['c'], skipped: [] }));
  return cwd;
};
const realCli = (cwd, ...a) => {
  const r = spawnSync(process.execPath, [real, ...a], { encoding: 'utf8', cwd });
  return { status: r.status, json: JSON.parse(r.stdout) };
};
const fpOf = async (...a) => { const { canon, fnv } = await import(lib); return fnv(canon(a.length === 1 && typeof a[0] === 'object' ? a[0] : a)); };

test('the real CLI refuses harness record r1 W5 whose --fp was computed for one more flag: code TRANSCRIPTION, exit 2, no ledger and no memory entry', async () => {
  const cwd = project();
  const fp = await fpOf(...rec, '--fixed', 'x');
  const r = realCli(cwd, ...rec, '--fp', fp);
  assert.equal(r.status, 0);
  assert.equal(r.json.exit, 2);
  assert.equal(r.json.code, 'TRANSCRIPTION');
  assert.equal(existsSync(join(cwd, '.harness/runs/r1/ledger.jsonl')), false);
  assert.equal(existsSync(join(cwd, 'harness/memory')), false);
});

test('the real CLI runs harness record r1 W5 with a matching --fp: exit 0, its ledger and memory result, and fp equal to the sent value', async () => {
  const cwd = project();
  const fp = await fpOf(...rec);
  const r = realCli(cwd, ...rec, '--fp', fp);
  assert.equal(r.status, 0);
  assert.equal(r.json.exit, 0);
  assert.equal(r.json.fp, fp);
  assert.match(r.json.ledger, /^r1-W5-/);
  assert.equal(r.json.memory.length, 1);
  assert.equal(existsSync(join(cwd, '.harness/runs/r1/ledger.jsonl')), true);
});

// R5: an unknown command with a matching --fp still echoes fp, so the workflow reports the real error, not "printed no fp".
test('the real CLI answers an unknown command sent with a matching --fp with its error and the fp', async () => {
  const fp = await fpOf('nope', 'x');
  const r = realCli(project(), 'nope', 'x', '--fp', fp);
  assert.equal(r.status, 0);
  const { ofp, ...body } = r.json;
  assert.deepEqual(body, { error: 'unknown command: nope', fp, exit: 2 });
  assert.equal(ofp, await fpOf(body));
});

// The return path: the runner copies stdout back, so the CLI signs it (ofp) and prints it copy-safe, like the arguments.
test('with --fp the real CLI prints copy-safe ASCII signed with ofp, the fingerprint of the rest of the output', async () => {
  const cwd = project();
  // A bad --error ref is a usage error; since W2 it prints an error ref, so the odd text must not reach stdout raw.
  const odd = [...rec, '--error', "it's é — → 😀 `$HOME`!"];
  const fp = await fpOf(...odd);
  const r = spawnSync(process.execPath, [real, ...odd, '--fp', fp], { encoding: 'utf8', cwd });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^[ -&(-_a-~]*\n$/);
  assert.doesNotMatch(r.stdout, /[`$!]/);
  const { ofp, ...body } = JSON.parse(r.stdout);
  assert.equal(body.fp, fp);
  assert.equal(body.exit, 2);
  assert.equal(ofp, await fpOf(body));
});

// R7: an @file argument is no longer resolved; it reaches the command as typed.
test('harness memory show @.harness/tmp/<hash>.json exits 2 with invalid memory id, with and without a matching --fp', async () => {
  const cwd = project();
  mkdirSync(join(cwd, '.harness/tmp'), { recursive: true });
  const arg = '@.harness/tmp/abc123.json';
  writeFileSync(join(cwd, '.harness/tmp/abc123.json'), '{}');
  const plain = realCli(cwd, 'memory', 'show', arg);
  assert.equal(plain.status, 2);
  assert.equal(plain.json.error, `invalid memory id: ${arg}`);
  const signed = realCli(cwd, 'memory', 'show', arg, '--fp', await fpOf('memory', 'show', arg));
  assert.equal(signed.status, 0);
  assert.equal(signed.json.exit, 2);
  assert.equal(signed.json.error, `invalid memory id: ${arg}`);
});
