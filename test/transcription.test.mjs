import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWorkflow } from './support/wf-stub.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { WF, fixture, agents, args, ledger } from './support/wf-fixture.mjs';
import { canon, fnv } from '../lib/cmd/args-check.mjs';

const run = async (hooks, items = [['W2']]) => {
  const fx = fixture(items, 'transcription');
  const { log, stub } = agents(fx.dir, hooks);
  return { log, dir: fx.dir, ...(await runWorkflow(WF, args(fx), stub)) };
};
const retroCmd = (log) => log.find((l) => l.cmd.startsWith('harness retro')).cmd;
const argsChecks = (log) => log.filter((l) => l.cmd.startsWith('harness args-check'));

test('S6: a runner that drops a field is retried with a new runner', async () => {
  const { log, result } = await run({
    review: () => ({ issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what: 'vague name' }] }),
    adjudicate: (d) => ({ rulings: d.findings.map((f) => ({ id: f.id, ruling: 'defer: later', why: 'R7', cost_if_wrong: 'a vague name', deviation: false, action: 'defer', add_when: 'A spec renames exports.' })) }),
    runner: (sent, n) => (n === 1 && sent.startsWith('harness merge r1 W2 ') ? sent.replace(' --level full', '') : sent),
  });
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W2 '));
  assert.deepEqual(merges.slice(0, 2).map((l) => [l.exit, l.out.code]), [[2, 'TRANSCRIPTION'], [1, undefined]]);
  assert.equal(result.status, 'done');
  assert.ok(log.every((l) => /^harness .* --fp [0-9a-f]+$/.test(l.sent)));
});

test('S7: 3 runners that change the command stop the run', async () => {
  const { log, result } = await run({ runner: (sent) => sent.replace('args-check r1 s full', 'args-check r1 s lite') });
  assert.equal(argsChecks(log).length, 3);
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error TRANSCRIPTION:args-check$/);
});

test('S8: a runner that drops --fp stops the run; its --replay finds no stored line, so the command never runs twice', async () => {
  const { log, result } = await run({ runner: (sent) => sent.replace(/ --fp [0-9a-f]+$/, '') });
  assert.deepEqual(argsChecks(log).map((l) => l.cmd.endsWith(' --replay')), [false, true]);
  assert.equal('fp' in argsChecks(log)[0].out, false);
  assert.equal(argsChecks(log)[1].out.code, 'NOREPLAY');
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error NOFP:args-check$/);
});

// Review focus: the runner count holds across mixed failures. The second runner types another command with its own fp.
test('a TRANSCRIPTION error, then another fp, then no fp: a new runner, another new runner, a --replay runner the CLI refuses, then a stop', async () => {
  const other = ['args-check', 'r1', 's', 'lite', '--hashes', 'plan=ab'];
  const { log, result } = await run({
    runner: (sent, n) => (!sent.startsWith('harness args-check') ? sent
      : n === 1 ? sent.replace('args-check r1 s full', 'args-check r1 s lite')
        : n === 2 ? `harness args-check r1 s lite --hashes plan=ab --fp ${fnv(canon(other))}`
          : sent.replace(/ --fp [0-9a-f]+$/, '')),
  });
  assert.deepEqual(argsChecks(log).map((l) => (l.out.code === 'TRANSCRIPTION' ? l.out.code : l.out.fp ?? 'no fp')), ['TRANSCRIPTION', fnv(canon(other)), 'no fp', 'TRANSCRIPTION']);
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error NOFP:args-check$/);
});

// Run trainer-report W6: haiku runners rewrote quoted text. The text now stays in the agent files: no runner sees it.
test('a 2 KB hostile round 0 issue reaches the ledger and no runner prompt or output, and every runner argument stays in the alphabet', async () => {
  const what = 'it\'s "quoted" (\'drop once\') `ticks` $HOME! é — → 😀\nnext\tline '.repeat(40);
  let n = 0;
  const { log, dir, result } = await run({ review: () => (n++ === 0 ? { issues: [{ severity: 'Important', file: 'W2.mjs', line: 2, what }] } : {}) });
  assert.equal(result.status, 'done');
  assert.ok(what.length > 2000);
  assert.ok(ledger(dir).some((r) => r.item === 'W2' && r.findings.some((f) => f.text === `W2.mjs:2 ${what}`)));
  const seen = log.map((l) => l.prompt + l.stdout).join('\n');
  for (let i = 0; i + 20 <= what.length; i++) assert.equal(seen.includes(what.slice(i, i + 20)), false, what.slice(i, i + 20));
  for (const l of log) assert.match(l.sent, /^harness( [A-Za-z0-9_.,=:/-]+)+$/);
});

