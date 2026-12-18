import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeAdapter, codexAdapter, validateReply } from '../lib/agents.mjs';
import { runRelay } from '../lib/relay.mjs';
import { quiet, tempDir } from './helpers.mjs';

test('only {message, status} with a known status is a valid reply', () => {
  assert.deepEqual(validateReply({ message: 'ok', status: 'done' }), { message: 'ok', status: 'done', escalate: 'none' });
  assert.equal(validateReply({ message: 'ok', status: 'done', escalate: 'you' }).escalate, 'you');
  assert.throws(() => validateReply({ message: 'x', status: 'done', escalate: 'up' }), /invalid structured reply/);
  for (const bad of [{ message: '', status: 'done' }, { message: 'x', status: 'maybe' }, { message: 'x', status: 'done', extra: 1 }, null]) {
    assert.throws(() => validateReply(bad), /invalid structured reply/);
  }
});

// A fake `claude`/`codex` executable that checks the read-only flags it is given.
const FAKE_CLI = `#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const args = process.argv.slice(2);
const pair = (flag, value) => assert.equal(args[args.indexOf(flag) + 1], value, flag);
const has = (...items) => items.forEach((item) => assert.ok(args.includes(item), item));
assert.equal(args.at(-2), '--', 'the prompt comes after --');
const codex = args[0] === 'exec';
const resumed = args.includes(codex ? 'resume' : '--resume');
const id = codex ? 'codex-session' : 'claude-session';
if (resumed) assert.ok(args.includes(id));
const reply = { message: id, status: codex && resumed ? 'done' : 'continue' };
if (codex) {
  has('--ignore-user-config', '--ignore-rules', 'approval_policy="never"', 'mcp_servers={}', 'plugins={}', '--skip-git-repo-check', '--json');
  assert.deepEqual(args.filter((a, i) => args[i - 1] === '--disable'), ['apps', 'hooks', 'plugins']);
  if (resumed) has('sandbox_mode="read-only"'); else pair('-s', 'read-only');
  assert.ok(fs.existsSync(args[args.indexOf('--output-schema') + 1]));
  console.log(JSON.stringify({ type: 'thread.started', thread_id: id }));
  fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify(reply));
} else {
  has('--print', '--safe-mode', '--restricted', '--strict-mcp-config', '--no-chrome');
  pair('--permission-mode', 'dontAsk');
  pair('--tools', 'Read,Grep,Glob');
  pair('--allowedTools', 'Read,Grep,Glob');
  pair('--mcp-config', '{"mcpServers":{}}');
  pair('--setting-sources', '');
  pair('--output-format', 'json');
  assert.ok(JSON.parse(args[args.indexOf('--json-schema') + 1]).properties.status);
  console.log(JSON.stringify({ subtype: 'success', session_id: id, structured_output: reply }));
}
`;

test('both CLI adapters keep their session IDs and read-only flags on resume', async (t) => {
  const dir = tempDir(t);
  const script = join(dir, 'fake-agent');
  writeFileSync(script, FAKE_CLI, { mode: 0o700 });
  const res = await runRelay('Exercise both CLI adapters', {
    chatsDir: dir, developer: 'Sam', log: quiet,
    adapters: { claude: claudeAdapter({ bin: script }), codex: codexAdapter({ bin: script }) },
  });
  assert.equal(res.status, 'done');
  const transcript = readFileSync(res.file, 'utf8');
  assert.match(transcript, /Sessions: Claude Code `claude-session`, Codex `codex-session`/);
  assert.equal((transcript.match(/^## (Claude Code|Codex) /gm) || []).length, 4);
});

test('a missing executable fails the turn cleanly', async (t) => {
  const dir = tempDir(t);
  const res = await runRelay('Ask Claude something', {
    chatsDir: dir, developer: 'Sam', log: quiet,
    adapters: { claude: claudeAdapter({ bin: join(dir, 'no-such-cli') }), codex: codexAdapter({ bin: join(dir, 'no-such-cli') }) },
  });
  assert.equal(res.status, 'failed');
  assert.match(res.note, /Claude Code: Unable to start the agent executable/);
});

test('Codex access: read is sandboxed without user config, tools keeps the config read-only, act gets full access', async () => {
  const { mkdtempSync, writeFileSync, chmodSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'codex-args-'));
  const log = join(dir, 'args.txt');
  const bin = join(dir, 'codex');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
console.log(JSON.stringify({ type: 'thread.started', thread_id: 'codex-session' }));
const out = args[args.indexOf('-o') + 1];
fs.writeFileSync(out, JSON.stringify({ message: 'ok', status: 'done' }));
`);
  chmodSync(bin, 0o755);
  const reply = (adapter) => adapter.send('hi', { cwd: dir, timeoutMs: 10000 });
  await reply(codexAdapter({ bin }));
  await reply(codexAdapter({ bin, access: 'act' }));
  await reply(codexAdapter({ bin, access: 'tools' }));
  const [plain, test, tools] = (await import('node:fs')).readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(plain.includes('--ignore-user-config'));
  assert.equal(plain[plain.indexOf('-s') + 1], 'read-only');
  assert.ok(!test.includes('--ignore-user-config'));
  assert.equal(test[test.indexOf('-s') + 1], 'danger-full-access');
  assert.ok(!tools.includes('--ignore-user-config'));
  assert.ok(!tools.includes('mcp_servers={}'));
  assert.equal(tools[tools.indexOf('-s') + 1], 'read-only');
});
