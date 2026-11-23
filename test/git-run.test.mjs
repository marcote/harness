import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sh } from '../lib/git-run.mjs';
import { lastError } from './support/last-error.mjs';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('sh() of a command that prints 100 lines of 10 characters returns the last 40 lines; sh() of 1 line of 5000 characters returns its last 2000 characters', () => {
  const lines = sh(`${JSON.stringify(process.execPath)} -e ${JSON.stringify("for(let i=0;i<100;i++)console.log(String(i).padStart(10,'0'))")}`, process.cwd());
  assert.equal(lines.exit, 0);
  assert.equal(lines.output, Array.from({ length: 40 }, (_, i) => String(i + 60).padStart(10, '0')).join('\n'));
  const long = sh(`${JSON.stringify(process.execPath)} -e ${JSON.stringify("process.stdout.write('x'.repeat(5000))")}`, process.cwd());
  assert.equal(long.output, 'x'.repeat(2000));
});

// R3: harness merge needs the head harness check records; these fixtures commit without a check.
function checked(dir, worktree) {
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/W1.check.json'), JSON.stringify({ head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: worktree, encoding: 'utf8' }).trim() }));
}

function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'harness git run ')));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({
    commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' }, worktree: { setup: 'pwd > setup.out' },
  }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [{ kind: 'command', run: 'true' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');
  return { dir, g, cli };
}

test('paths with spaces, concurrent merge lock, and dirty tree refusal', async (t) => {
  await t.test('paths with spaces reach git and worktree.setup as argv and cwd', () => {
    const { dir, g, cli } = fixture();
    const { code, out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(code, 0, JSON.stringify(out));
    assert.equal(out.branch, 'harness-wt/s-W1');
    assert.equal(out.worktree, join(dir, '.harness/wt/s-W1'));
    assert.equal(out.base, g(dir, 'rev-parse', 'main'));
    assert.match(readFileSync(join(out.worktree, 'setup.out'), 'utf8'), /harness git run .*\/\.harness\/wt\/s-W1\n$/);
    assert.equal(g(out.worktree, 'rev-parse', '--abbrev-ref', 'HEAD'), 'harness-wt/s-W1');
  });

  await t.test('2 specs in flight with the same item id get separate worktrees, and a merge leaves the worktree of the other spec untouched (L1)', () => {
    const { dir, g, cli } = fixture();
    mkdirSync(join(dir, 'harness/specs/t'), { recursive: true });
    writeFileSync(join(dir, 'harness/specs/t/plan.json'), readFileSync(join(dir, 'harness/specs/s/plan.json')));
    g(dir, 'add', '-A');
    g(dir, 'commit', '-qm', 'spec t');
    const s = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    const t2 = cli('begin', 'r2', 'W1', '--from', 'harness/t');
    assert.equal(t2.code, 0, JSON.stringify(t2.out));
    assert.notEqual(s.out.worktree, t2.out.worktree);
    for (const w of [s.out.worktree, t2.out.worktree]) { writeFileSync(join(w, 'w1.txt'), w); g(w, 'add', '-A'); g(w, 'commit', '-qm', 'W1'); }
    // R10: --outcome is bad usage, refused before the merge.
    const head = g(dir, 'rev-parse', 'harness/s');
    assert.equal(cli('merge', 'r1', 'W1', '--outcome', JSON.stringify({ level: 'full', status: 'DONE' })).code, 2);
    // An outcome record would refuse is refused before the merge too: a merged item without its record would run again on resume.
    const refused = cli('merge', 'r1', 'W1', '--level', 'full', '--status', 'DONE', '--round', 'review-9.json');
    assert.equal(refused.code, 2, JSON.stringify(refused.out));
    assert.equal(g(dir, 'rev-parse', 'harness/s'), head);
    assert.equal(g(dir, 'rev-parse', '--verify', 'harness-wt/s-W1').length, 40);
    checked(dir, s.out.worktree);
    assert.equal(cli('merge', 'r1', 'W1').code, 0);
    assert.equal(g(t2.out.worktree, 'rev-parse', '--abbrev-ref', 'HEAD'), 'harness-wt/t-W1');
    assert.equal(readFileSync(join(t2.out.worktree, 'w1.txt'), 'utf8'), t2.out.worktree);
  });

  await t.test('a second merge waits on .harness/merge.lock', async () => {
    const { dir, g, cli } = fixture();
    const { out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    writeFileSync(join(out.worktree, 'w1.txt'), 'W1');
    g(out.worktree, 'add', '-A');
    g(out.worktree, 'commit', '-qm', 'W1');
    checked(dir, out.worktree);
    const before = g(dir, 'rev-parse', 'harness/s');
    const lock = join(dir, '.harness/merge.lock');
    writeFileSync(lock, String(process.pid)); // held by a live process: this test

    const child = spawn(process.execPath, [BIN, 'merge', 'r1', 'W1'], { cwd: dir });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d));
    const exited = new Promise((resolve) => child.on('exit', resolve));
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(child.exitCode, null, 'merge must wait while the lock is held');
    assert.equal(g(dir, 'rev-parse', 'harness/s'), before);

    rmSync(lock);
    assert.equal(await exited, 0);
    assert.equal(JSON.parse(stdout).merged, true);
    assert.notEqual(g(dir, 'rev-parse', 'harness/s'), before);
  });

  await t.test('begin ignores the files the harness writes', () => {
    const { dir, cli } = fixture();
    mkdirSync(join(dir, 'harness/memory'), { recursive: true });
    writeFileSync(join(dir, 'harness/memory/concern-1.json'), '{}');
    writeFileSync(join(dir, 'harness/lessons.jsonl'), '{}\n');
    writeFileSync(join(dir, 'harness/proposals.json'), '[]');
    const { code, out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(code, 0, JSON.stringify(out));
    // merge ignores them too, in the spec worktree it merges into.
    const spec = join(dir, '.harness/wt/spec-s');
    writeFileSync(join(spec, 'harness/lessons.jsonl'), '{}\n');
    checked(dir, out.worktree);
    const merged = cli('merge', 'r1', 'W1');
    assert.equal(merged.code, 0, JSON.stringify(merged.out));
  });

  await t.test('begin refuses a spec branch checked out at the root and names where the run keeps it (L2+L3)', () => {
    const { dir, g, cli } = fixture();
    g(dir, 'switch', '-qc', 'harness/s');
    const { code, out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(code, 1, JSON.stringify(out));
    assert.match(lastError(dir, 'r1').error, /harness\/s is checked out at .*: switch that checkout to main, the run keeps harness\/s in .*\.harness\/wt\/spec-s/);
    assert.equal(g(dir, 'worktree', 'list').split('\n').length, 1);
  });

  await t.test('begin refuses a dirty tree with exit 1 and names the files', () => {
    const { dir, cli } = fixture();
    writeFileSync(join(dir, 'harness/specs/s/plan.json'), '{}');
    writeFileSync(join(dir, 'new file.txt'), 'x');
    // A stop answer appended at resume (step 4 of the run skill) is harness state, committed with the run state at the end.
    writeFileSync(join(dir, 'harness/specs/s/intent.json'), '{}');
    const { code, out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(code, 1);
    const text = lastError(dir, 'r1').error;
    assert.match(text, /dirty tree/);
    assert.match(text, /harness\/specs\/s\/plan\.json/);
    assert.match(text, /new file\.txt/);
    assert.doesNotMatch(text, /intent\.json/);
  });
});

test('harness workflow copies a plugin workflow into .harness/workflows so the Workflow tool can load it', () => {
  const { dir, cli } = fixture();
  const { code, out } = cli('workflow', 'run');
  assert.equal(code, 0, JSON.stringify(out));
  assert.equal(out.path, join(dir, '.harness/workflows/run.mjs'));
  assert.equal(readFileSync(out.path, 'utf8'), readFileSync(new URL('../workflows/run.mjs', import.meta.url), 'utf8'));
  assert.equal(cli('workflow', '../bin/harness').code, 2);
  assert.equal(cli('workflow', 'nope').code, 2);
});

test('begin refuses a run started with another plan, and abandon drops it so a new run can start (J3)', () => {
  const { dir, g, cli } = fixture();
  const planFile = join(dir, 'harness/specs/s/plan.json');
  const setPlan = (sha) => { const p = JSON.parse(readFileSync(planFile, 'utf8')); p.approved = { sha256: sha }; writeFileSync(planFile, JSON.stringify(p)); g(dir, 'commit', '-qam', `plan ${sha}`); };
  setPlan('a'.repeat(64));
  assert.equal(cli('begin', 'r1', 'W1', '--from', 'harness/s').code, 0);
  // When: the plan is approved again with other content, and the old run resumes.
  setPlan('b'.repeat(64));
  const again = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(again.code, 1);
  assert.match(lastError(dir, 'r1').error, /run r1 was started with another plan: run harness abandon r1/);
  const ab = cli('abandon', 'r1');
  assert.equal(ab.code, 0, JSON.stringify(ab.out));
  assert.deepEqual(ab.out.deleted.sort(), ['harness-wt/s-W1', 'harness/s']);
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness/', 'refs/heads/harness-wt/'), '');
  assert.ok(readFileSync(join(dir, '.harness/runs/r1/abandoned.json'), 'utf8').includes('harness/s'));
  assert.equal(cli('begin', 'r2', 'W1', '--from', 'harness/s').code, 0);
});

// Regression (debt-359a913e): an unreadable git.json used to skip the J3 plan check, so a resume ran on another plan.
test('begin refuses a run whose git.json exists but cannot be read, instead of skipping the plan check', () => {
  const { dir, cli } = fixture();
  assert.equal(cli('begin', 'r1', 'W1', '--from', 'harness/s').code, 0);
  writeFileSync(join(dir, '.harness/runs/r1/git.json'), '{not json');
  const again = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(again.code, 1);
  assert.match(lastError(dir, 'r1').error, /git\.json/);
});

test('a failed worktree.setup removes the item worktree and branch, so the next begin fails the same clean way', () => {
  const { dir, g, cli } = fixture();
  const cf = join(dir, 'harness/constitution.json');
  writeFileSync(cf, JSON.stringify({ ...JSON.parse(readFileSync(cf, 'utf8')), worktree: { setup: 'exit 3' } }));
  g(dir, 'commit', '-qam', 'setup fails');
  for (let i = 0; i < 2; i++) {
    const r = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(r.code, 1);
    assert.match(lastError(dir, 'r1').error, /worktree.setup `exit 3` exited 3 .*\(worktree removed\)/);
  }
  assert.equal(g(dir, 'for-each-ref', 'refs/heads/harness-wt/'), '');
});

test('dirty names a renamed file correctly, and a stale lock from a dead pid is taken over', async () => {
  const { dir, g, cli } = fixture();
  writeFileSync(join(dir, 'old-name.txt'), 'x\n');
  g(dir, 'add', '-A'); g(dir, 'commit', '-qm', 'file');
  g(dir, 'mv', 'old-name.txt', 'new-name.txt');
  const r = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(r.code, 1);
  assert.match(lastError(dir, 'r1').error, /dirty tree, commit or stash first: new-name\.txt$/);
  const { withLock } = await import('../lib/git-run.mjs');
  mkdirSync(join(dir, '.harness'), { recursive: true });
  writeFileSync(join(dir, '.harness/merge.lock'), '999999'); // no such pid
  assert.equal(withLock(dir, () => 'held', { waitMs: 1000 }), 'held');
  assert.deepEqual(readdirSync(join(dir, '.harness')).filter((f) => f.startsWith('merge.lock')), []);
});
