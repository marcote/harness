import { match, readEntry, resolve, counts } from '../memory.mjs';

const usage = (msg) => Object.assign(new Error(msg), { exit: 2 });

export function run([sub, ...args], { root }) {
  if (sub === 'match' && args.length) return match(root, args);
  if (sub === 'show' && args.length === 1) {
    const e = readEntry(root, args[0]);
    return { dictation: resolve(root, e), evidence: e.evidence }; // R112
  }
  if (sub === 'counts' && !args.length) return counts(root);
  throw usage('usage: harness memory match <files...> | show <id> | counts');
}
