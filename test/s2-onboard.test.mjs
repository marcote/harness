import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validate } from '../lib/validate.mjs';
import { lintConstitution } from '../lib/lint-constitution.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));
const SCHEMA = JSON.parse(readFileSync(new URL('../schemas/constitution.schema.json', import.meta.url), 'utf8'));

test('onboard an existing repo without overwriting its CLAUDE.md or settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s2 '));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', typecheck: 'tsc --noEmit' } }));
  writeFileSync(join(dir, 'CLAUDE.md'), '# Mine\nkeep this\n');
  mkdirSync(join(dir, '.claude'));
  const prior = { permissions: { allow: ['Bash(ls)'], deny: ['Bash(rm:*)'] }, enabledPlugins: { 'other@x': true }, env: { A: '1' } };
  writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify(prior));

  const d = cli('onboard', 'detect');
  assert.equal(d.code, 0);
  assert.deepEqual(d.out.plugins, ['other@x']);
  writeFileSync(join(dir, 'answers.json'), JSON.stringify(d.out.recommended));
  const r = cli('onboard', 'apply', 'answers.json');
  assert.equal(r.code, 0, JSON.stringify(r.out));

  const c = JSON.parse(readFileSync(join(dir, 'harness/constitution.json'), 'utf8'));
  assert.deepEqual(validate(SCHEMA, c), []);                       // 0
  assert.equal(c.commands.test, 'npm test');                       // 1
  assert.ok(c.principles.length && c.principles.every((p) => p.enforced_by)); // 2
  assert.ok(readFileSync(join(dir, 'harness/CLAUDE.md'), 'utf8').trimEnd().split('\n').length <= 30); // 3
  const s = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  const cmds = Object.values(c.commands).flatMap((v) => v.split('&&').map((x) => `Bash(${x.trim()})`));
  // 4. J9: plus edits under .harness/ and the git commands a run needs, so a run never waits on a permission prompt.
  assert.deepEqual(s.permissions.allow.filter((x) => x !== 'Bash(ls)' && !cmds.includes(x)), ['Bash(harness:*)', 'Edit(./.harness/**)', 'Edit(./harness/specs/**)', 'Edit(./harness/glossary.json)',
    'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git diff:*)', 'Bash(git show:*)', 'Bash(git log:*)', 'Bash(git status:*)', 'Bash(git worktree:*)', 'Bash(git merge:*)', 'Bash(git hash-object:*)']);
  assert.equal(typeof c.worktree.setup, 'string');                 // 5
  assert.equal(c.run.max_parallel, 4);
  assert.equal(c.branching.trunk, 'main');                         // 6
  assert.equal(readFileSync(join(dir, '.harness/.gitignore'), 'utf8'), '*\n'); // git status ignores .harness/
  const md = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');         // 7
  assert.equal(md, '# Mine\nkeep this\n@harness/CLAUDE.md\n');
  assert.equal(s.permissions.allow[0], 'Bash(ls)');                // 8
  assert.deepEqual(s.permissions.deny, prior.permissions.deny);
  assert.deepEqual(s.enabledPlugins, prior.enabledPlugins);
  assert.deepEqual(s.env, prior.env);

  assert.equal(lintConstitution(c, { root: dir }).ok, true);       // 9
  // then 10: the baseline has the shared-format principle, enforced by lint with check P12.
  const base = JSON.parse(readFileSync(new URL('../baseline/constitution.json', import.meta.url), 'utf8'));
  assert.ok(base.principles.some((p) => /JSON Schema/.test(p.rule) && p.enforced_by === 'lint' && p.check === 'P12'));
  assert.ok(c.principles.some((p) => p.enforced_by === 'lint' && p.check === 'P12'));
  c.principles[0] = { ...c.principles[0], enforced_by: 'verify', check: 'commands.nope' };
  writeFileSync(join(dir, 'bad.json'), JSON.stringify(c));
  const l = cli('lint', 'constitution', 'bad.json');
  assert.equal(l.code, 1);
  assert.equal(l.out.failures[0].rule, 'C1');
});

