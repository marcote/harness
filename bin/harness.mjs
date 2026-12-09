#!/usr/bin/env node
// Dispatcher: harness <cmd> ...args -> lib/cmd/<cmd>.mjs run(args, {root}).
// A command signals a failed check with process.exitCode = 1. A thrown error of a run command prints {code, command, error_id} and exits e.exit, default 1;
// other commands print {error, code?, data?}.
// P3 with amendment A1: with --fp the process exits 0 and that exit code goes into the signed JSON body as field exit.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// With --fp a runner copies the output back: it is copy-safe and signed with ofp, the fingerprint of the rest of it.
let sign = JSON.stringify;
const out = (obj) => process.stdout.write(sign(obj) + '\n');
const [cmd, ...args] = process.argv.slice(2);

// R3: --fp is the fingerprint a runner computed for the command it meant to type; a different command is refused before it loads.
// R4: --call <id> is spliced the same way before the check, so the fp covers neither flag.
let call;
const callAt = args.lastIndexOf('--call');
if (callAt >= 0) call = args.splice(callAt, 2)[1];
// --replay prints the stored line of the call and never runs the command: a runner lost fields of that line (NOFP).
const replayAt = args.indexOf('--replay');
const replay = replayAt >= 0;
if (replay) args.splice(replayAt, 1);
let fp;
const at = args.lastIndexOf('--fp');
if (at >= 0) {
  fp = args.splice(at, 2)[1];
  const { canon, fnv, json } = await import('../lib/cmd/args-check.mjs');
  sign = (o) => json({ ...o, ofp: fnv(canon(o)) });
  if (fp !== fnv(canon([cmd, ...args]))) {
    out({ error: 'the command arguments differ from the fingerprint sent with --fp', code: 'TRANSCRIPTION', exit: 2 });
    process.exit(0);
  }
}
// R3: the call id becomes a file name, so it must be <run>.<n>.<n> with the run part a NAME (F15).
if (call !== undefined && !/^[A-Za-z0-9_-]+\.\d+\.\d+$/.test(call)) {
  out(fp === undefined ? { error: 'bad --call id: expected <run>.<n>.<n>' } : { error: 'bad --call id: expected <run>.<n>.<n>', fp, exit: 2 });
  process.exit(fp === undefined ? 2 : 0);
}
// ponytail: .harness/calls is never cleaned, and a process killed between the command and the store runs the command again on a replay;
// upgrade: harness finish or abandon removes .harness/calls/<run>.*, and a store written before the command's side effects.
// Only a signed line (call with --fp, after the check passed) is stored, so a TRANSCRIPTION refusal never is.
const callFile = call !== undefined && fp !== undefined ? join(process.cwd(), '.harness', 'calls', `${call}.json`) : undefined;
if (callFile && existsSync(callFile)) {
  process.stdout.write(readFileSync(callFile));
  process.exit(0);
}
// No stored line: the first runner ran the command without --fp, or never ran it. Nothing runs and nothing is stored.
if (replay) {
  const o = { error: 'no stored line for this --call', code: 'NOREPLAY' };
  out(fp === undefined ? o : { ...o, fp, exit: 1 });
  process.exit(fp === undefined ? 1 : 0);
}
// Prints o with exit: in the body (and fp) with --fp, else as the process exit code.
const finish = (o, exit) => {
  const line = sign(fp === undefined ? o : { ...o, fp, exit }) + '\n';
  process.stdout.write(line);
  if (callFile) {
    mkdirSync(join(callFile, '..'), { recursive: true });
    writeFileSync(callFile, line);
  }
  process.exitCode = fp === undefined ? exit : 0;
};

// Command name is a trust boundary: only plain names, no path segments.
const file = cmd && /^[a-z][a-z0-9-]*$/.test(cmd) && fileURLToPath(new URL(`../lib/cmd/${cmd}.mjs`, import.meta.url));
if (!file || !existsSync(file)) {
  finish({ error: cmd ? `unknown command: ${cmd}` : 'usage: harness <cmd> ...args' }, 2);
  process.exit();
}

const RUN_COMMANDS = ['begin', 'check', 'record', 'merge', 'finish', 'audit', 'retro', 'abandon', 'tokens', 'summary', 'args', 'args-check'];

try {
  const { run } = await import(file);
  const result = await run(args, { root: process.cwd() });
  finish(result, process.exitCode ?? 0);
} catch (e) {
  const code = e.code ?? (e.exit === 2 ? 'USAGE' : 'ERROR');
  // R11: an error of a command that names a run goes to the run dir; the runner sees only its code and id.
  // `tokens estimate` names a spec dir, not a run: its errors stay in the output.
  const run = RUN_COMMANDS.includes(cmd) && !(cmd === 'tokens' && args[0] === 'estimate') ? (cmd === 'args' ? args[0] === 'run' && args[2] : args[0]) : undefined;
  // F16: NAME is the run-id check of every run command; '.' and '..' fail it, so errors.jsonl stays under .harness/runs/<run>.
  if (run && (await import('../lib/git-run.mjs')).NAME.test(run)) {
    const { appendJsonl } = await import('../lib/io.mjs');
    const id = `E-${randomBytes(4).toString('hex')}`;
    appendJsonl(join(process.cwd(), '.harness', 'runs', run, 'errors.jsonl'),
      { id, at: new Date().toISOString(), command: cmd, code, error: e.message, ...(e.data !== undefined && { data: e.data }) });
    finish({ code, command: cmd, error_id: id, ...(e.file && { file: e.file }) }, e.exit ?? 1);
  } else {
    finish({ error: e.message, ...(e.code !== undefined && { code: e.code }), ...(e.data !== undefined && { data: e.data }) }, e.exit ?? 1);
  }
}
