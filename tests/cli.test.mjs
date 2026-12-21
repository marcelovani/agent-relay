import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers.mjs';

const folder = dirname(dirname(fileURLToPath(import.meta.url)));

// install.sh links the folder into the skills directories, so the command line
// must work when run through that link.
test('the command line runs through a symlinked skill folder', (t) => {
  const dir = tempDir(t);
  const config = join(dir, 'config.json');
  writeFileSync(config, JSON.stringify({ chatsDir: '/chats', developer: 'Sam' }));
  symlinkSync(folder, join(dir, 'agent-relay'));
  const out = execFileSync(process.execPath, [join(dir, 'agent-relay', 'relay.mjs'), '--print-config'], {
    env: { ...process.env, RELAY_CONFIG: config, RELAY_CHATS_DIR: '', RELAY_DEVELOPER: '' },
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(out), { configFile: config, chatsDir: '/chats', developer: 'Sam' });
});

test('a missing request is a usage error', (t) => {
  const home = tempDir(t);
  const env = { ...process.env, HOME: home, RELAY_CONFIG: '', RELAY_CHATS_DIR: '', RELAY_DEVELOPER: '' };
  assert.throws(
    () => execFileSync(process.execPath, [join(folder, 'relay.mjs'), '--chats-dir', '/nowhere', '--developer', 'Sam'], { stdio: 'pipe', env }),
    (error) => error.status === 2 && /Provide a request/.test(error.stderr.toString()),
  );
});

test('an unknown --task is a usage error before anything runs', (t) => {
  const home = tempDir(t);
  const env = { ...process.env, HOME: home, RELAY_CONFIG: '', RELAY_CHATS_DIR: '', RELAY_DEVELOPER: '' };
  assert.throws(
    () => execFileSync(process.execPath, [join(folder, 'relay.mjs'), '--task', 'cheap', '--chats-dir', join(home, 'chats'), '--developer', 'Sam', 'Ask Codex hi'], { stdio: 'pipe', env }),
    (error) => error.status === 2 && /Unknown --task "cheap"/.test(error.stderr.toString()),
  );
});

test('a --turn-minutes that is not a positive number is a usage error', (t) => {
  const home = tempDir(t);
  const env = { ...process.env, HOME: home, RELAY_CONFIG: '', RELAY_CHATS_DIR: '', RELAY_DEVELOPER: '' };
  for (const minutes of ['0', '-5', 'long']) {
    assert.throws(
      () => execFileSync(process.execPath, [join(folder, 'relay.mjs'), `--turn-minutes=${minutes}`, '--chats-dir', join(home, 'chats'), '--developer', 'Sam', 'Ask Codex hi'], { stdio: 'pipe', env }),
      (error) => error.status === 2 && /positive number of minutes for --turn-minutes/.test(error.stderr.toString()),
    );
  }
});
