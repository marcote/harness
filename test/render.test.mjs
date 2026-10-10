import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('render writes HTML with a figure-unavailable note when interfig is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness render '));
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'harness/memory'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ version: 1, tools: { interfig: join(root, 'nope') } }));
  writeFileSync(join(root, 'harness/proposals.json'), JSON.stringify([{ id: 'P-1', target: 'harness', change: 'tighten X', evidence: ['e'], expected_effect: 'fewer Y', status: 'pending' }]));
  writeFileSync(join(root, 'harness/memory/minor-1.json'), JSON.stringify({ id: 'minor-1', kind: 'minor', text: 't', evidence: ['e'], files: [], origin: { by: 'x' }, status: 'open', add_when: 'w' }));
  writeFileSync(join(dir, 'fig.json'), '{"props":{}}');
  writeFileSync(join(dir, 'lint-ignore.json'), JSON.stringify([{ rule: 'L1', pointer: '/goal', reason: 'because Z' }]));
  writeFileSync(join(dir, 'spec.json'), JSON.stringify({ id: 's', goal: { text: 'G' }, figures: ['fig.json'], requirements: [
    { id: 'R1', priority: 'must', text: 'do it' }, { id: 'R2', priority: 'later', text: 'maybe', add_when: 'when asked' }] }));
  const r = spawnSync(process.execPath, [BIN, 'render', 'spec', 'harness/specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: '' } });
  // empty env var is falsy-but-defined: use a broken path instead
  const r2 = spawnSync(process.execPath, [BIN, 'render', 'spec', 'harness/specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: join(root, 'broken') } });
  for (const x of [r, r2]) {
    assert.equal(x.status, 0, x.stdout + x.stderr);
    const html = readFileSync(JSON.parse(x.stdout).path, 'utf8');
    assert.match(html, /Figure unavailable/);
    assert.match(html, /when asked/);       // later requirement with add_when
    assert.match(html, /because Z/);        // lint ignore reason
    assert.match(html, /tighten X/);        // pending proposal
    assert.match(html, /1 minor/);          // open memory counts
  }
});
