// harness check <run> <item> --base <sha> | harness check <run> --final --base <sha>
// R33: failed checks and files outside the fence are findings. R42: new acceptance tests must fail at base.
// R43: added test and source lines; above max(tests.test_floor, tests.lines_per_planned_test per planned test) test lines, a ratio above tests.max_test_ratio is a finding. R107: new ponytail comments become debt entries. R150: reads the diff from git.
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { git, paths, readJson, readJsonl, writeJson } from '../io.mjs';
import { writeEntry } from '../memory.mjs';
import { NAME, ITEM_ID, constitution, loadState, dirty, sh, itemWorktree, specWorktree } from '../git-run.mjs';

const USAGE = 'usage: harness check <run> <item> --base <sha> | harness check <run> --final --base <sha>';
const split = (s) => s.split('\n').filter(Boolean);
// Files under harness/ are harness state (specs, plan, memory, lessons) written around a run, never user work.
// The constitution is the exception: only an accepted proposal changes it.
export const own = (f) => f.startsWith('harness/') && f !== 'harness/constitution.json';
export const shq = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
// Files an item may touch: files.create, files.modify and its test paths.
export const fence = (items) => new Set(items.flatMap((i) => [...i.files.create, ...i.files.modify, ...i.tests.map((t) => t.path)]));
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
  const fence_outside = files.filter((f) => !allowed.has(f) && !own(f));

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
  const evidence = { checks, fence_outside, red_at_base, lines, debt: [], diff_path, head };
  writeJson(join(dir, `${item}.check.json`), evidence);
  if (!final) {
    evidence.debt = recordDebt(root, runId, item, head, diff(['-U0', range], cwd));
    writeJson(join(dir, `${item}.check.json`), evidence);
  }

  const findings = [
    ...ran.filter((r) => r.exit).map((r) => finding(`check \`${r.run}\` exited ${r.exit}: ${r.output}`)),
    ...(fence_outside.length ? [finding(`files outside the ${item} fence: ${fence_outside.join(', ')}`, fence_outside)] : []),
    ...atHead.filter((t) => t.exit).map((t) => finding(`scenario test ${t.path} exited ${t.exit} at head ${head}: ${t.output}`, [t.path])),
    ...(final ? [] : ratio(c, plan, items[0], lines)),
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

// R43: measured per item, never by a reviewer, so a small item is not squeezed into golfed tests.
// R44: the floor grows with the tests the plan names for the item, so the fix loop never cuts a test gate 2 approved.
// ponytail: the final check skips it; each merged item already passed. Ceiling: many items each just under the limit.
export function ratio(c, plan, item, { test, src }) {
  const { max_test_ratio: max = 1, test_floor: floor = 40, lines_per_planned_test: per = 15 } = c.tests ?? {};
  const planned = item.tests.length + (plan.review_focus ?? []).filter((r) => r.test_in === item.id).length;
  const allowed = Math.max(floor, per * planned);
  if (test <= allowed || test <= src * max) return [];
  return [finding(`test-to-source ratio ${test}:${src} is above ${max} (tests.max_test_ratio) past the ${allowed}-line allowance for ${planned} planned test(s): cut tests the plan does not name`)];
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
// ponytail: a comment marker (// # /* <!-- -- or a leading *) right before the tag counts as a comment, so a string literal
// holding that exact shape still counts. Upgrade: a per-language comment tokenizer.
const DEBT = /(?:\/\/|#|\/\*|<!--|--|^\+\s*\*)\s*ponytail:\s*(.+)/;
// ponytail: a diff header path that git still quotes (quotes, backslashes, control chars) stays quoted. Upgrade: parse with -z --numstat first.
// A comment line that continues the one above: a comment marker, then text that opens no new ponytail tag.
const MORE = /^\+\s*(?:\/\/|#|\*(?!\/))\s*(?!ponytail:)(\S.*)$/;
function recordDebt(root, run, item, head, diff) {
  const ids = [];
  let file, n;
  const ls = diff.split('\n');
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    // A file header is the +++ line right after its --- line; an added line that starts with '++' is content.
    if (l.startsWith('+++ ') && ls[i - 1]?.startsWith('--- ')) file = l.slice(4).replace(/\t$/, '').replace(/^b\//, '');
    else if (l.startsWith('@@')) n = Number(/\+(\d+)/.exec(l)[1]);
    else if (l.startsWith('+')) {
      const m = DEBT.exec(l);
      if (m && !own(file)) {
        let text = m[1].replace(/\s*(\*\/|-->)\s*$/, '').trim();
        // A ponytail comment may run on: append the comment lines that follow it.
        for (let j = i + 1; j < ls.length && MORE.test(ls[j]); j++) text += ` ${MORE.exec(ls[j])[1].replace(/\s*(\*\/|-->)\s*$/, '').trim()}`;
        const id = `debt-${createHash('sha256').update(`${file}\0${text}`).digest('hex').slice(0, 8)}`;
        if (!existsSync(join(paths(root).memory, `${id}.json`))) {
          writeEntry(root, {
            id, kind: 'debt', text, files: [file],
            evidence: [`${file}:${n}`, `${item} at ${head}`],
            origin: { by: 'harness check', run, item },
            add_when: /upgrade\b[^:]*:?\s*(.+)/i.exec(text)?.[1] ?? text,
          });
        }
        ids.push(id);
      }
      n++;
    }
  }
  return ids;
}
