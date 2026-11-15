import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (n) => readFileSync(join(ROOT, `skills/${n}/SKILL.md`), 'utf8');
const lastStep = (s, n) => s.split('\n').find((l) => l.startsWith(`${n}. `));

test('S1: spec hands off to plan after gate 1', () => {
  const spec = read('spec');
  // 0: gate 1 approves only on a user message.
  assert.match(spec, /A message that approves: run `harness approve spec/);
  assert.match(lastStep(spec, 15), /never approves a gate/);
  // 1: the last step reads the plan skill with the slug and the level word.
  assert.match(lastStep(spec, 15), /read `\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/plan\/SKILL\.md` and follow it with arguments `<slug>`, plus the level word of this call/);
  // 2: a stop-there approval names the command and stops.
  assert.match(lastStep(spec, 15), /says to stop there[^\n]*`\/harness:plan <slug>` and stop/);
});

test('S2: plan hands off to run after gate 2', () => {
  const plan = read('plan');
  assert.match(plan, /A message that approves: run `harness approve plan/);
  assert.match(lastStep(plan, 8), /never approves a gate/);
  assert.match(lastStep(plan, 8), /read `\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/run\/SKILL\.md` and follow it with arguments `<slug>`, plus the level word of this call/);
  assert.match(lastStep(plan, 8), /says to stop there[^\n]*`\/harness:run <slug>` and stop/);
});

test('S3: idea hands off to spec', () => {
  const idea = read('idea');
  const spec = 'read `${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md` and follow it with arguments `<slug>`';
  // 0: on finish.
  assert.ok(lastStep(idea, 15).includes(`the idea is ready, then ${spec}`));
  // 1: an interrupted spec dir.
  assert.ok(idea.split('\n').find((l) => l.includes('only spec-phase questions')).includes(spec));
  // 2: no line says spec is the user's call.
  assert.doesNotMatch(idea, /user's call/);
});
