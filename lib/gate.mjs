import { readJson, sha256Artifact } from './io.mjs';

// R7: an artifact is usable only while its stored hash equals the hash of its current content.
export function assertApproved(path) {
  const obj = readJson(path);
  const current = sha256Artifact(obj);
  const approved = obj.approved?.sha256 ?? null;
  if (approved === current) return { approved, current };
  const code = approved ? 'CHANGED' : 'UNAPPROVED';
  throw Object.assign(new Error(`${path} is ${code === 'CHANGED' ? 'changed after approval' : 'unapproved'}`), {
    code, approved, current, exit: 1, data: { approved, current },
  });
}
