import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

test('S3: the goal skill follows the spec, plan and run skills in order with its overrides', () => {
  const skill = readFileSync(join(ROOT, 'skills/goal/SKILL.md'), 'utf8');
  // 0: the 3 skills by path, in order.
  const at = ['skills/spec/SKILL.md', 'skills/plan/SKILL.md', 'skills/run/SKILL.md'].map((p) => skill.indexOf(`\${CLAUDE_PLUGIN_ROOT}/${p}`));
  assert.ok(at.every((i) => i >= 0), 'names the 3 skill paths');
  assert.ok(at[0] < at[1] && at[1] < at[2], 'in order spec, plan, run');
  // 1: the recommended answer, recorded with --auto.
  assert.match(skill, /recommended answer/);
  assert.match(skill, /harness intent append [^\n]*--auto/);
  // 2: the constitution level unless the last word is lite, full or ultra.
  assert.match(skill, /constitution `level`/);
  assert.match(skill, /`lite`, `full` or `ultra`/);
  // 3: fence amendment through harness fence, up to the file cap.
  assert.match(skill, /harness fence <run> <item> --add <files> --by <returned id>/);
  assert.match(skill, /FENCE_CAP/);
  // 4: the 4 stop classes stop the run and wait for the user.
  assert.match(skill, /`permission`, `security`, `irreversible` or `outside_worktree`[^\n]*wait/);
  // The feature is goal mode, never auto mode (D4).
  assert.doesNotMatch(skill, /auto mode/);
});

test('S10: goal mode never runs idea', () => {
  const goal = readFileSync(join(ROOT, 'skills/goal/SKILL.md'), 'utf8');
  // 0: the goal skill never reads the idea skill file.
  assert.doesNotMatch(goal, /skills\/idea\/SKILL\.md/);
  // 1: a not-ready idea stops goal mode and shows the open items of its card.
  assert.match(goal, /not-ready idea stops goal mode[^\n]*open items of its card/);
});

test('S2: plan step 6 lists a note without asking and the goal skill stops on a gap, not on a note', () => {
  const plan = readFileSync(join(ROOT, 'skills/plan/SKILL.md'), 'utf8');
  const goal = readFileSync(join(ROOT, 'skills/goal/SKILL.md'), 'utf8');
  assert.match(plan, /a `note` needs none, so list it without asking/);
  assert.match(goal, /kind `gap` stops goal mode/);
  assert.match(goal, /kind `note` does not stop goal mode/);
});
