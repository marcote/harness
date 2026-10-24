import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const bin = new URL('../bin/harness.mjs', import.meta.url).pathname;

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'idea-card-'));
  const h = (...a) => spawnSync('node', [bin, 'intent', ...a], { cwd: dir, encoding: 'utf8' });
  const idea = (kind, ...a) => h('append', dir, '--phase', 'idea', '--kind', kind, '--q', 'q', '--answer', 'a', ...a);
  const card = () => JSON.parse(h('card', dir).stdout);
  const c = (n) => ({ kind: 'cheaper', challenge: `c${n}`, evidence: [{ file: 'lib/a.mjs', lines: '1-5' }], question: `q${n}?`, recommended: `r${n}` });
  const pass = (name, n) => { writeFileSync(join(dir, name), JSON.stringify({ challenges: Array.from({ length: n }, (_, i) => c(i + 1)) })); return h('append', dir, '--phase', 'idea', '--kind', 'challenge', '--pass-file', name); };
  assert.equal(h('init', dir, '--dictation', 'idea x').status, 0);
  return { dir, h, idea, card, pass };
}

test('S2: the card counts assumptions by destination and research outcome', () => {
  const { h, dir, idea, card } = setup();
  assert.equal(h('card', join(dir, 'nope')).status, 1);
  idea('assumption', '--destination', 'accept');
  idea('assumption', '--destination', 'investigate');
  idea('assumption');
  idea('decision');
  const first = card();
  assert.deepEqual([first.decisions, first.facts, first.assumptions.destined, first.assumptions.open], [1, 0, 1, 2]);
  assert.deepEqual(first.assumptions.ids, ['R2.Q1', 'R3.Q1']);
  idea('assumption', '--of', 'R2.Q1', '--outcome', 'holds', '--research', 'r.md');
  const second = card();
  assert.deepEqual([second.facts, second.assumptions.open, second.assumptions.ids], [1, 1, ['R3.Q1']]);
});

test('S3: a challenger pass is 1 round and its replies close its challenges', () => {
  const { dir, h, idea, card, pass } = setup();
  assert.equal(pass('p.json', 2).status, 0);
  const intent = JSON.parse(readFileSync(join(dir, 'intent.json'), 'utf8'));
  assert.equal(intent.rounds.length, 1);
  assert.deepEqual(intent.rounds[0].questions.map((q) => [q.kind, typeof q.recommended, 'answer' in q]), [['challenge', 'string', false], ['challenge', 'string', false]]);
  idea('challenge', '--of', 'R1.Q1');
  const one = card();
  assert.deepEqual([one.challenges.answered, one.challenges.open, one.challenges.ids, one.passes], [1, 1, ['R1.Q2'], 1]);
  assert.equal(pass('p2.json', 2).status, 0);
  const two = card();
  assert.deepEqual([two.passes, two.challenges.answered, two.challenges.open, two.challenges.ids, two.ready], [2, 0, 2, ['R3.Q1', 'R3.Q2'], false]);
  const before = readFileSync(join(dir, 'intent.json'), 'utf8');
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ challenges: [{ ...JSON.parse(readFileSync(join(dir, 'p.json'), 'utf8')).challenges[0], evidence: [] }] }));
  assert.equal(h('append', dir, '--phase', 'idea', '--kind', 'challenge', '--pass-file', 'bad.json').status, 1);
  assert.equal(readFileSync(join(dir, 'intent.json'), 'utf8'), before);
});

test('S4: ready needs every assumption settled and the last pass answered', () => {
  const { idea, card, pass } = setup();
  idea('assumption', '--destination', 'investigate');
  assert.equal(card().ready, false);
  idea('assumption', '--of', 'R1.Q1', '--outcome', 'refuted', '--research', 'r.md');
  const done = card();
  assert.deepEqual([done.ready, done.assumptions.open, done.assumptions.destined, done.facts], [true, 0, 1, 0]);
  pass('p.json', 1);
  assert.equal(card().ready, false);
  idea('challenge', '--of', 'R3.Q1');
  assert.equal(card().ready, true);
});
