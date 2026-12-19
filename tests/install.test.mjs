import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers.mjs';

const folder = realpathSync(dirname(dirname(fileURLToPath(import.meta.url))));

// These run install.sh from this checkout, so they default to the main channel:
// the release channel would move the checkout itself to a tag. update.test.mjs
// covers the release channel on a throwaway clone.
function install(home, script, args = []) {
  if (!args.includes('--channel')) args = [...args, '--channel', 'main'];
  return execFileSync('bash', [script, ...args], {
    env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

const links = (home) => ['.agents', '.claude'].map((agent) => join(home, agent, 'skills', 'agent-relay'));

test('install links both skills to this folder and writes the config', (t) => {
  const home = tempDir(t);
  install(home, join(folder, 'install.sh'), ['--chats-dir', join(home, 'chats'), '--name', "Sam O'Neil"]);
  for (const link of links(home)) {
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(realpathSync(link), join(folder, 'skills', 'agent-relay'));
  }
  const config = JSON.parse(readFileSync(join(home, '.config', 'agent-relay', 'config.json'), 'utf8'));
  assert.equal(realpathSync(config.chatsDir), realpathSync(join(home, 'chats')));
  assert.equal(config.developer, "Sam O'Neil");
  assert.equal(realpathSync(config.relayPath), join(folder, 'relay.mjs'));
});

test('re-running through the installed link keeps the settings and does not loop', (t) => {
  const home = tempDir(t);
  install(home, join(folder, 'install.sh'), ['--chats-dir', join(home, 'chats'), '--name', 'Sam']);
  install(home, join(folder, 'install.sh'));
  for (const link of links(home)) assert.equal(realpathSync(link), join(folder, 'skills', 'agent-relay'));
  const config = JSON.parse(readFileSync(join(home, '.config', 'agent-relay', 'config.json'), 'utf8'));
  assert.equal(config.developer, 'Sam');
});

test('an existing skill folder is backed up outside the skills folders', (t) => {
  const home = tempDir(t);
  const [codexSkill] = links(home);
  mkdirSync(codexSkill, { recursive: true });
  writeFileSync(join(codexSkill, 'SKILL.md'), 'old skill');
  install(home, join(folder, 'install.sh'));
  assert.equal(realpathSync(codexSkill), join(folder, 'skills', 'agent-relay'));
  assert.deepEqual(readdirSync(dirname(codexSkill)), ['agent-relay', 'relay-chat']);
  const backups = join(home, '.config', 'agent-relay', 'backups');
  const [backup] = readdirSync(backups);
  assert.match(backup, /^agent-relay-from-agents-\d{14}$/);
  assert.equal(readFileSync(join(backups, backup, 'SKILL.md'), 'utf8'), 'old skill');
});

test('a broken config file stops the install with a plain message', (t) => {
  const home = tempDir(t);
  mkdirSync(join(home, '.config', 'agent-relay'), { recursive: true });
  writeFileSync(join(home, '.config', 'agent-relay', 'config.json'), '{');
  assert.throws(() => install(home, join(folder, 'install.sh')), (error) => /not valid JSON/.test(error.stderr));
  assert.ok(!existsSync(links(home)[0]));
});

test('a new chats folder is private', (t) => {
  const home = tempDir(t);
  install(home, join(folder, 'install.sh'), ['--chats-dir', join(home, 'chats')]);
  assert.equal(statSync(join(home, 'chats')).mode & 0o777, 0o700);
});

test('install also links the relay-chat skill for both agents', (t) => {
  const home = tempDir(t);
  install(home, join(folder, 'install.sh'));
  for (const agent of ['.agents', '.claude']) {
    const link = join(home, agent, 'skills', 'relay-chat');
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(realpathSync(link), join(folder, 'skills', 'relay-chat'));
    assert.ok(existsSync(join(link, 'SKILL.md')));
  }
});

test('a re-run keeps config keys it does not manage, and the channel', (t) => {
  const home = tempDir(t);
  install(home, join(folder, 'install.sh'));
  const file = join(home, '.config', 'agent-relay', 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...config, presets: { light: {} } }));
  execFileSync('bash', [join(folder, 'install.sh')], { env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, stdio: 'pipe' });
  const after = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(after.presets, { light: {} });
  assert.equal(after.channel, 'main');
});

test('a config from before channels stays on main', (t) => {
  const home = tempDir(t);
  const file = join(home, '.config', 'agent-relay', 'config.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ chatsDir: join(home, 'chats'), developer: 'Sam' }));
  execFileSync('bash', [join(folder, 'install.sh')], { env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, stdio: 'pipe' });
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).channel, 'main');
});
