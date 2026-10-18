import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sliceLimits } from '../lib/lint-plan.mjs';
import { validate } from '../lib/validate.mjs';

const SCHEMA = JSON.parse(readFileSync(new URL('../schemas/constitution.schema.json', import.meta.url), 'utf8'));

test('sliceLimits returns tokens 100 from the baseline; a project tokens 200 overrides it only', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness slice '));
  assert.deepEqual(sliceLimits(root), { covers: 6, depends_on: 3, files: 8, sentences: 20, breach: 3, tokens: 100 });
  mkdirSync(join(root, 'harness'));
  const project = { plan: { slice: { tokens: 200 } } };
  writeFileSync(join(root, 'harness', 'constitution.json'), JSON.stringify(project));
  assert.deepEqual(sliceLimits(root), { covers: 6, depends_on: 3, files: 8, sentences: 20, breach: 3, tokens: 200 });
  const base = JSON.parse(readFileSync(new URL('../baseline/constitution.json', import.meta.url), 'utf8'));
  base.plan.slice.tokens = 200;
  assert.deepEqual(validate(SCHEMA, base), []);
  assert.deepEqual(validate(SCHEMA, project), []);
  assert.notDeepEqual(validate(SCHEMA, { plan: { slice: { tokens: "x" } } }), []);
});
