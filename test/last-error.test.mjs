import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lastError } from './support/last-error.mjs';

test('S9: lastError over an errors.jsonl with 2 entries returns the second, and the git-run, s11, s12 and s13 tests import it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s9 '));
  mkdirSync(join(dir, '.harness/runs/r1'), { recursive: true });
  writeFileSync(join(dir, '.harness/runs/r1/errors.jsonl'), [JSON.stringify({ error: 'first' }), JSON.stringify({ error: 'second' })].join('\n') + '\n');
  assert.equal(lastError(dir, 'r1').error, 'second');
  for (const name of ['git-run', 's11-trunk-moved', 's12-retro', 's13-backlog']) {
    const src = readFileSync(new URL(`./${name}.test.mjs`, import.meta.url), 'utf8');
    assert.match(src, /import \{ lastError \} from '\.\/support\/last-error\.mjs';/, name);
  }
});
