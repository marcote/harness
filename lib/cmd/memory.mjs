import { join, resolve as resolvePath } from 'node:path';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { paths, readJsonl } from '../io.mjs';
import { all, match, readEntry, resolve, counts, close } from '../memory.mjs';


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
    // R5: the open concern entries of the run, which the final reviewer rules resolved or not applicable.
    const concerns = all(root).filter((e) => e.kind === 'concern' && e.status === 'open' && e.origin?.run === args[0] && e.origin.item !== 'final').map((e) => e.id);
    // F10: final lists the open final-origin entries (a failed final wave left them); the final reviewer does not triage them.
    return { ids: open.filter((e) => e.origin.item !== 'final' && !triaged.has(e.id)).map((e) => e.id), final: open.filter((e) => e.origin.item === 'final').map((e) => e.id), concerns };
  }
  // R6: validate every id and the reason before the first write, so a bad id changes nothing.
  if (sub === 'close') {
    const i = args.indexOf('--reason-file');
    const ids = args.filter((a, j) => a !== '--reason-file' && j !== i + 1);
    const f = i >= 0 ? resolvePath(root, args[i + 1] ?? '') : null;
    const reason = f && existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8').trim() : '';
    if (ids.length && reason) {
      // R6: an unknown id is bad usage (exit 2), where readEntry alone exits 1.
      const entries = ids.map((id) => { try { return readEntry(root, id); } catch (e) { throw Object.assign(e, { exit: 2 }); } });
      // later-f6ad51e5: a closed entry keeps the reason it was closed with.
      const closed = entries.filter((e) => e.status !== 'open').map(({ id, status, reason }) => ({ id, status, reason }));
      if (closed.length) throw Object.assign(new Error(`not open, nothing closed: ${closed.map((e) => e.id).join(', ')}`), { code: 'NOT_OPEN', exit: 1, data: closed });
      ids.forEach((id) => close(root, id, reason));
      return { closed: ids };
    }
  }
  throw Object.assign(new Error('usage: harness memory match <files...> | show <id> | counts | minors <run> | close <ids...> --reason-file <file>'), { exit: 2 });
}
