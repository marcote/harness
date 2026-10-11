import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('render spec draws the traceability figure from the spec data and takes the root from the CLI (R86.Q1, R87.Q1)', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness render '));
  // A spec outside harness/specs (the harness's own spec lives in specs/harness): the gate still reads the repo's proposals and memory.
  const dir = join(root, 'specs/s');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'harness/memory'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ version: 1 }));
  writeFileSync(join(root, 'harness/proposals.json'), JSON.stringify([{ id: 'P-1', target: 'harness', change: 'tighten X', evidence: ['e'], expected_effect: 'fewer Y', status: 'pending' }]));
  writeFileSync(join(root, 'harness/memory/minor-1.json'), JSON.stringify({ id: 'minor-1', kind: 'minor', text: 't', evidence: ['e'], files: [], origin: { by: 'x' }, status: 'open', add_when: 'w' }));
  writeFileSync(join(dir, 'lint-ignore.json'), JSON.stringify([{ rule: 'L1', pointer: '/goal', reason: 'because Z' }]));
  writeFileSync(join(dir, 'spec.json'), JSON.stringify({ id: 's', goal: { text: 'G' },
    outcomes: [{ id: 'O1', text: 'stats as JSON' }, { id: 'O2', text: 'nobody tests this' }],
    scenarios: [{ id: 'S1', title: 'every column', then: [] }, { id: 'S2', title: 'orphan', then: [] }],
    requirements: [
      { id: 'R1', area: 'cli', priority: 'must', text: 'do it', serves: ['O1'], scenarios: ['S1'] },
      { id: 'R2', area: 'cli', priority: 'later', text: 'maybe', add_when: 'when asked', serves: ['O1'], scenarios: ['S1'] }] }));
  const r = spawnSync(process.execPath, [BIN, 'render', 'spec', 'specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: join(root, 'nope') } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const html = readFileSync(JSON.parse(r.stdout).path, 'utf8');
  assert.match(html, /<svg /);
  assert.doesNotMatch(html, /Figure unavailable/);
  assert.match(html, /<g class="n" data-id="O1">/);
  assert.match(html, /<g class="n on" data-id="O2">/);   // an outcome no scenario reaches
  assert.match(html, /<g class="n on" data-id="S2">/);   // a scenario without a requirement
  assert.match(html, /data-e="O1&gt;S1"/);
  assert.match(html, /data-e="S1&gt;area:cli"/);
  assert.match(html, />cli \(2\)</);
  assert.match(html, /when asked/);       // later requirement with add_when
  assert.match(html, /because Z/);        // lint ignore reason
  assert.match(html, /tighten X/);        // pending proposal
  assert.match(html, /1 minor/);          // open memory counts
});

test('plan, report and constitution pages show waves, rulings, deviations, retro signals', async () => {
  const { renderPlan, renderReport, renderConstitution } = await import('../lib/render.mjs');
  const root = mkdtempSync(join(tmpdir(), 'harness render '));
  const j = (f, o) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(o)); };
  j(join(root, 'harness/constitution.json'), { version: 7, principles: [{ id: 'P1', rule: 'stdlib only', enforced_by: 'lint', check: 'no deps' }], commands: { test: 'npm test' } });
  j(join(root, 'harness/memory/dev-1.json'), { id: 'dev-1', kind: 'deviation', text: 'skipped R9 on purpose', evidence: ['e'], files: [], origin: { by: 'x', run: 'r1' }, status: 'open' });
  j(join(root, 'harness/memory/dev-0.json'), { id: 'dev-0', kind: 'deviation', text: 'an older run deviation', evidence: ['e'], files: [], origin: { by: 'x', run: 'r0' }, status: 'open' });
  const sd = join(root, 'harness/specs/s');
  j(join(sd, 'plan.json'), { spec: { id: 's' }, items: [
    { id: 'W1', tier: 'unit', model: 'haiku', deliverable: 'first', depends_on: [], covers: ['R1'] },
    { id: 'W2', tier: 'unit', model: 'haiku', deliverable: 'second', depends_on: ['W1'], covers: ['R2'] },
    { id: 'W3', tier: 'unit', model: 'haiku', deliverable: 'third', depends_on: [], covers: ['R3'] }], review_focus: [{ input: 'bad in', expect: 'good out', test_in: 'W2' }] });
  const plan = readFileSync(renderPlan(sd, { waves: [['W1', 'W3'], ['W2']] }), 'utf8');
  assert.match(plan, /Wave 2/); assert.match(plan, /second/); assert.match(plan, /good out/);
  // The waves figure: 1 column per wave, an arrow per depends_on, the critical path highlighted (R87.Q1).
  assert.match(plan, /<g class="n on" data-id="W1">/);
  assert.match(plan, /<g class="n" data-id="W3">/);
  assert.match(plan, /<path class="on" data-e="W1&gt;W2"/);
  const rd = join(root, '.harness/runs/r1');
  mkdirSync(rd, { recursive: true });
  writeFileSync(join(rd, 'ledger.jsonl'), JSON.stringify({ item: 'W1', status: 'done', commit: 'abcdef123', concerns: [], rulings: [{ id: 'RU-1', ruling: 'accept', why: 'reason A', cost_if_wrong: 'costs a day', deviation: true }] }) + '\n');
  writeFileSync(join(root, 'harness/lessons.jsonl'), JSON.stringify({ run: 'r1', signals: [{ signal: 'rework', value: 3, threshold: 2, crossed: true }] }) + '\n');
  const rep = readFileSync(renderReport(rd), 'utf8');
  // A trailing slash on the run dir still names the run and finds the root (lessons, memory).
  const slash = readFileSync(renderReport(rd + '/'), 'utf8');
  assert.match(slash, /run <span class="mono">r1<\/span>/);
  assert.match(slash, /rework/);
  assert.match(rep, /costs a day/);            // R38
  assert.match(rep, /rework/); assert.match(rep, /<td>3<\/td>/); assert.match(rep, /<td>2<\/td>/); // R88
  assert.match(rep, /reason A/); assert.match(rep, /skipped R9 on purpose/); // R131
  assert.match(rep, /2 deviation/);            // R111: the open backlog counts the whole project
  assert.doesNotMatch(rep, /an older run deviation/);
  assert.equal(rep.split('<h2>Deviations</h2>')[1].split('<h2>')[0].match(/<tr>/g).length, 2); // header + 1 row: the ruling is not listed twice
  const con = readFileSync(renderConstitution(root), 'utf8');
  assert.match(con, /stdlib only/); assert.match(con, /npm test/);
});
