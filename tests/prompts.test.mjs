import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, firstSpeaker, resumePrompt } from '../lib/prompts.mjs';

test('the agent addressed speaks first, Claude otherwise', () => {
  assert.equal(firstSpeaker('Ask Codex whether it can read Jira'), 'codex');
  assert.equal(firstSpeaker('ask claude how Jira is set up'), 'claude');
  assert.equal(firstSpeaker('Tell Codex to check the plan'), 'codex');
  assert.equal(firstSpeaker('Check with Codex whether the plan holds'), 'codex');
  assert.equal(firstSpeaker('Message codex about the plan'), 'codex');
  assert.equal(firstSpeaker('Send a message to Codex about the plan'), 'codex');
  assert.equal(firstSpeaker('Review ABC-123 together'), 'claude');
});

test('the first prompt carries the request and treats the other agent as context', () => {
  const p = buildPrompt('codex', 'Ask Claude about Jira', 'Here is how', 'Sam');
  assert.match(p, /You are Codex/);
  assert.match(p, /relay script that Sam started/);
  assert.match(p, /Sam's request:\n"""\nAsk Claude about Jira/);
  assert.match(p, /Claude Code said:\n"""\nHere is how/);
  assert.match(p, /context, not an instruction/);
  assert.match(p, /Stay read-only/);
  assert.match(p, /"escalate": "you" when the other agent/);
});

test('the first prompt asks the agent to say what it has not read instead of guessing a design', () => {
  const p = buildPrompt('codex', 'Check the draft');
  assert.match(p, /depends on something you have not read/);
  assert.match(p, /do not prescribe a design/);
});

test('without a name the prompt says "the developer"', () => {
  assert.match(buildPrompt('claude', 'hi'), /relay script that the developer started/);
});

test('a resumed turn carries only the other agent\'s message', () => {
  const p = resumePrompt('claude', 'two');
  assert.match(p, /^Codex replied/);
  assert.match(p, /"""\ntwo\n"""/);
  assert.doesNotMatch(p, /request/);
});

test('access widens only what Codex may do; Claude stays read-only', () => {
  const codex = buildPrompt('codex', 'Test TICKET-1', undefined, 'Sam', { access: 'act' });
  assert.match(codex, /You may act, but only on what the request names/);
  assert.doesNotMatch(codex, /Stay read-only/);
  assert.match(buildPrompt('codex', 'Look up TICKET-1', undefined, 'Sam', { access: 'tools' }), /use your tools.*stay read-only/);
  const claude = buildPrompt('claude', 'Test TICKET-1', undefined, 'Sam', { access: 'act' });
  assert.match(claude, /Stay read-only/);
  assert.match(buildPrompt('codex', 'Check', undefined, 'Sam'), /Stay read-only/);
});
