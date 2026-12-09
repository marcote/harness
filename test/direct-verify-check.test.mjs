// The direct plan's W1 check is commands.verify, and merge runs commands.verify once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync as put, readFileSync as get, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync as exec, spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const DIR = 'harness/specs/s';
// Exits 1 when it gets no file argument, like a runner that needs a test path.
const NEEDS_FILE = 'node -e "process.exit(process.argv[1] ? 0 : 1)"';

// Temp git repo on main with a constitution and an approved spec, ready for harness plan direct.
function fixture(commands) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'harness direct verify ')));
  const g = (cwd, ...a) => exec('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [bin, ...a], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 't@e.com'], ['config', 'user.name', 't']]) g(root, ...a);
  mkdirSync(join(root, DIR), { recursive: true });
  put(join(root, 'harness/constitution.json'), JSON.stringify({ level: 'lite', commands, branching: { trunk: 'main' } }));
  put(join(root, DIR, 'intent.json'), JSON.stringify({ dictation: 'd', rounds: [{ n: 2, questions: [{ id: 'R2.Q1', q: 'Build mode?', answer: 'direct', phase: 'plan' }] }] }));
  put(join(root, DIR, 'spec.json'), JSON.stringify({
    id: 's', goal: { text: 'Do the thing.' }, surfaces: [{ id: 'U1', name: 'cli' }],
    requirements: [{ id: 'R1', text: 'Do a.', priority: 'must' }],
    scenarios: [{ id: 'S1', title: 't', surface: 'U1', given: [], when: 'w', then: ['a'] }],
    decisions: [], outcomes: [], approved: null,
  }));
  assert.equal(cli('approve', 'spec', DIR, '--by', 'R1.Q1').code, 0);
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'init');
  return { root, g, cli, plan: () => JSON.parse(get(join(root, DIR, 'plan.json'), 'utf8')) };
}

test('S1: harness plan direct writes commands.verify as the W1 check', () => {
  const f = fixture({ test: NEEDS_FILE, verify: 'true' });
  assert.equal(f.cli('plan', 'direct', DIR, '--by', 'R2.Q1').code, 0);
  const [w1] = f.plan().items;
  assert.deepEqual(w1.checks, [{ kind: 'command', run: 'true' }]);
  assert.ok(!w1.checks.some((c) => c.run === NEEDS_FILE));
});

test('S2: harness check on a direct W1 passes when commands.test needs a file argument', () => {
  const f = fixture({ test: NEEDS_FILE, verify: 'true' });
  assert.equal(f.cli('plan', 'direct', DIR, '--by', 'R2.Q1').code, 0);
  f.g(f.root, 'add', '-A'); f.g(f.root, 'commit', '-qm', 'plan');
  const planned = f.g(f.root, 'rev-parse', 'HEAD');
  const { worktree } = f.cli('begin', 'r1', 'W1', '--from', 'harness/s').out;
  put(join(worktree, 'a.txt'), 'a\n');
  f.g(worktree, 'add', '-A'); f.g(worktree, 'commit', '-qm', 'W1');
  const r = f.cli('check', 'r1', 'W1', '--base', planned);
  assert.equal(r.code, 0, JSON.stringify(r.out));
  const evidence = JSON.parse(get(join(f.root, '.harness/runs/r1/W1.check.json'), 'utf8'));
  assert.deepEqual(evidence.checks, [{ run: 'true', exit: 0 }]);
});

test('S3: harness merge runs an item check equal to commands.verify once and writes its verify-seconds lesson', () => {
  const count = join(realpathSync(mkdtempSync(join(tmpdir(), 'harness verify count '))), 'count');
  const verify = `echo x >> '${count}'`;
  const f = fixture({ test: 'true', verify });
  assert.equal(f.cli('plan', 'direct', DIR, '--by', 'R2.Q1').code, 0);
  f.g(f.root, 'add', '-A'); f.g(f.root, 'commit', '-qm', 'plan');
  const { worktree } = f.cli('begin', 'r1', 'W1', '--from', 'harness/s').out;
  put(join(worktree, 'a.txt'), 'a\n');
  f.g(worktree, 'add', '-A'); f.g(worktree, 'commit', '-qm', 'W1');
  put(join(f.root, '.harness/runs/r1/W1.check.json'), JSON.stringify({ head: f.g(worktree, 'rev-parse', 'HEAD') }));
  const m = f.cli('merge', 'r1', 'W1');
  assert.equal(m.code, 0, JSON.stringify(m.out));
  assert.equal(get(count, 'utf8'), 'x\n');
  assert.deepEqual(m.out.checks, [{ run: verify, exit: 0 }]);
  const lessons = get(join(f.root, 'harness/lessons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lessons.find((l) => l.run === 'merge-r1-W1').signals[0].signal, 'verify-seconds');
});

test('S4: the README says commands.verify must be green on the trunk and is the direct W1 check', () => {
  const readme = get(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /`commands\.verify`[^.]*green on the trunk before a run/);
  assert.match(readme, /direct[^.]*W1 check is `commands\.verify`/);
});
