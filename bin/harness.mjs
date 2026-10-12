#!/usr/bin/env node
// Dispatcher: harness <cmd> ...args -> lib/cmd/<cmd>.mjs run(args, {root}).
// A command signals a failed check with process.exitCode = 1. A thrown error prints {error, code?, data?} and exits e.exit, default 1 (P3).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// With --fp a runner copies the output back: it is copy-safe and signed with ofp, the fingerprint of the rest of it.
let sign = JSON.stringify;
const out = (obj) => process.stdout.write(sign(obj) + '\n');
const [cmd, ...args] = process.argv.slice(2);

// R3: --fp is the fingerprint a runner computed for the command it meant to type; a different command is refused before it loads.
let fp;
const at = args.lastIndexOf('--fp');
if (at >= 0) {
  fp = args.splice(at, 2)[1];
  const { canon, fnv, json } = await import('../lib/cmd/args-check.mjs');
  sign = (o) => json({ ...o, ofp: fnv(canon(o)) });
  if (fp !== fnv(canon([cmd, ...args]))) {
    out({ error: 'the command arguments differ from the fingerprint sent with --fp', code: 'TRANSCRIPTION' });
    process.exit(2);
  }
  // R31: @.harness/tmp/<hash>.json is a JSON argument the runner wrote with the Write tool. The hash is of the parsed JSON,
  // so re-escaped text still matches; a missing file or other content means the runner copied it wrong, and nothing runs.
  for (const [i, s] of args.entries()) {
    const m = /^@(\.harness\/tmp\/([0-9a-f]+)\.json)$/.exec(s);
    if (!m) continue;
    let v;
    try { v = JSON.parse(readFileSync(m[1], 'utf8')); } catch {}
    if (v === undefined || fnv(canon(v)) !== m[2]) {
      out({ error: `${m[1]} is missing or its content differs from its hash`, code: 'TRANSCRIPTION' });
      process.exit(2);
    }
    args[i] = JSON.stringify(v);
  }
}
const withFp = (o) => (fp === undefined ? o : { ...o, fp });

// Command name is a trust boundary: only plain names, no path segments.
const file = cmd && /^[a-z][a-z0-9-]*$/.test(cmd) && fileURLToPath(new URL(`../lib/cmd/${cmd}.mjs`, import.meta.url));
if (!file || !existsSync(file)) {
  out(withFp({ error: cmd ? `unknown command: ${cmd}` : 'usage: harness <cmd> ...args' }));
  process.exit(2);
}

const RUN_COMMANDS = ['begin', 'check', 'record', 'merge', 'finish', 'audit', 'retro', 'abandon', 'tokens', 'summary', 'args'];

try {
  const { run } = await import(file);
  out(withFp(await run(args, { root: process.cwd() })));
} catch (e) {
  const code = e.code ?? (e.exit === 2 ? 'USAGE' : 'ERROR');
  // R11: an error of a command that names a run goes to the run dir; the runner sees only its code and id.
  const run = RUN_COMMANDS.includes(cmd) ? (cmd === 'args' ? args[0] === 'run' && args[2] : args[0]) : undefined;
  if (run && /^[\w.-]+$/.test(run)) {
    const { appendJsonl } = await import('../lib/io.mjs');
    const id = `E-${randomBytes(4).toString('hex')}`;
    appendJsonl(join(process.cwd(), '.harness', 'runs', run, 'errors.jsonl'),
      { id, at: new Date().toISOString(), command: cmd, code, error: e.message, ...(e.data !== undefined && { data: e.data }) });
    out(withFp({ code, command: cmd, error_id: id }));
  } else {
    out(withFp({ error: e.message, ...(e.code !== undefined && { code: e.code }), ...(e.data !== undefined && { data: e.data }) }));
  }
  process.exitCode = e.exit ?? 1;
}
