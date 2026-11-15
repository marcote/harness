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

test('S4: redirects hand off instead of naming a command', () => {
  const [spec, plan, run] = ['spec', 'plan', 'run'].map(read);
  const to = (n) => `read \`\${CLAUDE_PLUGIN_ROOT}/skills/${n}/SKILL.md\` and follow it with arguments`;
  // 0: missing constitution.
  assert.ok(spec.includes(`constitution.json\` is missing, read \`\${CLAUDE_PLUGIN_ROOT}/skills/onboard/SKILL.md\` and follow it`));
  // 1: a not-ready idea the user sends back.
  assert.ok(spec.includes(`go back to the idea skill (recommended) or continue. Go back: ${to('idea')} \`<slug>\``));
  // 2: plan with an unapproved or changed spec.
  assert.ok(plan.includes(`show the error and ${to('spec')} \`<slug>\` (then the change`));
  // 3: spec gap and spec-only correction: amend mode, then plan through the gate 1 handoff.
  assert.ok(plan.includes(`${to('spec')} \`<slug> <the gap in one line>\``));
  assert.ok(plan.includes(`${to('spec')} \`<slug> <the change in one line>\``));
  assert.equal(plan.split('(amend mode); the spec gate 1 handoff then reaches this skill again').length, 3);
  // 4: run gate-check failure by code.
  assert.ok(run.includes(`\`UNAPPROVED\` or \`CHANGED\` on the spec: ${to('spec')} \`<slug>\``));
  assert.ok(run.includes(`\`SPEC_CHANGED\`: ${to('plan')} \`<slug>\``));
  // 5: after harness abandon, plan (or spec amend mode).
  assert.equal(run.split(`harness abandon <run>\`, then ${to('plan')} \`<slug>\``).length, 3);
  assert.ok(run.includes(`${to('spec')} \`<slug> <change>\`, plus the level word of this call when it had one (amend mode)`));
  for (const s of [spec, plan, run]) assert.doesNotMatch(s, /(?:tell|ask) the user to run `\/harness:/);
});
