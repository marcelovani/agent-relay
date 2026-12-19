import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// install.sh writes this file. Environment variables override it, and
// command-line flags override both.
export function configPath(env = process.env, home = homedir()) {
  return env.RELAY_CONFIG || join(home, '.config', 'agent-relay', 'config.json');
}

export function loadConfig({ env = process.env, home = homedir() } = {}) {
  const file = configPath(env, home);
  let saved = {};
  if (existsSync(file)) {
    try {
      saved = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`The relay config at ${file} is not valid JSON.`);
    }
  }
  // An empty environment variable counts as unset.
  const developer = (env.RELAY_DEVELOPER?.trim() || saved.developer || '').trim();
  return {
    ...(saved.relayPath ? { relayPath: saved.relayPath } : {}),
    chatsDir: env.RELAY_CHATS_DIR || saved.chatsDir || join(home, 'agent-relay', 'chats'),
    developer: developer || 'Developer',
    // release: move to the newest v* tag by itself. main: follow the branch, never move.
    // An install from before channels existed has none, and keeps following its branch.
    channel: saved.channel === 'release' ? 'release' : 'main',
    ...(saved.presets ? { presets: saved.presets } : {}),
  };
}
