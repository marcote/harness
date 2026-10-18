import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintPlan } from '../lib/lint-plan.mjs';

test('S6: harness lint plan reports no P15 failure for the agent-output-and-test-commits plan', () => {
  const { failures } = lintPlan(new URL('../harness/specs/agent-output-and-test-commits', import.meta.url).pathname);
  assert.deepEqual(failures.filter((f) => f.rule === 'P15'), []);
});
