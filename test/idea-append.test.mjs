import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validate } from '../lib/validate.mjs';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(new URL('../schemas/intent.schema.json', import.meta.url), 'utf8'));

test('idea append options: destination, outcome and --of', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idea-append-'));
  const h = (...a) => spawnSync('node', [bin, 'intent', ...a], { cwd: dir, encoding: 'utf8' });
  const read = () => readFileSync(join(dir, 'intent.json'), 'utf8');
  const idea = (kind, ...a) => h('append', dir, '--phase', 'idea', '--kind', kind, '--q', 'q', '--answer', 'a', ...a);
  assert.equal(h('init', dir, '--dictation', 'idea x').status, 0);

  const d = idea('assumption', '--destination', 'investigate');
  assert.equal(d.status, 0, d.stdout + d.stderr);
  assert.deepEqual(JSON.parse(d.stdout), { id: 'R1.Q1' });

  const o = idea('assumption', '--of', 'R1.Q1', '--outcome', 'refuted', '--research', 'research/r1.md');
  assert.equal(o.status, 0, o.stdout + o.stderr);
  assert.deepEqual(JSON.parse(o.stdout), { id: 'R2.Q1' });
  const intent = JSON.parse(read());
  const [q1, q2] = intent.rounds.map((r) => r.questions[0]);
  assert.equal(q1.destination, 'investigate');
  assert.deepEqual([q2.of, q2.outcome, q2.research], ['R1.Q1', 'refuted', 'research/r1.md']);
  assert.deepEqual(validate(schema, intent), []);

  const before = read();
  // outcome without --research, destination on a decision, bad values: usage
  assert.equal(idea('assumption', '--of', 'R1.Q1', '--outcome', 'holds').status, 2);
  assert.equal(idea('decision', '--destination', 'accept').status, 2);
  assert.equal(idea('assumption', '--destination', 'maybe').status, 2);
  // spec and plan refuse the new options
  for (const phase of ['spec', 'plan']) {
    for (const o of [['--destination', 'drop'], ['--of', 'R1.Q1'], ['--outcome', 'holds'], ['--research', 'r.md']]) {
      assert.equal(h('append', dir, '--phase', phase, '--q', 'q', '--answer', 'a', ...o).status, 2);
    }
  }
  // unknown --of id
  const bad = idea('assumption', '--of', 'R9.Q1', '--outcome', 'holds', '--research', 'r.md');
  assert.equal(bad.status, 1);
  assert.equal(read(), before);
});
