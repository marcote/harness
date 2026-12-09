// harness check <run> <item> --base <sha> | harness check <run> --final --base <sha>
// R33: failed checks and files outside the fence are findings. R42: new acceptance tests must fail at base.
// R43: added test and source lines; check measures and records the test ratio {allowed, max, over} for the retro, never as a finding. R107: new ponytail comments become debt entries. R150: reads the diff from git.
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { git, paths, readJson, readJsonl, writeJson } from '../io.mjs';
import { writeEntry, readEntry, close } from '../memory.mjs';
import { NAME, ITEM_ID, constitution, loadState, dirty, sh, itemWorktree, specWorktree } from '../git-run.mjs';

const USAGE = 'usage: harness check <run> <item> --base <sha> | harness check <run> --final --base <sha>';
const split = (s) => s.split('\n').filter(Boolean);
// Files under harness/ are harness state (specs, plan, memory, lessons) written around a run, never user work.
// The constitution is the exception: only an accepted proposal changes it.
export const own = (f) => f.startsWith('harness/') && f !== 'harness/constitution.json';
export const shq = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
// Files an item may touch: files.create, files.modify and its test paths.
export const fence = (items) => new Set(items.flatMap((i) => [...i.files.create, ...i.files.modify, ...i.tests.map((t) => t.path)]));
// Path limits that hold in every mode: harness state dirs and secret file names.
export function barred(file) {
  const parts = posix.normalize(file.replaceAll('\\', '/')).split('/');
  return ['harness', '.harness', 'idea'].includes(parts[0]) || /^\.env(\.|$)|\.(pem|key)$|secret|credential/i.test(parts.at(-1));
}
// Fence findings among the changed files: a direct plan fences only the path limits, a planned one the allowed set.
export const outside = (plan, files, allowed) => files.filter((f) => plan.mode === 'direct' ? barred(f) : !allowed.has(f) && !own(f));
// ponytail: one test file runs as `<commands.test> <path>`. Ceiling: runners that take no path argument; upgrade to a commands.test_file template.
export const testOne = (c, path, cwd) => sh(`${c.commands.test} ${shq(path)}`, cwd);
// Three dots: changes on the branch since it left base, even if base moved on.
export const changed = (base, head, cwd) => split(diff(['--name-only', `${base}...${head}`], cwd));
// Out-of-fence files of items whose last ledger record has a ruling on them (breaker path): check --final and audit accept them.
export function ruledOutside(root, runId, items) {
  const dir = join(paths(root).runs, runId);
  const f = join(dir, 'ledger.jsonl');
  const ledger = readJsonl(f);
  return new Set(items.flatMap((i) => {
    const last = ledger.filter((r) => r.item === i.id).at(-1);
    const ev = join(dir, `${i.id}.check.json`);
    if (!existsSync(ev) || !(last?.findings ?? []).some((x) => x.ruling && x.text.includes(`files outside the ${i.id} fence`))) return [];
    return readJson(ev).fence_outside;
  }));
}
// User git config (color.ui=always, diff.noprefix, external diff tools) must not change what we parse.
const diff = (args, cwd) => git(['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', ...args], { cwd });

