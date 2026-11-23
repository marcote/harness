import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('a merge whose check prints it\'s "bad" é exits 1, keeps the text in merge.json and prints only the id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s10 '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  // W2's test passes in its own worktree and fails once W1's file is on the spec branch.
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [
    { id: 'W1', checks: [{ kind: 'command', run: 'test -f w1.txt' }] },
    { id: 'W2', checks: [{ kind: 'command', run: 'echo "it\'s \\"bad\\" é"; test ! -f w1.txt' }] },
  ] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');

  for (const item of ['W1', 'W2']) {
    const { code, out } = cli('begin', 'r1', item, '--from', 'harness/s');
    assert.equal(code, 0, JSON.stringify(out));
    writeFileSync(join(out.worktree, `${item.toLowerCase()}.txt`), item);
    g(out.worktree, 'add', '-A');
    g(out.worktree, 'commit', '-qm', item);
    // R3: merge needs the head harness check records.
    writeFileSync(join(dir, `.harness/runs/r1/${item}.check.json`), JSON.stringify({ head: g(out.worktree, 'rev-parse', 'HEAD') }));
  }
  const w1 = cli('merge', 'r1', 'W1');
  assert.equal(w1.code, 0, JSON.stringify(w1.out));
  const w1Merge = g(dir, 'rev-parse', 'harness/s');
  assert.equal(w1Merge, w1.out.head);

  const w2 = cli('merge', 'r1', 'W2');
  assert.equal(w2.code, 1);
  assert.equal(w2.out.merged, false);
  // then 0: the spec branch head is the W1 merge commit.
  assert.equal(g(dir, 'rev-parse', 'harness/s'), w1Merge);
  // then 1: W2 has 1 integration finding for its fix loop; its branch stays for the fix.
  assert.deepEqual(w2.out.finding, { id: 'W2-merge', severity: 'Important' });
  const kept = JSON.parse(readFileSync(join(dir, '.harness/runs/r1/W2/merge.json'), 'utf8')).findings[0];
  assert.match(kept.text, /^integration: check `echo .*; test ! -f w1.txt` exited 1/);
  assert.ok(kept.text.includes('it\'s "bad" é'));
  assert.ok(!JSON.stringify(w2.out).includes('exited 1'));  // the command stays in checks[].run; its output does not
  // checks[].run is the command text, which holds 'bad' and é by design; the check's output must stay out of the rest.
  const { checks, ...printed } = w2.out;
  assert.ok(!JSON.stringify(printed).includes('bad'));
  assert.ok(!JSON.stringify(printed).includes('é'));
  assert.deepEqual(kept.files, ['w2.txt']);
  assert.equal(g(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/harness-wt/'), 'harness-wt/s-W1\nharness-wt/s-W2');
});

test('S2: a merge that fails writes merge.json, and the merge that passes after the fix leaves no merge.json in the item dir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s10 '));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: JSON.parse(r.stdout) }; };
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'config', 'user.email', 't@example.com');
  g(dir, 'config', 'user.name', 't');
  mkdirSync(join(dir, 'harness/specs/s'), { recursive: true });
  writeFileSync(join(dir, 'harness/constitution.json'), JSON.stringify({ commands: { test: 'true', verify: 'true' }, branching: { trunk: 'main' } }));
  writeFileSync(join(dir, 'harness/specs/s/plan.json'), JSON.stringify({ items: [{ id: 'W1', checks: [{ kind: 'command', run: 'test -f fix.txt' }] }] }));
  g(dir, 'add', '-A');
  g(dir, 'commit', '-qm', 'init');

  const begun = cli('begin', 'r1', 'W1', '--from', 'harness/s');
  assert.equal(begun.code, 0, JSON.stringify(begun.out));
  writeFileSync(join(begun.out.worktree, 'a.txt'), 'a');
  g(begun.out.worktree, 'add', '-A');
  g(begun.out.worktree, 'commit', '-qm', 'a');
  const check = join(dir, '.harness/runs/r1/W1.check.json');
  writeFileSync(check, JSON.stringify({ head: g(begun.out.worktree, 'rev-parse', 'HEAD') }));

  assert.equal(cli('merge', 'r1', 'W1').code, 1);
  assert.ok(existsSync(join(dir, '.harness/runs/r1/W1/merge.json')));

  writeFileSync(join(begun.out.worktree, 'fix.txt'), 'fix');
  g(begun.out.worktree, 'add', '-A');
  g(begun.out.worktree, 'commit', '-qm', 'fix');
  writeFileSync(check, JSON.stringify({ head: g(begun.out.worktree, 'rev-parse', 'HEAD') }));
  const ok = cli('merge', 'r1', 'W1');
  assert.equal(ok.code, 0, JSON.stringify(ok.out));
  assert.equal(existsSync(join(dir, '.harness/runs/r1/W1/merge.json')), false);
});
