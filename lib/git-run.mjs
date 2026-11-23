// Shared git plumbing for harness begin, merge and finish.
// Every git call goes through io.git (argv, never a shell string), so paths with spaces pass as-is.
import { openSync, writeSync, closeSync, readFileSync, rmSync, mkdirSync, existsSync, renameSync, realpathSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, paths, readJson, writeJson } from './io.mjs';

// R139: spec branches use prefix harness/, item branches use prefix harness-wt/.
export const SPEC = 'harness/';
export const ITEM = 'harness-wt/';
// Run, item and slug end up in paths and branch names: plain names only. No dash in items keeps
// harness-wt/<slug>-<item> unambiguous when finish matches the branches of one slug.
export const NAME = /^[A-Za-z0-9_-]+$/;
export const ITEM_ID = /^[A-Za-z0-9_]+$/;

export const itemBranch = (slug, item) => `${ITEM}${slug}-${item}`;
// L1: the worktree path carries the slug like the branch, so 2 specs in flight with the same item id never share a path.
export const itemWorktree = (root, slug, item) => join(paths(root).dot, 'wt', `${slug}-${item}`);
export const statePath = (root, run) => join(paths(root).runs, run, 'git.json');

// P3: bad usage exits 2 (bin/harness.mjs honors err.exit).
export function usage(text) {
  throw Object.assign(new Error(`usage: ${text}`), { exit: 2 });
}

// Files the harness writes between items; they never block a begin or a merge, as check.mjs own() does.
// ponytail: a name list. Ceiling: a new harness-written file must be added here. Upgrade: one shared own().
// intent.json: resuming a stopped run appends the user's answer to it after the approve commit (review 4).
export const written = (f) => /^harness\/memory\//.test(f) || /^harness\/specs\/[^/]+\/intent\.json$/.test(f) || f === 'harness/lessons.jsonl' || f === 'harness/proposals.json';

// A failed check is exit 1 with a finding for the fix loop (R50, R65).
export function failed(text, files = [], extra = {}) {
  process.exitCode = 1;
  return { ...extra, finding: { severity: 'Important', text, files } };
}

// R9, R10: the full finding goes to a run-dir file ({findings: [{id, ...}]}); the output names only {id, severity}.
export function failedTo(file, id, text, files, extra) {
  const res = failed(text, files, extra);
  writeJson(file, { findings: [{ id, ...res.finding }] });
  return { ...res, finding: { id, severity: res.finding.severity } };
}

// J3: begin and fence refuse a run whose plan changed since it started.
export const planChangedError = (run) => new Error(`run ${run} was started with another plan: run harness abandon ${run}, then start a new run`);

export const constitution = (root) => readJson(paths(root).constitution);
export const saveState = (root, run, state) => writeJson(statePath(root, run), state);
export function loadState(root, run) {
  const p = statePath(root, run);
  if (!existsSync(p)) throw new Error(`run ${run} has no git state at ${p}: run harness begin first`);
  try { return readJson(p); } catch (e) { throw new Error(`run ${run} git state ${p} cannot be read: ${e.message}`); }
}

// R66: drop a run's spec branch, item branches and their worktrees. finish calls it after the trunk merge, abandon instead of one.
export function dropRun(root, spec, slug) {
  const mine = (b) => b === spec || (b?.startsWith(`${ITEM}${slug}-`) && !b.slice(ITEM.length + slug.length + 1).includes('-'));
  // An item worktree is matched by path too: its HEAD may have left the item branch (a split). A worktree on another spec branch is never matched by path.
  const wtDir = join(paths(root).dot, 'wt');
  const mineByPath = (p) => {
    if (!existsSync(p) || !existsSync(wtDir)) return false;
    const base = basename(p);
    return realpathSync(dirname(p)) === realpathSync(wtDir) && base.startsWith(`${slug}-`) && !base.slice(slug.length + 1).includes('-');
  };
  for (const w of worktrees(root).filter((w) => mine(w.branch) || (!w.branch?.startsWith(SPEC) && mineByPath(w.path)))) git(['worktree', 'remove', '--force', w.path], { cwd: root });
  const branches = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], { cwd: root }).split('\n').filter(mine);
  if (branches.length) git(['branch', '-D', ...branches], { cwd: root });
  return branches;
}