test('onboard disables only listed plugins and keeps an enabled existing entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s2 '));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  mkdirSync(join(dir, '.claude'));
  writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'keep@x': true, 'off@x': false } }));
  const rec = cli('onboard', 'detect').out.recommended;
  writeFileSync(join(dir, 'answers.json'), JSON.stringify({ ...rec, disable_plugins: ['new@x', 'keep@x', 'off@x'] }));
  const r = cli('onboard', 'apply', 'answers.json');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const s = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(s.enabledPlugins, { 'keep@x': true, 'off@x': false, 'new@x': false });
  assert.deepEqual(r.out.plugins_kept_enabled, ['keep@x']);
});

// Smoke 3: a repo onboarded by an older harness never got the allow rules a newer one adds, and its run stopped on prompts.
test('onboard sync adds only the missing allow rules to an onboarded repo and keeps the rest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s2 '));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  assert.equal(cli('onboard', 'sync').code, 2); // not onboarded: nothing to sync
  mkdirSync(join(dir, 'harness'));
  mkdirSync(join(dir, '.claude'));
  const c = { level: 'full', commands: { test: 'npm test' } };
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify(c));
  const old = { permissions: { allow: ['Bash(ls)', 'Bash(npm test)', 'Bash(harness:*)', 'Edit(./.harness/**)'], deny: ['Bash(rm:*)'] }, env: { A: '1' } };
  writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify(old));
  const r = cli('onboard', 'sync');
  assert.equal(r.code, 0, JSON.stringify(r.out));
  assert.deepEqual(r.out.allow_added, ['Edit(./harness/specs/**)', 'Edit(./harness/glossary.json)', ...['add', 'commit', 'diff', 'show', 'log', 'status', 'worktree', 'merge', 'hash-object'].map((x) => `Bash(git ${x}:*)`)]);
  const s = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(s.permissions.allow, [...old.permissions.allow, ...r.out.allow_added]);
  assert.deepEqual([s.permissions.deny, s.env], [old.permissions.deny, old.env]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'harness/constitution.json'), 'utf8')), c);
  // A second sync has nothing to add and writes nothing.
  assert.deepEqual(cli('onboard', 'sync').out, { ok: true, wrote: [], allow_added: [] });
});

test('the generated harness/CLAUDE.md stays within 30 lines with many principles (R11)', async () => {
  const { claudeMd } = await import('../lib/cmd/onboard.mjs');
  const principles = Array.from({ length: 30 }, (_, i) => ({ id: `P${i + 1}`, enforced_by: 'review', rule: `Rule ${i + 1}.` }));
  const md = claudeMd({ level: 'full', branching: { trunk: 'main' }, commands: { test: 'npm test', verify: 'npm test' }, principles });
  assert.ok(md.trimEnd().split('\n').length <= 30, md);
  assert.match(md, /P1, P2, .*P30: see harness\/constitution.json/);
});

test('a constitution check is a commands.<key> or a path inside the repo', async () => {
  const { lintConstitution } = await import('../lib/lint-constitution.mjs');
  const base = { commands: { test: 'npm test', build: 'npm run build' }, principles: [] };
  const check = (c) => lintConstitution({ ...base, principles: [{ id: 'P1', check: c }] }, { root: process.cwd() }).ok;
  assert.equal(check('commands.test'), true);
  assert.equal(check('build'), false); // a bare command key is not a check
  assert.equal(check('package.json'), true);
  assert.equal(check('/etc/hosts'), false); // exists, but outside the repo
  assert.equal(check('../../../../etc/hosts'), false);
});

test('a constitution file outside harness/ resolves check paths from its repo root', async () => {
  const { lintConstitution } = await import('../lib/lint-constitution.mjs');
  const repo = mkdtempSync(join(tmpdir(), 'harness c1 '));
  spawnSync('git', ['init', '-q'], { cwd: repo });
  mkdirSync(join(repo, 'test'), { recursive: true });
  writeFileSync(join(repo, 'test/a.test.mjs'), '');
  mkdirSync(join(repo, 'config/team'), { recursive: true });
  const file = join(repo, 'config/team/constitution.json');
  writeFileSync(file, JSON.stringify({ commands: {}, principles: [{ id: 'P1', check: 'test/a.test.mjs' }] }));
  assert.deepEqual(lintConstitution(file).failures, []);
});
