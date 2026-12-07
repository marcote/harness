// S2: the README says a refuter works only at ultra, and the full row of the level table has none in the refuters column.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const lines = readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n');

test('S2: the README says refuters work only at ultra and the full row has no refuters', () => {
  const principles = lines.filter((line) => line.startsWith('- **'));
  for (const line of principles) {
    assert.doesNotMatch(line, /full[^.]*refuter|refuter[^.]*full/);
  }

  const header = lines.find((line) => line.startsWith('| level |'));
  assert.ok(header, 'level table header found');
  const column = header.split('|').map((cell) => cell.trim()).indexOf('refuters');
  assert.notEqual(column, -1, 'refuters column found');

  const row = lines.find((line) => line.startsWith('| `full` |'));
  assert.ok(row, 'full row found');
  assert.equal(row.split('|')[column].trim(), 'none');
});