// Commands are shell strings by contract (constitution, plan checks). The cwd is an option, never
// interpolated. Output is captured so stdout stays 1 JSON object (P3).
export function sh(cmd, cwd) {
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  // ponytail: last 40 lines, capped at 2000 chars. Ceiling: longer failure output is cut. Upgrade: keep the full output as evidence.
  const raw = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}`;
  return { run: cmd, exit: r.status ?? 1, output: raw.replace(/\n$/, '').split('\n').slice(-40).join('\n').slice(-2000) };
}

// Uncommitted files, tracked or untracked. .harness/ is harness state, never user work.
// -z entries are 'XY path'; a rename or copy (R, C) is followed by its old path as a separate entry, skipped here.
export function dirty(cwd) {
  const es = git(['status', '--porcelain', '-z', '--', '.', ':(exclude).harness'], { cwd }).split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < es.length; i++) {
    files.push(es[i].slice(3));
    if (/^[RC]/.test(es[i])) i++;
  }
  return files;
}

export const exists = (root, branch) => {
  try { git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: root }); return true; } catch { return false; }
};

export const conflicted = (cwd) => git(['diff', '--name-only', '--diff-filter=U'], { cwd }).split('\n').filter(Boolean);

// [{path, branch}] from git worktree list --porcelain.
export function worktrees(root) {
  return git(['worktree', 'list', '--porcelain'], { cwd: root }).split('\n\n').map((block) => {
    const lines = block.split('\n');
    const get = (k) => lines.find((l) => l.startsWith(k + ' '))?.slice(k.length + 1);
    return { path: get('worktree'), branch: get('branch')?.replace(/^refs\/heads\//, '') };
  });
}

export const worktreeOf = (root, branch) => worktrees(root).find((w) => w.branch === branch)?.path;

// The spec branch always lives in .harness/wt/spec-<slug>: begin refuses it checked out elsewhere (L2+L3, R54.Q1).
export const specWorktree = (root, slug) => join(paths(root).dot, 'wt', `spec-${slug}`);
// For commands that need the spec branch to exist: a missing worktree means the run finished or never began.
export const specCwd = (root, spec, slug) => {
  const cwd = specWorktree(root, slug);
  if (!existsSync(cwd)) throw new Error(`no worktree for ${spec}: harness finish already deleted it, or harness begin never ran`);
  return cwd;
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Merges and finish run one at a time: an exclusive-create lock file. A second caller waits.
// ponytail: polling lock with pid liveness on one host. Ceiling: a shared repo across hosts; upgrade to flock or a git ref lock.
export function withLock(root, fn, { waitMs = 600_000 } = {}) {
  const lock = join(paths(root).dot, 'merge.lock');
  mkdirSync(paths(root).dot, { recursive: true });
  for (const end = Date.now() + waitMs; ;) {
    try {
      const fd = openSync(lock, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let pid = 0;
      // ponytail: a lock that vanished or cannot be read leaves pid 0, so the waiter keeps polling and the error names pid unknown. Ceiling: no stale-lock cleanup for that lock; upgrade to a readable lock record.
      try { pid = Number(readFileSync(lock, 'utf8')); } catch {}
      // A stale lock from a dead process: rename it away first. Only 1 waiter wins the rename, so 2 waiters never both
      // delete and recreate it (one would delete the other's fresh lock).
      if (pid && !alive(pid)) {
        const gone = `${lock}.${process.pid}.stale`;
        // ponytail: a lost rename race (ENOENT, another waiter took the lock) is swallowed; nothing is lost, the loop retries the create. Ceiling: the error text is dropped; upgrade to logging it if the race needs debugging.
        try { renameSync(lock, gone); if (Number(readFileSync(gone, 'utf8')) === pid) rmSync(gone, { force: true }); else renameSync(gone, lock); } catch {}
        continue;
      }
      if (Date.now() > end) throw new Error(`.harness/merge.lock is held by pid ${pid || 'unknown'}: timed out after ${waitMs} ms`);
      sleep(200);
    }
  }
  try { return fn(); } finally { rmSync(lock, { force: true }); }
}
