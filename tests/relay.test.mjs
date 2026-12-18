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
    models: { claude: { model: 'haiku', effort: 'low' }, codex: { effort: 'low' } },
  });
  assert.match(readFileSync(res.file, 'utf8'), /Claude Code: haiku, low effort\. Codex: default model, low effort\./);
});
