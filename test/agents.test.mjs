// S9: agents write their own output file with the Write tool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'agents');

test('the frontmatter tools of reviewer, refuter, adjudicator, explorer and implementer include Write, and each body says to write exactly 1 output file at the path the prompt gives', () => {
  for (const role of ['reviewer', 'refuter', 'adjudicator', 'explorer', 'implementer']) {
    const text = readFileSync(join(AGENTS, `${role}.md`), 'utf8');
    const tools = text.match(/^tools: (.*)$/m)[1].split(', ');
    assert.ok(tools.includes('Write'), `${role} lists Write`);
    assert.match(text, /exactly 1 output file with the Write tool at the path of the prompt field `out`/, role);
    assert.match(text, new RegExp(`schemas/agents/${role}\\.schema\\.json`), role);
  }
});

test('S4: runner.md says to return the stdout only, with no note', () => {
  assert.match(readFileSync(join(AGENTS, 'runner.md'), 'utf8'), /Return the stdout only, with no note/);
});

test('S3: runner.md frontmatter has omitClaudeMd: true', () => {
  const frontmatter = readFileSync(join(AGENTS, 'runner.md'), 'utf8').split('---')[1];
  assert.ok(frontmatter.split('\n').includes('omitClaudeMd: true'));
});

test('S6: planner.md names plan.slice and says to split a breaching item and to update a contract\'s consumers in the same item or keep the old shape; reviewer.md makes a real run that no longer works on the spec branch after the merge Important; plan SKILL.md step 5 writes a P15 lint-ignore entry with the answer id when the user keeps the item', () => {
  const planner = readFileSync(join(AGENTS, 'planner.md'), 'utf8');
  assert.match(planner, /`plan\.slice`/);
  assert.match(planner, /Split such an item into slices/);
  assert.match(planner, /updates each consumer of it in the same item, or keeps the old shape working/);
  const reviewer = readFileSync(join(AGENTS, 'reviewer.md'), 'utf8');
  assert.match(reviewer, /`Important`:[^\n]*a real run on the spec branch that no longer works after the item merges/);
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'plan', 'SKILL.md'), 'utf8');
  assert.match(skill, /P15 failure[^\n]*split \(recommended\) or keep/);
  assert.match(skill, /"rule": "P15"[^\n]*the answer id that harness intent append printed[^\n]*lint-ignore\.json/);
});

test('S8: plan SKILL.md gate 2 runs harness tokens estimate and asks split or keep for each flagged item; planner.md says to fill context.decisions and context.outcomes', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'plan', 'SKILL.md'), 'utf8');
  assert.match(skill, /harness tokens estimate <dir>[^\n]*each id in its `flagged` list[^\n]*split into smaller buildable slices \(recommended\) or keep/);
  const planner = readFileSync(join(AGENTS, 'planner.md'), 'utf8');
  assert.match(planner, /Fill `context\.decisions` and `context\.outcomes` of each item with the ids/);
});

test('S2: planner.md states the shared test fixture rule and its definition', () => {
  const planner = readFileSync(join(AGENTS, 'planner.md'), 'utf8');
  assert.match(planner, /shared test fixture in the `files\.modify` of every item that changes what the fixture must serve/);
  assert.match(planner, /file under the test dir that is not itself a test file[^\n]*test file that an earlier item owns and later items extend/);
});

test('S2: planner.md says each files.create and files.modify entry is a file path, never a directory or a glob, listed one by one', () => {
  const planner = readFileSync(join(AGENTS, 'planner.md'), 'utf8');
  assert.match(planner, /Each `files\.create` and `files\.modify` entry is a file path, never a directory or a glob[^\n]*lists the files one by one/);
});

test('S6: each agent doc names harness validate on its output file and the retry', () => {
  for (const role of ['reviewer', 'refuter', 'adjudicator', 'explorer', 'implementer']) {
    const text = readFileSync(join(AGENTS, `${role}.md`), 'utf8');
    assert.match(text, /After writing your output file, run `harness validate <out>`/, role);
    assert.match(text, /errors\.jsonl[^\n]*`error_id`[^\n]*rewrite only your output file/, role);
  }
});

