import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

// Strict: a bad line throws. A missing file reads as [].
export const readJsonl = (path) =>
  existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];

export function writeJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2) + '\n');
}

export function appendJsonl(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(obj) + '\n');
}

// The hash covers the artifact as written by writeJson, with approved set to null.
export const sha256Artifact = (obj) =>
  createHash('sha256').update(JSON.stringify({ ...obj, approved: null }, null, 2) + '\n').digest('hex');

// argv array, never a shell string: paths with spaces pass as-is. Throws on non-zero exit.
// Trailing newline is trimmed so single-value output (hashes, refs) is usable directly.
export const git = (args, { cwd } = {}) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trimEnd();

export const blobOf = (path, { cwd } = {}) => git(['hash-object', '--', path], { cwd });

// R138: harness files live only under harness/ and .harness/.
export function paths(root) {
  const harness = join(root, 'harness');
  const dot = join(root, '.harness');
  return {
    harness,
    dot,
    specs: join(harness, 'specs'),
    memory: join(harness, 'memory'),
    constitution: join(harness, 'constitution.json'),
    glossary: join(harness, 'glossary.json'),
    lessons: join(harness, 'lessons.jsonl'),
    proposals: join(harness, 'proposals.json'),
    lintLog: join(dot, 'lint.jsonl'),
    runs: join(dot, 'runs'),
  };
}
