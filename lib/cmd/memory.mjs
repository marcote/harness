import { all, match, readEntry, resolve, counts } from '../memory.mjs';


export function run([sub, ...args], { root }) {
  if (sub === 'match' && args.length) return match(root, args);
  if (sub === 'show' && args.length === 1) {
    const e = readEntry(root, args[0]);
    // R112. D12: files and add_when too, so an observation used as a dictation keeps where the problem is.
    return { dictation: resolve(root, e), evidence: e.evidence, ...(e.files?.length && { files: e.files }), ...(e.add_when && { add_when: e.add_when }) };
  }
  if (sub === 'counts' && !args.length) return counts(root);
  // R3: the open minor entries of a run, for the final reviewer to triage by id.
  if (sub === 'minors' && args.length === 1) return { ids: all(root).filter((e) => e.kind === 'minor' && e.status === 'open' && e.origin?.run === args[0]).map((e) => e.id) };
  throw Object.assign(new Error('usage: harness memory match <files...> | show <id> | counts | minors <run>'), { exit: 2 });
}
