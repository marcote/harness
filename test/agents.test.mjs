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
