import { join } from 'node:path';
import { paths, readJsonl } from '../io.mjs';
import { all, match, readEntry, resolve, counts } from '../memory.mjs';


export function run([sub, ...args], { root }) {
  if (sub === 'match' && args.length) return match(root, args);
  if (sub === 'show' && args.length === 1) {
    const e = readEntry(root, args[0]);
    // R112. D12: files and add_when too, so an observation used as a dictation keeps where the problem is.
    return { dictation: resolve(root, e), evidence: e.evidence, ...(e.files?.length && { files: e.files }), ...(e.add_when && { add_when: e.add_when }) };
  }
  if (sub === 'counts' && !args.length) return counts(root);
  // R3, R6: the open minor and skipped entries of a run, for the final reviewer to triage by id.
  // R9, R10: not the final reviewer's own entries, nor the ones a final ledger record sent to backlog.
  if (sub === 'minors' && args.length === 1) {
    const f = join(paths(root).runs, args[0], 'ledger.jsonl');
    const triaged = new Set(readJsonl(f).filter((r) => r.item === 'final').flatMap((r) => r.backlog ?? []));
    const open = all(root).filter((e) => ['minor', 'skipped'].includes(e.kind) && e.status === 'open' && e.origin?.run === args[0]);
    // F10: final lists the open final-origin entries (a failed final wave left them); the final reviewer does not triage them.
    return { ids: open.filter((e) => e.origin.item !== 'final' && !triaged.has(e.id)).map((e) => e.id), final: open.filter((e) => e.origin.item === 'final').map((e) => e.id) };
  }
  throw Object.assign(new Error('usage: harness memory match <files...> | show <id> | counts | minors <run>'), { exit: 2 });
}
