import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('S7: goal and run ask the mode question and append Build mode, spec step 15 asks it, the direct skill follows goal with direct, and implementer.md has the empty-fence paragraph', () => {
  const [goal, run, spec, direct, impl] = ['skills/goal', 'skills/run', 'skills/spec', 'skills/direct'].map((d) => read(`${d}/SKILL.md`)).concat(read('agents/implementer.md'));
  // 0: goal and run ask with no mode word, then append Build mode without --auto.
  assert.match(goal, /With no mode word, ask the user first, before the spec skill is read: direct \(recommended\) or planned/);
  assert.match(goal, /recommended answers override below never answers it/);
  assert.match(goal, /harness intent append <dir> --phase plan --q "Build mode" --answer-file <file>`, without `--auto`/);
  assert.match(run, /With no mode word, the first question asks the user direct or planned, a real question with no auto answer, recommending planned when `<dir>\/plan\.json` exists with `approved` set and direct otherwise/);
  assert.match(run, /harness intent append <dir> --phase plan --q "Build mode" --answer-file <file>`, without `--auto`/);
  assert.match(run, /harness plan direct <dir> --by <Build mode id>/);
  // 1: spec step 15 asks the mode question, direct recommended.
  const step15 = spec.split('\n').find((l) => l.startsWith('15. '));
  assert.match(step15, /direct \(recommended\) or planned/);
  assert.match(step15, /--q "Build mode"/);
  assert.match(step15, /harness plan direct <dir> --by <Build mode id>/);
  assert.match(step15, /in goal mode it asks nothing/);
  // 2: the direct skill follows goal with direct and asks no mode question.
  assert.match(direct, /^disable-model-invocation: true$/m);
  assert.match(direct, /skills\/goal\/SKILL\.md` and follow it with arguments `<dictation> direct`, plus the level word of this call/);
  assert.match(direct, /Ask no mode question/);
  // 3: implementer.md has the empty-fence paragraph.
  assert.match(impl, /item with empty `files` and `tests` is a direct item: pick the files yourself, write exactly one acceptance test per scenario at its surface, keep red before green/);
  assert.match(impl, /never touch files under `harness\/`, `\.harness\/` or `idea\/`, or secret files/);
  assert.match(impl, /For a planned item, create exactly `item\.files\.create`/);
});
