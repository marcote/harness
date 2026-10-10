// Runs a Workflow script the way the runtime does: `export const meta` stripped, body in an async function,
// globals args, agent, parallel, pipeline, phase, log and budget. Every global call is recorded in calls.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const missing = (name) => () => { throw new Error(`wf-stub: no ${name} stub`); };

export async function runWorkflow(path, args, stub = {}) {
  const calls = [];
  const rec = (fn, impl) => (...a) => { calls.push({ fn, args: a }); return impl(...a); };
  const body = readFileSync(path, 'utf8').replace(/^export const meta\b/m, 'const meta');
  // ponytail: parallel and pipeline defaults are guesses at the runtime's shape. Upgrade: pass stub.parallel/pipeline.
  const ctx = vm.createContext({
    args: structuredClone(args),
    agent: rec('agent', stub.agent ?? missing('agent')),
    parallel: rec('parallel', stub.parallel ?? ((fns) => Promise.all(fns.map((f) => f())))),
    pipeline: rec('pipeline', stub.pipeline ?? missing('pipeline')),
    phase: rec('phase', stub.phase ?? (() => {})),
    log: rec('log', stub.log ?? (() => {})),
    budget: stub.budget ?? { spent: () => 0 },
  });
  const result = await vm.runInContext(`(async () => {\n${body}\n})()`, ctx, { filename: path });
  // Results cross back as JSON, as in the runtime; this also drops the vm realm's prototypes.
  return { result: result === undefined ? undefined : JSON.parse(JSON.stringify(result)), calls };
}
