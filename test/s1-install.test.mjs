import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync, accessSync, constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const frontmatter = (p) => read(p).match(/^---\n([\s\S]*?)\n---/)[1];
// ponytail: flat snapshot of path -> content; ceiling is small fixture trees, upgrade to hashing for big ones.
const snap = (d, o = {}) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); e.isDirectory() ? snap(f, o) : (o[f] = readFileSync(f, 'utf8')); } return o; };

test('the plugin installs beside the current stack with no hooks, no settings and no Skill tool', () => {
  // Fixture: the four other plugins plus user settings.
  const home = mkdtempSync(join(tmpdir(), 'harness s1 '));
  for (const p of ['superpowers', 'mattpocock-skills', 'gsd', 'ponytail']) {
    mkdirSync(join(home, 'plugins', p, 'skills'), { recursive: true });
    writeFileSync(join(home, 'plugins', p, 'skills', 'SKILL.md'), `---\nname: ${p}\n---\n`);
  }
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ enabledPlugins: { 'superpowers@x': true } }));
  const before = snap(home);

  // Install = the plugin dir is added beside them; the manifest names it and the bare shim runs without touching them.
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  assert.equal(manifest.name, 'harness');
  accessSync(join(ROOT, 'bin/harness'), constants.X_OK);
  const r = spawnSync(join(ROOT, 'bin/harness'), ['nope'], { cwd: home, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(JSON.parse(r.stdout).error, /unknown command/);
  // 0: other plugins and user settings unchanged; the plugin ships no hooks or settings.
  assert.deepEqual(snap(home), before);
  assert.ok(!existsSync(join(ROOT, 'hooks')));
  assert.ok(!existsSync(join(ROOT, 'settings.json')) && !existsSync(join(ROOT, '.claude/settings.json')));

  // 1: no harness skill description reaches the model.
  const skills = readdirSync(join(ROOT, 'skills')).filter((d) => statSync(join(ROOT, 'skills', d)).isDirectory());
  assert.ok(skills.length >= 4);
  for (const s of skills) assert.match(frontmatter(`skills/${s}/SKILL.md`), /^disable-model-invocation: true$/m, s);

  // 2: no workflow agent type has the Skill tool.
  const agents = readdirSync(join(ROOT, 'agents')).filter((f) => f.endsWith('.md'));
  assert.ok(agents.length >= 10);
  for (const a of agents) {
    const tools = frontmatter(`agents/${a}`).match(/^tools:\s*(.*)$/m);
    assert.ok(tools, `${a} lists tools`);
    assert.ok(!tools[1].split(/[,\s]+/).includes('Skill'), a);
  }

  // 3: workflows start only harness:* agents, so no other plugin's skills load.
  // Live check run 2026-10-10 (claude --plugin-dir . -p, stream-json init): the session registered every
  // agents/<role>.md as harness:<role>. The static check below pins each workflow agentType to such a file.
  // ponytail: the live check is opt-in (HARNESS_LIVE=1) since it needs the claude CLI and an API call;
  // ceiling: a runtime naming change goes unseen in plain npm test. Upgrade: run it in CI with credentials.
  const roles = new Set(agents.map((a) => `harness:${a.replace(/\.md$/, '')}`));
  if (process.env.HARNESS_LIVE) {
    const live = spawnSync('claude', ['--plugin-dir', ROOT, '-p', 'Reply OK', '--output-format', 'stream-json', '--verbose', '--max-turns', '1'], { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const init = live.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.subtype === 'init');
    for (const r of roles) assert.ok(init.agents.includes(r), `live session registers ${r}`);
  }
  for (const w of readdirSync(join(ROOT, 'workflows'))) {
    const src = read(`workflows/${w}`);
    for (const m of src.matchAll(/agentType:\s*['"`]([^'"`$]*)/g)) {
      assert.match(m[1], /^harness:/, w);
      if (!m[1].endsWith(':')) assert.ok(roles.has(m[1]), `${w}: ${m[1]} names an agents/*.md role`);
    }
    assert.doesNotMatch(src, /\bSkill\b/, w);
  }
});
