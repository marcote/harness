// Probe for assumption A12: a Workflow agentType accepts the scoped name harness:<role>.
// Run it with the Workflow tool in a session started with `claude --plugin-dir <plugin root>`.
// ponytail: no top-level `return` and a typeof guard, because `npm test` (node --test) loads every
// .mjs under test/ and a top-level return is a SyntaxError in Node. The result goes out through log().
// Ceiling: the Workflow result is empty, the evidence is the log line and the agent's resultPreview.
// Upgrade: narrow the npm test glob to test/*.test.mjs, then end with `return { agentType, result }`.
export const meta = {
  name: 'harness-probe-agenttype',
  description: 'Starts harness:runner once and logs its {ok} result. Evidence for assumption A12.',
  whenToUse: 'Only to check that plugin agent types start from a Workflow script.',
};

if (typeof agent === 'function') {
  const result = await agent('Do not run any command. Return ok: true.', {
    agentType: 'harness:runner',
    label: 'probe:runner',
    schema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } }, additionalProperties: false },
  });
  log(JSON.stringify({ agentType: 'harness:runner', result }));
}
