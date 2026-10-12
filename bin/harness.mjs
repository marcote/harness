#!/usr/bin/env node
// Dispatcher: harness <cmd> ...args -> lib/cmd/<cmd>.mjs run(args, {root}).
// A command signals a failed check with process.exitCode = 1. A thrown error prints {error, code?, data?} and exits e.exit, default 1 (P3).
import { existsSync } from 'node:fs';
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
}
const withFp = (o) => (fp === undefined ? o : { ...o, fp });

// Command name is a trust boundary: only plain names, no path segments.
const file = cmd && /^[a-z][a-z0-9-]*$/.test(cmd) && fileURLToPath(new URL(`../lib/cmd/${cmd}.mjs`, import.meta.url));
if (!file || !existsSync(file)) {
  out(withFp({ error: cmd ? `unknown command: ${cmd}` : 'usage: harness <cmd> ...args' }));
  process.exit(2);
}

try {
  const { run } = await import(file);
  out(withFp(await run(args, { root: process.cwd() })));
} catch (e) {
  out(withFp({ error: e.message, ...(e.code !== undefined && { code: e.code }), ...(e.data !== undefined && { data: e.data }) }));
  process.exitCode = e.exit ?? 1;
}