test('an argument outside the copy-safe alphabet stops the run before a runner types it', async () => {
  const { log, result } = await run({}, [['Wé']]);
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error UNSAFE:begin$/);
  assert.equal(log.some((l) => l.cmd.includes('Wé')), false);
});

test('harness() is the only place that starts a runner', () => {
  const dir = new URL('../workflows/', import.meta.url);
  const src = readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  assert.equal(src.match(/harness:runner/g).length, 1);
  assert.doesNotMatch(src, /opts\(\s*['"`]runner/);
});

// A command already ran when its output comes back, so a changed copy stops the run instead of running it again.
// R5: the second runner gets the same call id, so the CLI prints the stored line again and the command ran once.
test('a runner that changes the stdout it reports stops the run after 2 merge runners that print the same line', async () => {
  const { log, result } = await run({ reply: (out, sent) => (sent.startsWith('harness merge r1 W2 ') ? out.replace('"ledger":"r1-W2-', '"ledger":"r1-W3-') : undefined) });
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error OFP:merge$/);
  const merges = log.filter((l) => l.cmd.startsWith('harness merge r1 W2 '));
  assert.equal(merges.length, 2);
  assert.equal(merges[0].stdout, merges[1].stdout);
});

test('S1: a note after the record JSON line and a first non-JSON merge stdout do not stop the run, and the merge gets 2 runners with the same --call', async () => {
  let noted = false, merged = 0;
  const { log, result } = await run({
    reply: (out, sent) => {
      if (sent.startsWith('harness record ') && !noted) { noted = true; return `${out.trim()}\nNote: I ran it once.\n`; }
      if (sent.startsWith('harness merge ') && !merged++) return 'not json';
      return undefined;
    },
  }, [['W2']]);
  assert.equal(result.status, 'done');
  assert.ok(noted);
  assert.ok(log.every((l) => /^harness .* --call r1\.\d+\.\d+ --fp [0-9a-f]+$/.test(l.sent)));
  const merges = log.filter((l) => l.cmd.startsWith('harness merge '));
  assert.equal(merges.length, 2);
  assert.equal(merges[0].call, merges[1].call);
});

// Run direct-mode-202612082132: finish ran, then its runner retyped the long line and dropped fp, exit and ofp.
test('a runner that drops fp, exit and ofp from the finish line gets the stored line with --replay, and finish runs once', async () => {
  let dropped = 0;
  const { log, result } = await run({
    reply: (out, sent) => (sent.startsWith('harness finish ') && !dropped++ ? out.replace(/,"fp":"[0-9a-f]+","exit":\d+,"ofp":"[0-9a-f]+"\}/, '}') : undefined),
  });
  assert.equal(dropped, 2);
  assert.equal(result.status, 'done');
  const finishes = log.filter((l) => l.cmd.startsWith('harness finish '));
  assert.deepEqual(finishes.map((l) => l.cmd.endsWith(' --replay')), [false, true]);
  assert.equal(finishes[0].call, finishes[1].call);
  assert.equal(finishes[1].stdout, finishes[0].stdout);
});

test('an empty stdout from both runners of a merge stops the run with NOJSON:merge after exactly 2 runners', async () => {
  const { log, result } = await run({ reply: (out, sent) => (sent.startsWith('harness merge ') ? '' : undefined) });
  assert.equal(result.status, 'failed');
  assert.match(retroCmd(log), /--error NOJSON:merge$/);
  assert.equal(log.filter((l) => l.cmd.startsWith('harness merge ')).length, 2);
});
