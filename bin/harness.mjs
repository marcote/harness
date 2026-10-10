#!/usr/bin/env node
// Dispatcher: harness <cmd> ...args -> lib/cmd/<cmd>.mjs run(args, {root}).
// A command signals a failed check with process.exitCode = 1. A thrown error prints {error, code?, data?} and exits e.exit, default 1 (P3).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const [cmd, ...args] = process.argv.slice(2);

// Command name is a trust boundary: only plain names, no path segments.
const file = cmd && /^[a-z][a-z0-9-]*$/.test(cmd) && fileURLToPath(new URL(`../lib/cmd/${cmd}.mjs`, import.meta.url));
if (!file || !existsSync(file)) {
  out({ error: cmd ? `unknown command: ${cmd}` : 'usage: harness <cmd> ...args' });
  process.exit(2);
}

try {
  const { run } = await import(file);
  out(await run(args, { root: process.cwd() }));
} catch (e) {
  out({ error: e.message, ...(e.code !== undefined && { code: e.code }), ...(e.data !== undefined && { data: e.data }) });
  process.exitCode = e.exit ?? 1;
}
