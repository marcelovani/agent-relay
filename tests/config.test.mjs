import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { tempDir } from './helpers.mjs';

test('with no config file it uses generic defaults', (t) => {
  const home = tempDir(t);
  assert.deepEqual(loadConfig({ env: {}, home }), { chatsDir: join(home, 'agent-relay', 'chats'), developer: 'Developer', channel: 'main' });
});

test('the config file sets the chats folder and name', (t) => {
  const home = tempDir(t);
  mkdirSync(join(home, '.config', 'agent-relay'), { recursive: true });
  writeFileSync(join(home, '.config', 'agent-relay', 'config.json'), JSON.stringify({ chatsDir: '/chats', developer: 'Sam' }));
  assert.deepEqual(loadConfig({ env: {}, home }), { chatsDir: '/chats', developer: 'Sam', channel: 'main' });
});

test('environment variables override the config file', (t) => {
  const home = tempDir(t);
  const file = join(home, 'relay.json');
  writeFileSync(file, JSON.stringify({ chatsDir: '/chats', developer: 'Sam' }));
  const env = { RELAY_CONFIG: file, RELAY_CHATS_DIR: '/other', RELAY_DEVELOPER: 'Alex' };
  assert.deepEqual(loadConfig({ env, home }), { chatsDir: '/other', developer: 'Alex', channel: 'main' });
});

test('a broken config file is reported, not ignored', (t) => {
  const home = tempDir(t);
  const file = join(home, 'relay.json');
  writeFileSync(file, '{');
  assert.throws(() => loadConfig({ env: { RELAY_CONFIG: file }, home }), /not valid JSON/);
});

test('only "release" in the config turns on self-update', (t) => {
  const home = tempDir(t);
  const file = join(home, 'relay.json');
  for (const [channel, expected] of [['release', 'release'], ['main', 'main'], ['beta', 'main'], [undefined, 'main']]) {
    writeFileSync(file, JSON.stringify({ channel }));
    assert.equal(loadConfig({ env: { RELAY_CONFIG: file }, home }).channel, expected);
  }
});
