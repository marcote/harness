import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
// Built by join so this file's own added lines carry no debt marker.
const tag = ['ponytail', ':'].join('');
const OLD = 'naive loop';
const idOf = (text) => `debt-${createHash('sha256').update(`lib.mjs\0${text}`).digest('hex').slice(0, 8)}`;
const code = (...lines) => lines.join('\n') + '\n';
const base = code(`// ${tag} ${OLD}`, 'export const a = 1;', 'export const b = 2;');

// Base holds lib.mjs with a comment and its open debt entry; the item rewrites lib.mjs.
// after null deletes lib.mjs; opts.before and opts.old replace the base content and the open entry's text.
function checked(after, { before = base, old: OLD_TEXT = OLD } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check-debt-'));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const run = (...a) => spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' });
  g(root, 'init', '-q', '-b', 'main');
  for (const kv of ['user.email=t@example.com', 'user.name=t']) g(root, 'config', ...kv.split('='));
  mkdirSync(join(root, 'harness/specs/s'), { recursive: true });
  mkdirSync(join(root, 'harness/memory'));
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'node', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(root, 'lib.mjs'), before);
  writeFileSync(join(root, 'harness/memory', `${idOf(OLD_TEXT)}.json`), JSON.stringify({
    id: idOf(OLD_TEXT), kind: 'debt', text: OLD_TEXT, add_when: OLD_TEXT, files: ['lib.mjs'], evidence: ['lib.mjs:1'], origin: { by: 'harness check' }, status: 'open',
  }));
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'init');
  const head0 = g(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'harness/specs/s/plan.json'), JSON.stringify({ base: head0, items: [
    { id: 'W1', files: { create: [], modify: ['lib.mjs'] }, tests: [], checks: [{ kind: 'command', run: 'true' }] },
  ] }));
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'plan');
  const wt = JSON.parse(run('begin', 'r1', 'W1', '--from', 'harness/s').stdout).worktree;
  if (after === null) rmSync(join(wt, 'lib.mjs'));
  else writeFileSync(join(wt, 'lib.mjs'), after);
  g(wt, 'add', '-A'); g(wt, 'commit', '-qm', 'W1');
  const out = run('check', 'r1', 'W1', '--base', head0);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  const evidence = JSON.parse(readFileSync(join(root, '.harness/runs/r1/W1.check.json'), 'utf8'));
  const entry = (id) => JSON.parse(readFileSync(join(root, 'harness/memory', `${id}.json`), 'utf8'));
  return { evidence, stdout: JSON.parse(out.stdout), entry, head: evidence.head };
}

test('S1: a reworded ponytail comment closes the old debt entry and opens one for the new text', () => {
  const r = checked(code(`// ${tag} indexed loop`, 'export const a = 1;', 'export const b = 2;'));
  const old = r.entry(idOf(OLD));
  assert.equal(old.status, 'done');
  assert.match(old.reason, new RegExp(`^harness check r1 W1 at ${r.head}: the item diff removes this ponytail comment$`));
  assert.equal(r.entry(idOf('indexed loop')).status, 'open');
  for (const j of [r.evidence, r.stdout]) {
    assert.deepEqual(j.debt_closed, [idOf(OLD)]);
    assert.deepEqual(j.debt, [idOf('indexed loop')]);
  }
});

test('S2: a moved ponytail comment keeps its debt entry open', () => {
  const r = checked(code('export const a = 1;', `// ${tag} ${OLD}`, 'export const b = 2;'));
  assert.equal(r.entry(idOf(OLD)).status, 'open');
  assert.deepEqual(r.evidence.debt_closed, []);
});

test('S3: a deleted ponytail comment closes its debt entry', () => {
  const r = checked(code('export const a = 1;', 'export const b = 2;'));
  assert.equal(r.entry(idOf(OLD)).status, 'done');
  assert.deepEqual(r.evidence.debt_closed, [idOf(OLD)]);
});

test('a removed content line that starts with -- is not a file header', () => {
  const r = checked(code('export const a = 1;'), { before: code(`-- ${tag} sql loop`, 'export const a = 1;'), old: 'sql loop' });
  assert.equal(r.entry(idOf('sql loop')).status, 'done');
  assert.deepEqual(r.evidence.debt_closed, [idOf('sql loop')]);
});

test('a deleted file closes the entry hashed with its old path', () => {
  const r = checked(null);
  assert.equal(r.entry(idOf(OLD)).status, 'done');
  assert.deepEqual(r.evidence.debt_closed, [idOf(OLD)]);
});

// With -U0 git prints a hunk's removed lines before its added ones, so an added comment line can follow a removed
// ponytail comment but never the other way round: this is the order the sign check guards.
test('an added comment line never joins the removed ponytail comment above it', () => {
  const r = checked(code('// extra words', 'export const a = 1;', 'export const b = 2;'));
  assert.equal(r.entry(idOf(OLD)).status, 'done');
  assert.deepEqual(r.evidence.debt_closed, [idOf(OLD)]);
  assert.deepEqual(r.evidence.debt, []);
});

// Ablation judge, probe G: a removed '-- ' line, an added '++ ' line and the next hunk looked like a file header.
test('a removed -- line and an added ++ line before the next hunk are content, not a file header', () => {
  const before = code(`-- ${tag} sql old`, 'a', 'b', 'c', 'd');
  const r = checked(code('++ plus', 'a', 'b', 'c', 'X'), { before, old: 'sql old' });
  assert.equal(r.entry(idOf('sql old')).status, 'done');
  assert.deepEqual(r.evidence.debt_closed, [idOf('sql old')]);
});
