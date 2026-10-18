import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const EMPTY = /\bcatch\s*(?:\([^)]*\))?\s*\{((?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*)\}/g;

// Returns the 1-based lines of empty catch blocks with no ponytail: comment inside or on the line above.
function emptyCatchLines(src) {
  const lines = src.split('\n');
  const hits = [];
  for (const m of src.matchAll(EMPTY)) {
    const line = src.slice(0, m.index).split('\n').length;
    if (!m[1].includes('ponytail:') && !(lines[line - 2] ?? '').includes('ponytail:')) hits.push(line);
  }
  return hits;
}

function mjsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? mjsFiles(p) : p.endsWith('.mjs') ? [p] : [];
  });
}

test('S1: the repo tree has no empty catch without a ponytail: comment, and a bare empty catch is reported with its line', () => {
  const reports = ['lib', 'bin', 'test', 'workflows'].flatMap((d) => mjsFiles(join(root, d)))
    .flatMap((f) => emptyCatchLines(readFileSync(f, 'utf8')).map((l) => `${f.slice(root.length + 1)}:${l}`));
  assert.deepEqual(reports, []);
  assert.deepEqual(emptyCatchLines('const a = 1;\ntry { f(); } ' + 'ca' + 'tch {}'), [2]);
});
