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

test('S1: the parallel and level tests carry no dead code', () => {
  const s9 = readFileSync(join(root, 'test/s9-parallel.test.mjs'), 'utf8');
  const s14 = readFileSync(join(root, 'test/s14-level.test.mjs'), 'utf8');
  for (const src of [s9, s14]) {
    assert.match(src, /assert\.equal\(result\.status, 'done'/);
    assert.doesNotMatch(src, /result\.summary/);
  }
  const fsImport = s9.match(/import \{([^}]*)\} from 'node:fs';/);
  assert.ok(fsImport);
  assert.doesNotMatch(fsImport[1], /writeFileSync/);
});

test('S4: the lessons parse catch of lib/cmd/merge.mjs carries a ponytail: comment naming the skipped malformed line and its lost measure', () => {
  const lines = readFileSync(join(root, 'lib/cmd/merge.mjs'), 'utf8').split('\n');
  const i = lines.findIndex((l) => l.includes('const parse = '));
  assert.notEqual(i, -1);
  const block = [lines[i - 1] ?? '', lines[i]].join('\n');
  assert.match(block, /ponytail:/);
  assert.match(block, /malformed lessons line is skipped, so its measure is lost/);
});
