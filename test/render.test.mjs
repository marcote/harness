import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/harness.mjs', import.meta.url));

test('render writes HTML with a figure-unavailable note when interfig is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness render '));
  const dir = join(root, 'harness/specs/s');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'harness/memory'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ version: 1, tools: { interfig: join(root, 'nope') } }));
  writeFileSync(join(root, 'harness/proposals.json'), JSON.stringify([{ id: 'P-1', target: 'harness', change: 'tighten X', evidence: ['e'], expected_effect: 'fewer Y', status: 'pending' }]));
  writeFileSync(join(root, 'harness/memory/minor-1.json'), JSON.stringify({ id: 'minor-1', kind: 'minor', text: 't', evidence: ['e'], files: [], origin: { by: 'x' }, status: 'open', add_when: 'w' }));
  writeFileSync(join(dir, 'fig.json'), '{"props":{}}');
  writeFileSync(join(dir, 'lint-ignore.json'), JSON.stringify([{ rule: 'L1', pointer: '/goal', reason: 'because Z' }]));
  writeFileSync(join(dir, 'spec.json'), JSON.stringify({ id: 's', goal: { text: 'G' }, figures: ['fig.json'], requirements: [
    { id: 'R1', priority: 'must', text: 'do it' }, { id: 'R2', priority: 'later', text: 'maybe', add_when: 'when asked' }] }));
  const r = spawnSync(process.execPath, [BIN, 'render', 'spec', 'harness/specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: '' } });
  // empty env var is falsy-but-defined: use a broken path instead
  const r2 = spawnSync(process.execPath, [BIN, 'render', 'spec', 'harness/specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: join(root, 'broken') } });
  for (const x of [r, r2]) {
    assert.equal(x.status, 0, x.stdout + x.stderr);
    const html = readFileSync(JSON.parse(x.stdout).path, 'utf8');
    assert.match(html, /Figure unavailable/);
    assert.match(html, /when asked/);       // later requirement with add_when
    assert.match(html, /because Z/);        // lint ignore reason
    assert.match(html, /tighten X/);        // pending proposal
    assert.match(html, /1 minor/);          // open memory counts
  }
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
    { id: 'W2', tier: 'unit', model: 'haiku', deliverable: 'second', depends_on: ['W1'], covers: ['R2'] }], review_focus: [{ input: 'bad in', expect: 'good out', test_in: 'W2' }] });
  const plan = readFileSync(renderPlan(sd, { waves: [['W1'], ['W2']] }), 'utf8');
  assert.match(plan, /Wave 2/); assert.match(plan, /second/); assert.match(plan, /good out/);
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

test('render inlines the SVG interfig writes, without its XML prolog (PF1)', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness render ok '));
  // A stand-in interfig: scripts/figure-svg.mjs reads the spec from stdin ('-') and writes the SVG to the out path.
  mkdirSync(join(root, 'fig/scripts'), { recursive: true });
  writeFileSync(join(root, 'fig/scripts/figure-svg.mjs'), "import { readFileSync, writeFileSync } from 'node:fs';\nconst [, , src, out] = process.argv;\nconst spec = JSON.parse(readFileSync(src === '-' ? 0 : src, 'utf8'));\nwriteFileSync(out, `<?xml version=\"1.0\"?><svg id=\"ok\" data-steps=\"${spec.props.steps.length}\"/>`);\n");
  mkdirSync(join(root, 'harness/specs/s/figures'), { recursive: true });
  writeFileSync(join(root, 'harness/constitution.json'), JSON.stringify({ version: 1 }));
  writeFileSync(join(root, 'harness/specs/s/figures/f.json'), JSON.stringify({ props: { steps: [{ id: 'S1' }, { id: 'S2' }] } }));
  writeFileSync(join(root, 'harness/specs/s/spec.json'), JSON.stringify({ id: 's', goal: { text: 'g' }, decisions: [], requirements: [], scenarios: [], figures: ['figures/f.json'], approved: null }));
  const r = spawnSync(process.execPath, [BIN, 'render', 'spec', 'harness/specs/s'], { cwd: root, encoding: 'utf8', env: { ...process.env, HARNESS_INTERFIG: join(root, 'fig') } });
  assert.equal(r.status, 0, r.stdout);
  const html = readFileSync(JSON.parse(r.stdout).path, 'utf8');
  assert.match(html, /<svg id="ok" data-steps="2"\/>/);
  assert.doesNotMatch(html, /<\?xml/);
  assert.doesNotMatch(html, /Figure unavailable/);
});