test('S5: each agent doc names out in its structured result, and no reviewer, refuter, adjudicator or explorer description says Read-only', () => {
  for (const role of ['reviewer', 'refuter', 'adjudicator', 'explorer', 'implementer']) {
    const text = readFileSync(join(AGENTS, `${role}.md`), 'utf8');
    assert.match(text, /Your structured result holds only [^\n]*and out, the path of the file you wrote, equal to the prompt field `out`/, role);
    assert.match(text, /`NOOUT`[^\n]*write it at `out`/, role);
    if (role !== 'implementer') {
      const desc = text.match(/^description: (.*)$/m)[1];
      assert.doesNotMatch(desc, /Read-only/, role);
      assert.match(desc, /Writes only its output file/, role);
    }
  }
});

test('S7: the researcher and challenger agent files', () => {
  const ch = readFileSync(join(AGENTS, 'challenger.md'), 'utf8');
  const re = readFileSync(join(AGENTS, 'researcher.md'), 'utf8');
  assert.match(ch, /^model: opus$/m);
  assert.match(ch, /Read intent\.json, the code the idea names and `harness\/constitution\.json`/);
  assert.match(ch, /never saw the conversation/);
  assert.match(ch, /Run `harness memory match <files>`[^\n]*Leave out each clash it returns/);
  assert.match(re, /^model: sonnet$/m);
  assert.match(re, /Read only that 1 assumption from intent\.json/);
  assert.match(re, /`file` and `lines`[^\n]*\n[^\n]*refuted/);
  assert.match(re, /return it refuted: `refuted\.why` and `refuted\.evidence`/);
  for (const [text, role] of [[ch, 'challenger'], [re, 'researcher']]) {
    assert.match(text, /^tools: Read, Write, Bash, Glob, Grep$/m, role);
    assert.match(text, /exactly 1 output file with the Write tool at the path of the prompt field `out`/, role);
    assert.match(text, /the only file you write is your output file/, role);
    assert.match(text, /After writing your output file, run `harness validate <out>`/, role);
    assert.match(text, new RegExp(`schemas/agents/${role}\\.schema\\.json`), role);
  }
});

const RUN = readFileSync(join(AGENTS, '..', 'workflows', 'run.mjs'), 'utf8');

test('S4: implementer.md and the workflows/run.mjs implementer prompt both name fix_round, findings, files, ledger and explorer', () => {
  const doc = readFileSync(join(AGENTS, 'implementer.md'), 'utf8');
  for (const name of ['fix_round', 'findings', 'files', 'ledger', 'explorer']) assert.ok(doc.includes(`\`${name}\``), `implementer.md names ${name}`);
  assert.match(RUN, /\.\.\.\(wt\.explorer && \{ explorer: wt\.explorer \}\)/);
  assert.match(RUN, /implementNext\(\{ fix_round: round \+ 1, \.\.\.previous \}/);
  assert.match(RUN, /previous = \{ findings: open, files: [^\n]*, ledger: m\.out\.ledger, ledger_file \}/);
});

test('S8: the refute prompt says to read the files list by absolute path and to use git show only for cited source files', () => {
  assert.ok(RUN.includes('Read the files list directly by its absolute paths.'));
  assert.ok(RUN.includes('Use \\`git show ${ctx.branch}:<path>\\` only for the source files the findings cite'));
  assert.ok(!RUN.includes('Read each file from the branch'));
});

test('S1: implementer.md tells the implementer to grep its own diff for catch and give each hit a rethrow, a record or a ponytail: comment', () => {
  const doc = readFileSync(join(AGENTS, 'implementer.md'), 'utf8');
  for (const s of ['grep your own diff for catch', 'rethrow', 'record', '`ponytail:`']) assert.ok(doc.includes(s), s);
});

test('S3: implementer.md asks for a leftovers check before the first commit of its finish section', () => {
  const doc = readFileSync(join(AGENTS, 'implementer.md'), 'utf8');
  const finish = doc.slice(doc.indexOf('## Finish'));
  const line = 'Before committing, check the diff for leftovers. Every import you added or kept must be used in that file. Delete any function, variable or branch that your change made unreachable or unused, and remove its imports.';
  assert.ok(finish.includes(line));
  assert.ok(finish.indexOf(line) < finish.indexOf('Commit in the worktree'));
});

test('S7: the run skill says the retro output holds only the crossed, not-proposed signals and retro.json the full signal list', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'run', 'SKILL.md'), 'utf8');
  for (const s of ['the retro output holds only the crossed, not-proposed signals', 'the full signal list']) assert.ok(skill.includes(s), s);
});

