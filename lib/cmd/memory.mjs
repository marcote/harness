import { match, readEntry, resolve, counts } from '../memory.mjs';


export function run([sub, ...args], { root }) {
  if (sub === 'match' && args.length) return match(root, args);
  if (sub === 'show' && args.length === 1) {
    const e = readEntry(root, args[0]);
    return { dictation: resolve(root, e), evidence: e.evidence }; // R112
  }
  if (sub === 'counts' && !args.length) return counts(root);
  // bin/harness.mjs's catch resets exitCode to 1, so bad usage returns {error} with exitCode 2 instead of throwing.
  process.exitCode = 2;
  return { error: 'usage: harness memory match <files...> | show <id> | counts' };
}
