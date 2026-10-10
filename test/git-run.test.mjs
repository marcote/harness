import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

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
    assert.equal(out.worktree, join(dir, '.harness/wt/W1'));
    assert.equal(out.base, g(dir, 'rev-parse', 'main'));
    assert.match(readFileSync(join(out.worktree, 'setup.out'), 'utf8'), /harness git run .*\/\.harness\/wt\/W1\n$/);
    assert.equal(g(out.worktree, 'rev-parse', '--abbrev-ref', 'HEAD'), 'harness-wt/s-W1');
  });

  await t.test('a second merge waits on .harness/merge.lock', async () => {
    const { dir, g, cli } = fixture();
    const { out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    writeFileSync(join(out.worktree, 'w1.txt'), 'W1');
    g(out.worktree, 'add', '-A');
    g(out.worktree, 'commit', '-qm', 'W1');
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
  });

  await t.test('begin refuses a dirty tree with exit 1 and names the files', () => {
    const { dir, cli } = fixture();
    writeFileSync(join(dir, 'harness/specs/s/plan.json'), '{}');
    writeFileSync(join(dir, 'new file.txt'), 'x');
    const { code, out } = cli('begin', 'r1', 'W1', '--from', 'harness/s');
    assert.equal(code, 1);
    assert.match(out.error, /dirty tree/);
    assert.match(out.error, /harness\/specs\/s\/plan\.json/);
    assert.match(out.error, /new file\.txt/);
  });
});