test('S6: run SKILL.md step 7 reads retro.json only when it exists', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'run', 'SKILL.md'), 'utf8');
  assert.ok(skill.includes('When `.harness/runs/<run>/retro.json` exists, read it with the Read tool'));
});

test('S1: run SKILL.md step 4 offers allow only for class permission or irreversible and the fence amendment, naming the files, for a broken_plan stop with files', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'run', 'SKILL.md'), 'utf8');
  assert.match(skill, /Class `permission` or `irreversible`: allow it/);
  assert.match(skill, /Class `security`, `outside_worktree`, or `broken_plan` without files: change the plan or cancel, with no allow/);
  assert.match(skill, /Class `broken_plan` with files[^\n]*name those files and ask fence amendment or abandon/);
  assert.match(skill, /harness fence <run> <item> --add <files> --by <returned id>/);
});

test('S1: run SKILL.md step 4 amends a fence stop with intent append --auto and harness fence and resumes with no question, and asks fence amendment or abandon on harness fence exit 1', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'run', 'SKILL.md'), 'utf8');
  const step4 = skill.split('\n4. ')[1].split('\n5. ')[0];
  const bullet = step4.split('\n').find((l) => l.includes('Class `broken_plan` with files')) ?? '';
  assert.match(bullet, /--answer-file <file> --auto`, then `harness fence <run> <item> --add <files> --by <returned id>`\. On success, resume with no question/);
  assert.match(bullet, /When `harness fence` exits 1[^\n]*FENCE_CAP[^\n]*FENCE_PATH[^\n]*FENCE_EMPTY[^\n]*ask fence amendment or abandon/);
  assert.match(step4, /except for a fence stop that the auto amendment/);
  const step10 = skill.split('\n10. ')[1];
  assert.match(step10, /each stopped item is a `broken_plan` stop with files[^\n]*go back to step 5/);
});

test('S6: run SKILL.md step 4 resolves a review stop: approve resumes with --resolution final, revert runs harness abandon', () => {
  const skill = readFileSync(join(AGENTS, '..', 'skills', 'run', 'SKILL.md'), 'utf8');
  const step4 = skill.split('\n4. ')[1].split('\n5. ')[0];
  const bullet = step4.split('\n').find((l) => l.includes('Class `review`')) ?? '';
  assert.match(bullet, /Approve[^\n]*--resolution final=<returned id>/);
  assert.match(bullet, /Revert[^\n]*harness abandon <run>/);
});

test('S1: planner.md says to search the tests for assertions on what an item changes and to fence each test file it finds', () => {
  const planner = readFileSync(join(AGENTS, 'planner.md'), 'utf8');
  assert.match(planner, /search the tests for assertions on each [^\n]*the item changes or removes, and list each test file you find in the item `files\.modify`/);
  assert.match(planner, /each file, function, constant, schema, prompt text or count the item/);
  assert.match(planner, /extends the shared test fixture rule/);
});

test('S2: reviewer.md makes untested fix-round paths and unsourced edits to outside tests Important', () => {
  const reviewer = readFileSync(join(AGENTS, 'reviewer.md'), 'utf8');
  assert.match(reviewer, /A branch or cleanup path that the fix round added with no committed test reaching it is Important/);
  assert.match(reviewer, /A removed or loosened assertion in a test file that is not one of the item's own tests is Important, unless a requirement or decision of the spec calls for that edit/);
  assert.match(reviewer, /`Minor`:[^\n]*Broader coverage is Minor, except that a fix-round branch or cleanup path with no committed test is Important/);
});
