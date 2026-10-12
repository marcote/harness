import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { WF, fixture, agents, args, ledger } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';

const run = async (hooks, items = [['W2']]) => {
  const fx = fixture(items, 'transcription');
  const { log, stub } = agents(fx.dir, hooks);
  return { log, dir: fx.dir, ...(await runWorkflow(WF, args(fx), stub)) };
};
// R13: the retro output holds no free text; the ref of a failed run is in retro.json.
const retroError = (dir) => JSON.parse(readFileSync(join(dir, '.harness/runs/r1/retro.json'), 'utf8')).error;
const argsChecks = (log) => log.filter((l) => l.cmd.startsWith('harness args-check'));

test('S6: a runner that drops a field is retried with a new runner', async () => {
  const { log, result } = await run({
    review: () => ({ issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what: 'vague name' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'defer: later', why: 'R7', cost_if_wrong: 'a vague name', deviation: false, action: 'defer', add_when: 'A spec renames exports.' })) }),
    file: (c, sent, n) => (n === 1 && sent.startsWith('harness merge r1 W2 --outcome ') ? c.replace(/,"add_when":"[^"]*"/, '') : c),
  });
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W2 --outcome '));
  assert.deepEqual(merges.map((l) => [l.exit, l.out.code]), [[2, 'TRANSCRIPTION'], [0, undefined]]);
  assert.equal(result.status, 'done', JSON.stringify(result.retro));
  assert.ok(log.every((l) => /^harness .* --fp [0-9a-f]+$/.test(l.sent)));
});

test('S7: 3 runners that change the command stop the run', async () => {
  const { log, result, dir } = await run({ runner: (sent) => sent.replace('args-check s full', 'args-check s lite') });
  assert.equal(argsChecks(log).length, 3);
  assert.equal(result.status, 'failed');
  assert.equal(retroError(dir), 'TRANSCRIPTION:args-check');
});

test('S8: a runner that drops --fp stops the run with no new runner', async () => {
  const { log, result } = await run({ runner: (sent) => sent.replace(/ --fp [0-9a-f]+$/, '') });
  assert.equal(argsChecks(log).length, 1);
  assert.equal('fp' in argsChecks(log)[0].out, false);
  assert.equal(result.status, 'failed');
  assert.equal(result.retro.error, 'NOFP:retro');
});

// Review focus: the runner count holds across mixed failures. The second runner types another command with its own fp.
test('a TRANSCRIPTION error, then another fp, then no fp: a new runner, another new runner, then a stop', async () => {
  const other = ['args-check', 's', 'lite', '--hashes', 'plan=ab'];
  const { log, result, dir } = await run({
    runner: (sent, n) => (!sent.startsWith('harness args-check') ? sent
      : n === 1 ? sent.replace('args-check s full', 'args-check s lite')
        : n === 2 ? `harness args-check s lite --hashes plan=ab --fp ${fnv(canon(other))}`
          : sent.replace(/ --fp [0-9a-f]+$/, '')),
  });
  assert.deepEqual(argsChecks(log).map((l) => l.out.code ?? l.out.fp ?? 'no fp'), ['TRANSCRIPTION', fnv(canon(other)), 'no fp']);
  assert.equal(result.status, 'failed');
  assert.equal(retroError(dir), 'NOFP:args-check');
});

// Run trainer-report W6: haiku runners rewrote '\'' as '"'"' and dropped the parens around it; on resume they decoded \u0027
// into ' and broke the shell quoting. A runner that re-escapes the file it writes still matches: the hash is of the parsed JSON.
const decode = (s) => s.replace(/\\u([0-9a-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const escape = (s) => s.replace(/[^\x20-\x7e]|'/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
test('a 2 KB finding with quotes, backticks, newlines and non-ASCII merges intact, with runners that re-quote and decode like haiku', async () => {
  const what = 'it\'s "quoted" (\'drop once\') `ticks` $HOME! é — → 😀\nnext\tline '.repeat(40);
  const { log, dir, result } = await run({
    review: () => ({ issues: [{ severity: 'Minor', file: 'W2.mjs', line: 2, what }] }),
    runner: (sent) => decode(sent.replace(/\('\\''([^']*)'\\''\)/g, `'"'"'$1'"'"'`)),
    file: (c) => escape(c),
  });
  assert.equal(result.status, 'done', JSON.stringify(result.retro));
  assert.ok(what.length > 2000);
  assert.equal(ledger(dir).find((r) => r.item === 'W2' && r.commit).findings[0].text, `W2.mjs:2 ${what}`);
  assert.ok(log.some((l) => l.cmd.startsWith('harness merge r1 W2 --outcome ')));
});

test('an argument outside the copy-safe alphabet stops the run before a runner types it', async () => {
  const { log, result, dir } = await run({}, [['Wé']]);
  assert.equal(result.status, 'failed');
  assert.equal(retroError(dir), 'UNSAFE:begin');
  assert.equal(log.some((l) => l.cmd.includes('Wé')), false);
});

test('harness() is the only place that starts a runner', () => {
  const dir = new URL('../workflows/', import.meta.url);
  const src = readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  assert.equal(src.match(/harness:runner/g).length, 1);
  assert.doesNotMatch(src, /opts\(\s*['"`]runner/);
});

// A command already ran when its output comes back, so a changed copy stops the run instead of running it again.
test('a runner that changes the stdout it reports stops the run, and the command ran once', async () => {
  const { log, result, dir } = await run({ reply: (out, sent) => (sent.startsWith('harness merge r1 W2 ') ? out.replace('"ledger":"r1-W2-', '"ledger":"r1-W3-') : undefined) });
  assert.equal(result.status, 'failed');
  assert.equal(retroError(dir), 'OFP:merge');
  assert.equal(log.filter((l) => l.cmd.startsWith('harness merge r1 W2 ')).length, 1);
});
