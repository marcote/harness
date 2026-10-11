// harness gate check spec|plan <dir>
import { join } from 'node:path';
import { assertApproved } from '../gate.mjs';
import { readJson } from '../io.mjs';

export function run([sub, kind, dir], { root }) {
  if (sub !== 'check' || !['spec', 'plan'].includes(kind) || !dir) {
    throw Object.assign(new Error('usage: harness gate check spec|plan <dir>'), { exit: 2 });
  }
  const ok = assertApproved(join(root, dir, `${kind}.json`));
  // J1: a plan approved for an earlier version of the spec is stale after an amendment.
  if (kind === 'plan') {
    const want = readJson(join(root, dir, 'spec.json')).approved?.sha256, got = readJson(join(root, dir, 'plan.json')).spec?.sha256;
    if (got !== want) throw Object.assign(new Error(`${dir}/plan.json was made for another version of the spec: run /harness:plan again`), { code: 'SPEC_CHANGED', exit: 1, data: { spec: want, plan: got } });
  }
  return { ok: true, ...ok };
}
