import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../lib/validate.mjs';
import { readJson } from '../lib/io.mjs';

const schema = {
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 2, pattern: '^R' },
    kind: { enum: ['a', 'b'] },
    v: { const: 1 },
    'x/y': { type: 'integer' },
    list: { type: 'array', minItems: 2, items: { type: 'string' } },
    either: { anyOf: [{ type: 'null' }, { type: 'boolean' }] },
  },
};

test('validator reports pointer and message for each failing keyword', () => {
  assert.deepEqual(validate(schema, { id: 'R1' }), []);
  const cases = [
    [{ id: 3 }, '/id', /expected type string/],
    [{}, '', /missing required property id/],
    // The allowed list lets an agent fix the key without reading the schema (smoke 3: the planner read the plugin source).
    [{ id: 'R1', extra: 1 }, '/extra', /unknown property extra; allowed: id, kind, v, x\/y, list, either$/],
    [{ id: 'R1', kind: 'c' }, '/kind', /one of/],
    [{ id: 'R1', v: 2 }, '/v', /must equal 1/],
    [{ id: 'R1', 'x/y': 1.5 }, '/x~1y', /expected type integer/],
    [{ id: 'R1', list: ['a', 2] }, '/list/1', /expected type string/],
    [{ id: 'R1', list: ['a'] }, '/list', /at least 2 items/],
    [{ id: 'R' }, '/id', /at least 2 characters/],
    [{ id: 'X1' }, '/id', /pattern/],
    [{ id: 'R1', either: 'no' }, '/either', /anyOf/],
  ];
  for (const [value, pointer, message] of cases) {
    const errs = validate(schema, value);
    assert.equal(errs.length, 1, JSON.stringify({ value, errs }));
    assert.equal(errs[0].pointer, pointer);
    assert.match(errs[0].message, message);
  }
});

test("the repo's own spec, intent, plan and constitution validate against their schemas", () => {
  const url = (p) => new URL(`../${p}`, import.meta.url);
  for (const [name, file] of [
    ['spec', 'specs/harness/spec.json'],
    ['intent', 'specs/harness/intent.json'],
    ['plan', 'specs/harness/plan.json'],
    ['constitution', 'harness/constitution.json'],
  ]) {
    assert.deepEqual(validate(readJson(url(`schemas/${name}.schema.json`)), readJson(url(file))), [], file);
  }
});

test("S8: harness/constitution.json sets merge.verify_max_seconds to 90 and passes its schema", () => {
  const url = (p) => new URL(`../${p}`, import.meta.url);
  const constitution = readJson(url('harness/constitution.json'));
  assert.equal(constitution.merge.verify_max_seconds, 90);
  assert.deepEqual(validate(readJson(url('schemas/constitution.schema.json')), constitution), []);
});

test('a local $ref resolves against the root $defs, reports nested pointers, and an unknown one throws', () => {
  const schema = { $defs: { src: { type: 'object', properties: { quote: { type: 'string', minLength: 1 } }, additionalProperties: false } },
    type: 'object', properties: { a: { $ref: '#/$defs/src' }, list: { type: 'array', items: { $ref: '#/$defs/src' } } } };
  assert.deepEqual(validate(schema, { a: { quote: 'q' }, list: [{ quote: 'r' }] }), []);
  assert.deepEqual(validate(schema, { list: [{ quote: '' }] }).map((e) => e.pointer), ['/list/0/quote']);
  assert.deepEqual(validate(schema, { a: { other: 1 } }).map((e) => e.pointer), ['/a/other']);
  assert.throws(() => validate({ $ref: '#/$defs/nope' }, {}), /unresolved \$ref/);
});

test('a ledger record with an unknown field fails the closed ledger schema', () => {
  const schema = JSON.parse(readFileSync(new URL('../schemas/ledger-record.schema.json', import.meta.url), 'utf8'));
  const rec = { id: 'r1-W1-x', at: 'x', run: 'r1', item: 'W1', level: 'full', status: 'DONE', findings: [], concerns: [] };
  assert.deepEqual(validate(schema, rec), []);
  assert.deepEqual(validate(schema, { ...rec, commmit: 'abc' }).map((e) => e.pointer), ['/commmit']);
});

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('S5: harness validate checks the role schema and the id prefix', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness s5 '));
  const good = { concern_verdicts: [], spec: { missing: [], extra: [], misunderstood: [] }, issues: [{ id: 'W1-r0-1', severity: 'Minor', file: 'a.mjs', line: 1, what: 'x' }], cannot_verify: [], outside_fence: [] };
  const { issues, ...bad } = good;
  writeFileSync(join(dir, 'review-0.json'), JSON.stringify(good));
  mkdirSync(join(dir, 'copy'));
  writeFileSync(join(dir, 'copy', 'review-0.json'), JSON.stringify(bad));
  const cli = (...a) => { const r = spawnSync(process.execPath, [BIN, 'validate', ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, text: r.stdout }; };

  const a = cli('review-0.json', '--prefix', 'W1-r0-');
  assert.equal(a.code, 0);
  const b = cli('review-0.json', '--prefix', 'W1-p0-');
  assert.equal(b.code, 2);
  assert.match(b.text, /W1-r0-1/);
  const c = cli('copy/review-0.json');
  assert.equal(c.code, 2);
  assert.match(c.text, /missing required property issues/);
});
