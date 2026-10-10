// harness gate check spec|plan <dir>
import { join } from 'node:path';
import { assertApproved } from '../gate.mjs';

export function run([sub, kind, dir], { root }) {
  if (sub !== 'check' || !['spec', 'plan'].includes(kind) || !dir) {
    throw Object.assign(new Error('usage: harness gate check spec|plan <dir>'), { exit: 2 });
  }
  return { ok: true, ...assertApproved(join(root, dir, `${kind}.json`)) };
}
