// harness workflow <name>
// The Workflow tool loads a scriptPath only from a dir the session can read; the plugin dir often is not one.
// Copies workflows/<name>.mjs of this plugin to .harness/workflows/ (gitignored) and prints {path} for scriptPath.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from '../io.mjs';

export function run([name], { root }) {
  const src = /^[a-z][a-z0-9-]*$/.test(name ?? '') && fileURLToPath(new URL(`../../workflows/${name}.mjs`, import.meta.url));
  if (!src || !existsSync(src)) throw Object.assign(new Error('usage: harness workflow run|spec-check'), { exit: 2 });
  const dir = join(paths(root).dot, 'workflows');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.mjs`);
  copyFileSync(src, path);
  return { path };
}
