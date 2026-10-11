// harness abandon <run>
// J3: drops an unfinished run whose plan changed: its spec branch, item branches and worktrees go, trunk stays as it is.
// The run dir stays as history; with no spec branch, /harness:run treats the run as finished and starts a new one.
import { join } from 'node:path';
import { paths, writeJson } from '../io.mjs';
import { NAME, usage, loadState, withLock, dropRun } from '../git-run.mjs';

export function run([runId], { root }) {
  if (!NAME.test(runId ?? '')) return usage('harness abandon <run>');
  return withLock(root, () => {
    const { spec, slug } = loadState(root, runId);
    const deleted = dropRun(root, spec, slug);
    writeJson(join(paths(root).runs, runId, 'abandoned.json'), { at: new Date().toISOString(), deleted });
    return { abandoned: runId, deleted };
  });
}
