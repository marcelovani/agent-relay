import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// The newest v* tag by version, e.g. v1.10.0 after v1.9.0.
export function newestTag(repo) {
  return git(repo, 'tag', '--list', 'v*', '--sort=-v:refname').split('\n')[0] || null;
}

function currentTag(repo) {
  try {
    return git(repo, 'describe', '--tags', '--exact-match', 'HEAD');
  } catch {
    return null;
  }
}

function lastCheck(stampFile) {
  try {
    return Number(readFileSync(stampFile, 'utf8')) || 0;
  } catch {
    return 0;
  }
}

// On the release channel, moves the relay's own copy to the newest v* tag, at most
// once a day unless forced. The main channel never moves: it follows its branch.
// Never touches a copy with local changes. Returns a one-line note, or null when
// there is nothing to say. Never throws: an update problem must not stop a relay.
export function maybeUpdate({ repo, channel, stampFile, force = false, now = Date.now() }) {
  if (channel !== 'release') return null;
  if (!force && now - lastCheck(stampFile) < DAY_MS) return null;
  // Only a clone of its own moves. A plugin install runs from the plugin's folder:
  // Claude Code's plugin updates keep that current, so there is nothing to do.
  try {
    if (realpathSync(git(repo, 'rev-parse', '--show-toplevel')) !== realpathSync(repo)) return null;
  } catch {
    return null;
  }
  try {
    mkdirSync(dirname(stampFile), { recursive: true });
    writeFileSync(stampFile, String(now));
    if (git(repo, 'status', '--porcelain')) {
      return 'Agent relay: skipped the update check, because the relay folder has local changes.';
    }
    git(repo, 'fetch', '--tags', '--quiet', 'origin');
    const latest = newestTag(repo);
    if (!latest || latest === currentTag(repo)) return force ? `Agent relay is up to date (${latest ?? 'no release yet'}).` : null;
    git(repo, 'checkout', '--quiet', '--detach', latest);
    return `Agent relay updated to ${latest}. Start a new session to load its skills.`;
  } catch {
    return 'Agent relay: could not check for an update (offline, or no access to its repository).';
  }
}
