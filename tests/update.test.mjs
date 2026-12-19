import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { maybeUpdate } from '../lib/update.mjs';
import { tempDir } from './helpers.mjs';

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], {
  encoding: 'utf8', stdio: 'pipe',
  env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@t' },
}).trim();

// An "origin" with releases v1.0.0 and v1.9.0, and a clone of it on v1.0.0.
function setup(t) {
  const dir = tempDir(t);
  const origin = join(dir, 'origin');
  const clone = join(dir, 'clone');
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  for (const v of ['v1.0.0', 'v1.9.0']) {
    writeFileSync(join(origin, 'version'), v);
    git(origin, 'add', '.');
    git(origin, 'commit', '-qm', v);
    git(origin, 'tag', v);
  }
  execFileSync('git', ['clone', '-q', origin, clone]);
  git(clone, 'checkout', '-q', '--detach', 'v1.0.0');
  return { origin, clone, stampFile: join(dir, 'stamp') };
}

const tagOf = (repo) => git(repo, 'describe', '--tags', '--exact-match', 'HEAD');

test('the release channel moves to the newest release', (t) => {
  const { clone, stampFile } = setup(t);
  const note = maybeUpdate({ repo: clone, channel: 'release', stampFile });
  assert.equal(tagOf(clone), 'v1.9.0');
  assert.match(note, /updated to v1\.9\.0/);
});

test('versions sort as versions, not as text', (t) => {
  const { origin, clone, stampFile } = setup(t);
  writeFileSync(join(origin, 'version'), 'v1.10.0');
  git(origin, 'commit', '-qam', 'v1.10.0');
  git(origin, 'tag', 'v1.10.0');
  maybeUpdate({ repo: clone, channel: 'release', stampFile });
  assert.equal(tagOf(clone), 'v1.10.0');
});

test('it checks at most once a day unless forced', (t) => {
  const { clone, stampFile } = setup(t);
  writeFileSync(stampFile, String(Date.now()));
  assert.equal(maybeUpdate({ repo: clone, channel: 'release', stampFile }), null);
  assert.equal(tagOf(clone), 'v1.0.0');
  maybeUpdate({ repo: clone, channel: 'release', stampFile, force: true });
  assert.equal(tagOf(clone), 'v1.9.0');
});

test('the main channel never moves', (t) => {
  const { clone, stampFile } = setup(t);
  assert.equal(maybeUpdate({ repo: clone, channel: 'main', stampFile, force: true }), null);
  assert.equal(tagOf(clone), 'v1.0.0');
});

test('a copy with local changes is left alone', (t) => {
  const { clone, stampFile } = setup(t);
  writeFileSync(join(clone, 'version'), 'edited');
  assert.match(maybeUpdate({ repo: clone, channel: 'release', stampFile }), /local changes/);
  assert.equal(git(clone, 'rev-parse', 'HEAD'), git(clone, 'rev-parse', 'v1.0.0'));
});

test('an up-to-date copy says nothing unless forced', (t) => {
  const { clone, stampFile } = setup(t);
  git(clone, 'checkout', '-q', '--detach', 'v1.9.0');
  assert.equal(maybeUpdate({ repo: clone, channel: 'release', stampFile }), null);
  assert.match(maybeUpdate({ repo: clone, channel: 'release', stampFile, force: true }), /up to date \(v1\.9\.0\)/);
});

test('a copy that is not a clone, such as a plugin install, is left to the plugin updates', (t) => {
  const dir = tempDir(t);
  assert.equal(maybeUpdate({ repo: dir, channel: 'release', stampFile: join(dir, 'stamp'), force: true }), null);
});

test('an unreachable origin is reported in one line', (t) => {
  const { clone, stampFile } = setup(t);
  git(clone, 'remote', 'set-url', 'origin', join(clone, 'no-such-origin'));
  assert.match(maybeUpdate({ repo: clone, channel: 'release', stampFile }), /could not check/);
  assert.equal(tagOf(clone), 'v1.0.0');
});
