import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers.mjs';

const script = join(dirname(dirname(fileURLToPath(import.meta.url))), 'scripts', 'write-config.mjs');
const run = (file) => execFileSync('node', [script], { env: { ...process.env, RELAY_CONFIG: file }, encoding: 'utf8' });

test('the session hook records relay.mjs and keeps the other settings', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ chatsDir: '/chats', developer: 'Sam' }));
  run(file);
  const config = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(config.chatsDir, '/chats');
  assert.equal(config.developer, 'Sam');
  assert.match(config.relayPath, /relay\.mjs$/);
});

test('the hook creates the config when there is none', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'new', 'config.json');
  mkdirSync(dirname(file), { recursive: true });
  run(file);
  assert.match(JSON.parse(readFileSync(file, 'utf8')).relayPath, /relay\.mjs$/);
});

test('a broken config is left alone', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'config.json');
  writeFileSync(file, '{');
  run(file);
  assert.equal(readFileSync(file, 'utf8'), '{');
});
