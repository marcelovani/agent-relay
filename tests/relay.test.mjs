import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runRelay } from '../lib/relay.mjs';
import { fake, quiet, tempDir } from './helpers.mjs';

const relay = (request, opts) => runRelay(request, { developer: 'Sam', log: quiet, ...opts });

test('records each turn as it happens and closes when an agent is blocked', async (t) => {
  const dir = tempDir(t);
  const claude = fake([{ message: 'Jira is the Atlassian MCP.', status: 'continue' }]);
  const codex = fake([{ message: 'Codex has no atlassian server; Sam must log in.', status: 'blocked' }]);
  const send = codex.send;
  codex.send = async (prompt) => {
    const partial = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
    assert.match(partial, /status: open/);
    assert.match(partial, /Jira is the Atlassian MCP\./);
    return send(prompt);
  };
  const res = await relay('Ask Claude how Jira is connected', { chatsDir: dir, adapters: { claude, codex } });

  assert.equal(res.status, 'blocked');
  const md = readFileSync(res.file, 'utf8');
  assert.match(md, /status: closed/);
  assert.match(md, /## Sam — .*\n\n~~~text\nAsk Claude how Jira is connected/);
  assert.match(md, /## Claude Code — .*\n\n~~~text\nJira is the Atlassian MCP\.\n~~~\n\n\*\*Waiting on:\*\* Codex/);
  assert.match(md, /## Codex — .*\n\n~~~text\nCodex has no atlassian server.*\n~~~\n\n\*\*Waiting on:\*\* Sam/);
  assert.match(md, /## Relay — .*\n\nOutcome: \*\*blocked\*\*/);
  assert.match(codex.sent[0], /Claude Code said:\n"""\nJira is the Atlassian MCP\./);
});

test('later turns resume with only the other agent\'s message', async (t) => {
  const claude = fake([{ message: 'one', status: 'continue' }, { message: 'three', status: 'done' }]);
  const codex = fake([{ message: 'two', status: 'continue' }]);
  const res = await relay('ask claude something', { chatsDir: tempDir(t), adapters: { claude, codex } });

  assert.equal(res.status, 'done');
  assert.doesNotMatch(claude.sent[1], /Sam's request/);
  assert.match(claude.sent[1], /"""\ntwo\n"""/);
  assert.match(readFileSync(res.file, 'utf8'), /three\n~~~\n\n\*\*Waiting on:\*\* None/);
});

test('a first-turn answer still goes to the other agent', async (t) => {
  const codex = fake([{ message: 'Confirmed.', status: 'done' }]);
  const res = await relay('Ask Claude and Codex', {
    chatsDir: tempDir(t), adapters: { claude: fake([{ message: 'Answer.', status: 'done' }]), codex },
  });
  assert.equal(res.status, 'done');
  assert.equal(codex.sent.length, 1);
  assert.match(readFileSync(res.file, 'utf8'), /\*\*Waiting on:\*\* None\n$/);
});

test('stops at the turn limit', async (t) => {
  const loop = () => fake(Array.from({ length: 5 }, () => ({ message: 'more', status: 'continue' })));
  const res = await relay('chat', { chatsDir: tempDir(t), maxTurns: 3, adapters: { claude: loop(), codex: loop() } });
  assert.equal(res.status, 'stopped');
  const md = readFileSync(res.file, 'utf8');
  assert.equal((md.match(/^## (Claude Code|Codex) /gm) || []).length, 3);
  assert.match(md, /## Claude Code — .*\n\n~~~text\nmore\n~~~\n\n\*\*Waiting on:\*\* Sam\n\n---\n\n## Relay/);
});

test('a failing agent still leaves a closed transcript, without the raw error', async (t) => {
  const error = new Error('token=sk-secret-123 not logged in');
  const res = await relay('chat', { chatsDir: tempDir(t), adapters: { claude: fake([error]), codex: fake([]) } });
  assert.equal(res.status, 'failed');
  const md = readFileSync(res.file, 'utf8');
  assert.match(md, /status: closed/);
  assert.match(md, /Outcome: \*\*failed\*\*\. Claude Code could not finish the turn/);
  assert.doesNotMatch(md + res.note, /sk-secret-123/);
});

test('with a one-turn limit a first answer ends the run as done', async (t) => {
  const res = await relay('Ask Claude', { chatsDir: tempDir(t), maxTurns: 1, adapters: { claude: fake([{ message: 'Answer.', status: 'done' }]), codex: fake([]) } });
  assert.equal(res.status, 'done');
  assert.match(readFileSync(res.file, 'utf8'), /Answer\.\n~~~\n\n\*\*Waiting on:\*\* None/);
});

test('a first-turn blocked ends the run without asking the other agent', async (t) => {
  const codex = fake([]);
  const res = await relay('Ask Claude', { chatsDir: tempDir(t), adapters: { claude: fake([{ message: 'Sign in first.', status: 'blocked' }]), codex } });
  assert.equal(res.status, 'blocked');
  assert.equal(codex.sent.length, 0);
});

test('an invalid reply fails without saving the malformed payload', async (t) => {
  const bad = { message: 'Private tool output', status: 'unsupported' };
  const res = await relay('Check an invalid reply', { chatsDir: tempDir(t), adapters: { claude: fake([bad]), codex: fake([]) } });
  assert.equal(res.status, 'failed');
  assert.match(res.note, /invalid structured reply/);
  assert.doesNotMatch(readFileSync(res.file, 'utf8'), /Private tool output/);
});

test('a --cwd that is not a folder is refused before any file is written', async (t) => {
  const dir = tempDir(t);
  await assert.rejects(relay('Ask Claude', { chatsDir: dir, cwd: '/no/such/folder' }), /--cwd is not a folder/);
  assert.deepEqual(readdirSync(dir), []);
});

test('a bad slug is refused before any file is written', async (t) => {
  const dir = tempDir(t);
  await assert.rejects(relay('Ask Claude', { chatsDir: dir, slug: '../outside' }), /for --slug/);
  assert.deepEqual(readdirSync(dir), []);
});

test('a run never overwrites an existing transcript with the same name', async (t) => {
  const chatsDir = tempDir(t);
  const run = (message) => relay('Ask Claude', {
    chatsDir, slug: 'same', adapters: { claude: fake([{ message, status: 'done' }]), codex: fake([{ message: 'Confirmed.', status: 'done' }]) },
  });
  const first = await run('First result');
  const second = await run('Second result');
  const [a, b] = [readFileSync(first.file, 'utf8'), readFileSync(second.file, 'utf8')];
  assert.notEqual(first.file, second.file);
  assert.match(a, /First result/);
  assert.doesNotMatch(a, /Second result/);
  assert.match(b, /Second result/);
  assert.doesNotMatch(b, /First result/);
});

test('the transcript records the model and effort each agent ran with', async (t) => {
  const dir = tempDir(t);
  const claude = fake([{ message: 'ok', status: 'done' }]);
  const codex = fake([{ message: 'agreed', status: 'done' }]);
  const res = await relay('Ask Claude a quick thing', {
    chatsDir: dir,
    adapters: { claude, codex },
    models: { claude: { tier: 'light', model: 'haiku', effort: 'low' }, codex: { tier: 'light', effort: 'low' } },
  });
  assert.match(readFileSync(res.file, 'utf8'), /Claude Code: light \(haiku, low effort\)\. Codex: light \(default model, low effort\), read access\./);
});

// A fake that records the model and effort it was given before each turn.
function tracked(replies) {
  const agent = fake(replies);
  agent.picks = [];
  agent.current = null;
  agent.choose = (pick) => { agent.current = pick; };
  const send = agent.send;
  agent.send = async (prompt) => { agent.picks.push(agent.current?.tier ?? 'start'); return send(prompt); };
  return agent;
}
const light = { claude: { tier: 'light', model: 'haiku', effort: 'low' }, codex: { tier: 'light', effort: 'low' } };

test('"you" raises the other agent a tier before it answers again', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([{ message: 'Looks fine.', status: 'continue' }, { message: 'Checked lines 1-40: fine.', status: 'done' }]);
  const claude = tracked([{ message: 'You did not read the file.', status: 'continue', escalate: 'you' }]);
  const res = await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models: light, maxTurns: 4 });
  assert.equal(res.status, 'done');
  assert.deepEqual(codex.picks, ['start', 'standard']);
  assert.deepEqual(claude.picks, ['start']);
  assert.match(readFileSync(res.file, 'utf8'), /Codex raised to standard \(default model, medium effort\): Claude Code found its last answer not good enough\./);
});

test('"me" repeats the same agent one tier up, and the top tier is the limit', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([
    { message: 'Too hard at this effort.', status: 'continue', escalate: 'me' },
    { message: 'Still unsure.', status: 'continue', escalate: 'me' },
    { message: 'Unsure even now.', status: 'continue', escalate: 'me' },
  ]);
  const claude = tracked([{ message: 'Fine, thanks.', status: 'done' }]);
  const res = await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models: light, maxTurns: 5 });
  assert.deepEqual(codex.picks, ['start', 'standard', 'deep']);
  assert.match(codex.sent[1], /You asked for more effort/);
  assert.equal(claude.sent.length, 1);
  assert.match(claude.sent[0], /Unsure even now\./);
  assert.equal(res.status, 'done');
});

test('"you" on the first turn raises nobody, because the other agent has not answered yet', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([{ message: 'Question for Claude.', status: 'continue', escalate: 'you' }]);
  const claude = tracked([{ message: 'Answer.', status: 'done' }]);
  await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models: light, maxTurns: 2 });
  assert.deepEqual(claude.picks, ['start']);
});

test('an unknown access is refused before anything is written', async (t) => {
  const dir = tempDir(t);
  await assert.rejects(relay('Ask Codex hi', { chatsDir: dir, access: 'write', adapters: { claude: fake([]), codex: fake([]) } }), /Unknown --access/);
  assert.deepEqual(readdirSync(dir), []);
});

test('a done given after a "me" retry still goes to the other agent to check', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([{ message: 'Need more effort.', status: 'continue', escalate: 'me' }, { message: 'Here is the answer.', status: 'done' }]);
  const claude = tracked([{ message: 'Checked: right.', status: 'done' }]);
  const res = await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models: light, maxTurns: 4 });
  assert.equal(claude.sent.length, 1);
  assert.match(claude.sent[0], /Here is the answer\./);
  assert.equal(res.status, 'done');
});

test('"you" on a turn that ends the run raises nobody', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([{ message: 'Answer.', status: 'continue' }]);
  const claude = tracked([{ message: 'Weak, but we are out of time.', status: 'done', escalate: 'you' }]);
  const res = await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models: light, maxTurns: 4 });
  assert.doesNotMatch(readFileSync(res.file, 'utf8'), /raised to/);
});

test('an agent pinned by a flag is never raised', async (t) => {
  const dir = tempDir(t);
  const codex = tracked([{ message: 'Answer.', status: 'continue' }, { message: 'Better answer.', status: 'done' }]);
  const claude = tracked([{ message: 'Not good enough.', status: 'continue', escalate: 'you' }]);
  const models = { claude: light.claude, codex: { tier: 'light', model: 'big-model', effort: 'high', pinned: true } };
  const res = await relay('Ask Codex to check the plan', { chatsDir: dir, adapters: { claude, codex }, models, maxTurns: 4 });
  assert.deepEqual(codex.picks, ['start', 'start']);
  assert.doesNotMatch(readFileSync(res.file, 'utf8'), /raised to/);
});

test('each turn gets the time limit the run was given', async (t) => {
  const limits = [];
  const agent = { session: 's', async send(_prompt, { timeoutMs }) { limits.push(timeoutMs); return { message: 'Answer.', status: 'done' }; } };
  await relay('Ask Claude', { chatsDir: tempDir(t), maxTurns: 1, timeoutMs: 40 * 60 * 1000, adapters: { claude: agent, codex: fake([]) } });
  assert.deepEqual(limits, [40 * 60 * 1000]);
});
