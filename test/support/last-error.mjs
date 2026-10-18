import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Parsed last entry of <dir>/.harness/runs/<run>/errors.jsonl.
export const lastError = (dir, run) => JSON.parse(readFileSync(join(dir, '.harness/runs', run, 'errors.jsonl'), 'utf8').trim().split('\n').at(-1));