export function run(args, { root }) {
  const final = args.includes('--final');
  const at = args.indexOf('--base');
  const base = at > 0 ? args[at + 1] : undefined;
  const [runId, second] = args;
  const item = final ? 'final' : second;
  if (!NAME.test(runId ?? '') || !base || base.startsWith('--') || (!final && !ITEM_ID.test(item ?? ''))) {
    throw Object.assign(new Error(USAGE), { exit: 2 });
  }

  const { spec, slug } = loadState(root, runId);
  const plan = readJson(join(paths(root).specs, slug, 'plan.json'));
  const c = constitution(root);
  const items = final ? plan.items : plan.items.filter((i) => i.id === item);
  if (!items.length) throw Object.assign(new Error(`item ${item} is not in harness/specs/${slug}/plan.json`), { exit: 2 });
  const cwd = final ? specWorktree(root, slug) : itemWorktree(root, slug, item);
  if (!existsSync(cwd)) throw new Error(`no worktree at ${cwd}: run harness begin first`);
  // Evidence is about commits: uncommitted work would make it lie.
  const loose = dirty(cwd).filter((f) => !own(f));
  // R10: findings go to .harness/runs/<run>/<item>/check.json with ids; the output names only id and severity (R9).
  const file = join(paths(root).runs, runId, item, 'check.json');
  const fail = (findings, evidence = {}) => {
    const withIds = findings.map((f, i) => ({ id: `${item}-check-${i + 1}`, ...f }));
    writeJson(file, { findings: withIds });
    process.exitCode = 1;
    return { ...(evidence.head && { head: evidence.head }), findings: withIds.map(({ id, severity }) => ({ id, severity })) };
  };
  if (loose.length) return fail([finding(`uncommitted files in ${cwd}, commit first: ${loose.join(', ')}`, loose)]);

  const head = git(['rev-parse', 'HEAD'], { cwd });
  const range = `${base}...${head}`;
  const files = changed(base, head, cwd);
  const allowed = final ? new Set([...fence(items), ...ruledOutside(root, runId, items)]) : fence(items);
  const fence_outside = outside(plan, files, allowed);

  const cmds = final ? [...new Set([c.commands.verify, ...(plan.final?.checks ?? [])])] : items[0].checks.map((x) => x.run);
  const ran = cmds.map((cmd) => sh(cmd, cwd));
  const checks = ran.map(({ run, exit }) => ({ run, exit }));

  const added = new Set(split(diff(['--name-only', '--diff-filter=A', range], cwd)));
  // R5: every scenario test the item added or modified runs at head; one that cannot run there is a finding (R6), and gets no red-at-base (R7).
  const atHead = final ? [] : [...new Set(items[0].tests.filter((t) => t.scenario && files.includes(t.path)).map((t) => t.path))]
    .map((path) => ({ path, ...testOne(c, path, cwd) }));
  const acceptance = atHead.filter((t) => !t.exit && added.has(t.path)).map((t) => t.path);
  const red_at_base = redAtBase(c, base, acceptance, cwd);

  const testPaths = new Set(plan.items.flatMap((i) => i.tests.map((t) => t.path)));
  const lines = { test: 0, src: 0 };
  // ponytail: every non-test file counts as source, docs and schemas included. Upgrade: a constitution glob for source files.
  for (const [plus, , f] of split(diff(['--numstat', range], cwd)).map((l) => l.split('\t'))) {
    const k = lineKind(f, testPaths);
    if (k) lines[k] += Number(plus) || 0; // binary files show '-'
  }

  const patch = diff([range], cwd);
  const dir = join(paths(root).runs, runId);
  const diff_path = join(dir, `${item}.diff`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(diff_path, patch + '\n');
  // Evidence is written before the debt scan, so a failed memory write never leaves audit without check evidence.
  const evidence = { checks, fence_outside, red_at_base, lines, ...(final ? {} : { ratio: ratio(c, plan, items[0], lines) }), debt: [], debt_closed: [], diff_path, head };
  writeJson(join(dir, `${item}.check.json`), evidence);
  if (!final) {
    ({ debt: evidence.debt, closed: evidence.debt_closed } = recordDebt(root, runId, item, head, diff(['-U0', range], cwd)));
    writeJson(join(dir, `${item}.check.json`), evidence);
  }

  const findings = [
    ...ran.filter((r) => r.exit).map((r) => finding(`check \`${r.run}\` exited ${r.exit}: ${r.output}`)),
    ...(fence_outside.length ? [finding(`files outside the ${item} fence: ${fence_outside.join(', ')}`, fence_outside)] : []),
    ...atHead.filter((t) => t.exit).map((t) => finding(`scenario test ${t.path} exited ${t.exit} at head ${head}: ${t.output}`, [t.path])),
    ...red_at_base.filter((r) => !r.failed).map((r) => finding(`acceptance test ${r.test} passes on base ${base}: it must fail there`, [r.test])),
  ];
  if (findings.length) return fail(findings, evidence);
  return evidence;
}

// Test code: the plan's test paths, *.test.* / *.spec.*, and code files under a test dir.
// Fixtures and data under a test dir count as neither, so a big fixture never trips the ratio.
const TEST_DIR = /(^|\/)(tests?|__tests__)\//, DATA = /(^|\/)(fixtures?|__snapshots__|data)\//, CODE = /\.(m?[jt]sx?|cjs|py|rb|go|rs|java|kt|php|sh)$/;
export function lineKind(f, testPaths = new Set()) {
  if (own(f)) return null;
  if (testPaths.has(f) || /\.(test|spec)\.[^/]+$/.test(f) || (TEST_DIR.test(f) && !DATA.test(f) && CODE.test(f))) return 'test';
  return TEST_DIR.test(f) ? null : 'src';
}

const finding = (text, files = []) => ({ severity: 'Important', text, files });

// R43: measured per item and recorded in <item>.check.json for the retro; never a finding, so a reviewer or fix round never trims tests to fit it.
// R44: the allowance grows with the tests the plan names for the item.
// ponytail: the final check records none; each merged item already recorded its own. Ceiling: many items each just under the limit.
export function ratio(c, plan, item, { test, src }) {
  const { max_test_ratio: max = 1, test_floor: floor = 40, lines_per_planned_test: per = 15 } = c.tests ?? {};
  const planned = item.tests.length + (plan.review_focus ?? []).filter((r) => r.test_in === item.id).length;
  const allowed = Math.max(floor, per * planned);
  return { allowed, max, over: test > allowed && test > src * max };
}

// R42: each new acceptance test runs on a detached worktree at base.
// ponytail: copies only the test file; helpers added by the same item are absent at base, so the test fails on import.
// Ceiling: a test that passes at base only through such a helper. Upgrade: copy every added test-side file.
function redAtBase(c, base, tests, cwd) {
  if (!tests.length) return [];
  const tmp = mkdtempSync(join(tmpdir(), 'harness-base-'));
  git(['worktree', 'add', '--detach', tmp, base], { cwd });
  try {
    if (c.worktree?.setup) {
      const r = sh(c.worktree.setup, tmp);
      if (r.exit) throw new Error(`worktree.setup \`${c.worktree.setup}\` exited ${r.exit} at base ${base}: ${r.output}`);
    }
    return tests.map((t) => {
      mkdirSync(dirname(join(tmp, t)), { recursive: true });
      writeFileSync(join(tmp, t), git(['show', `HEAD:${t}`], { cwd }) + '\n');
      return { test: t, failed: testOne(c, t, tmp).exit !== 0 };
    });
  } finally {
    git(['worktree', 'remove', '--force', tmp], { cwd });
  }
}

// R107: one debt entry per added comment that opens with the marker. The id hashes file and text, so a rerun after a fix round adds nothing.
// R5: a removed comment parses the same way; its open entry closes unless the same diff adds the same id back (a moved comment).
// ponytail: a comment marker (// # /* <!-- -- or a leading *) right before the tag counts as a comment, so a string literal
// holding that exact shape still counts. Upgrade: a per-language comment tokenizer.
// ponytail: an entry filed by an older parser has another id and stays open. Upgrade: match by file and text prefix.
// ponytail: a comment extended only by a continuation line below an unchanged ponytail: line is not seen (-U0). Upgrade: wider diff context.
const DEBT = /(?:\/\/|#|\/\*|<!--|--|^[-+]\s*\*)\s*ponytail:\s*(.+)/;
// ponytail: a diff header path that git still quotes (quotes, backslashes, control chars) stays quoted. Upgrade: parse with -z --numstat first.
// A comment line that continues the one above: its sign, a comment marker, then text that opens no new ponytail tag.
const MORE = /^([-+])\s*(?:\/\/|#|\*(?!\/))\s*(?!ponytail:)(\S.*)$/;
const clean = (t) => t.replace(/\s*(\*\/|-->).*$/, '').trim();
function recordDebt(root, run, item, head, diff) {
  const added = [], removed = new Set();
  let file, old, n, header = false;
  const ls = diff.split('\n');
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    // A file header lies between a diff --git line and its first hunk; inside a hunk a '-- ' or '++ ' line is content.
    // Removed lines belong to the old path (a deleted file keeps it), added lines to the new one.
    if (l.startsWith('diff --git ')) { header = true; continue; }
    if (header && l.startsWith('--- ') && ls[i + 1]?.startsWith('+++ ')) {
      const path = (h, p) => h.slice(4).replace(/\t$/, '').replace(p, '');
      old = path(l, /^a\//); file = path(ls[i + 1], /^b\//); i++;
      continue;
    }
    if (l.startsWith('@@')) { header = false; n = Number(/\+(\d+)/.exec(l)[1]); continue; }
    if (header) continue;
    const sign = l[0];
    if (sign !== '+' && sign !== '-') continue;
    const at = sign === '+' ? file : old;
    const m = DEBT.exec(l);
    if (m && !own(at)) {
      let text = clean(m[1]);
      // A ponytail comment may run on: append the comment lines that follow it, of the same sign.
      for (let j = i + 1; j < ls.length; j++) {
        const c = MORE.exec(ls[j]);
        if (c?.[1] !== sign) break;
        text += ` ${clean(c[2])}`;
      }
      const id = `debt-${createHash('sha256').update(`${at}\0${text}`).digest('hex').slice(0, 8)}`;
      if (sign === '-') removed.add(id);
      else {
        if (!existsSync(join(paths(root).memory, `${id}.json`))) {
          writeEntry(root, {
            id, kind: 'debt', text, files: [at],
            evidence: [`${at}:${n}`, `${item} at ${head}`],
            origin: { by: 'harness check', run, item },
            add_when: /upgrade\b[^:]*:?\s*(.+)/i.exec(text)?.[1] ?? text,
          });
        }
        added.push(id);
      }
    }
    if (sign === '+') n++;
  }
  const closed = [...removed].filter((id) => !added.includes(id) && existsSync(join(paths(root).memory, `${id}.json`)) && readEntry(root, id).status === 'open');
  for (const id of closed) close(root, id, `harness check ${run} ${item} at ${head}: the item diff removes this ponytail comment`);
  return { debt: added, closed };
}
