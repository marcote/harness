import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJsonl } from '../lib/io.mjs';

test('S2: readJsonl returns the 2 parsed objects of a 2-line jsonl file and [] for a missing path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rj-'));
  const f = join(dir, 'a.jsonl');
  writeFileSync(f, '{"a":1}\n\n{"b":2}\n');
  assert.deepEqual(readJsonl(f), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(readJsonl(join(dir, 'missing.jsonl')), []);
});

test('S3: render.mjs, memory.mjs, audit.mjs and args.mjs import readJsonl from io.mjs', () => {
  for (const f of ['lib/render.mjs', 'lib/cmd/memory.mjs', 'lib/cmd/audit.mjs', 'lib/cmd/args.mjs']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(src, /import \{[^}]*\breadJsonl\b[^}]*\} from '\.{1,2}\/io\.mjs'/, f);
  }
});
