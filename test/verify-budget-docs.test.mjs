// S6, S7: the prompts and the README say that tests never sleep or reach the network, that the proposer never raises the verify budget, and that every merge runs verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('S6: the prompts keep tests from sleeping and the proposer from raising the verify budget', () => {
  const implementer = readFileSync(join(ROOT, 'agents', 'implementer.md'), 'utf8');
  assert.match(implementer, /never sleeps real time or reaches the network/);
  assert.match(implementer, /patches the clock, the sleep or the client instead/);
  const proposer = readFileSync(join(ROOT, 'agents', 'proposer.md'), 'utf8');
  assert.match(proposer, /never propose raising `merge\.verify_max_seconds` for the verify-slow pattern/i);
});

test('S7: the README says every merge runs verify', () => {
  const lines = readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith('- **A failed check undoes the merge.**'));
  assert.notEqual(start, -1, 'merge bullet found');
  let end = start + 1;
  while (end < lines.length && lines[end] !== '' && !lines[end].startsWith('- ')) end++;
  const paragraph = lines.slice(start, end).join('\n');
  assert.match(paragraph, /every merge runs/);
  assert.match(paragraph, /verify budget/);
  assert.doesNotMatch(paragraph, /waits for the end/);
});
