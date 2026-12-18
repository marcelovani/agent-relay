import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeAdapter, codexAdapter } from '../lib/agents.mjs';
import { DEFAULT_TASK, checkAccess, describeModel, nextTier, resolveModels } from '../lib/models.mjs';
import { tempDir } from './helpers.mjs';

test('each tier picks a preset, old names are aliases, and the default is standard', () => {
  assert.equal(DEFAULT_TASK, 'standard');
  assert.deepEqual(resolveModels({ task: 'light' }), { claude: { tier: 'light', model: 'haiku', effort: 'low' }, codex: { tier: 'light', effort: 'low' } });
  assert.deepEqual(resolveModels({ task: 'test' }), resolveModels({ task: 'light' }));
  assert.deepEqual(resolveModels({ task: 'review' }), resolveModels({ task: 'deep' }));
  assert.deepEqual(resolveModels().claude, { tier: 'standard', model: 'sonnet', effort: 'medium' });
});

test('flags override the preset, and config presets override the defaults', () => {
  const chosen = resolveModels({
    task: 'light',
    presets: { test: { codex: { model: 'cheap-model' } }, docs: { claude: { model: 'haiku' } } },
    overrides: { claude: { effort: 'medium' }, codex: {} },
  });
  assert.deepEqual(chosen.claude, { tier: 'light', model: 'haiku', effort: 'medium', pinned: true });
  assert.deepEqual(chosen.codex, { tier: 'light', model: 'cheap-model', effort: 'low' });
  assert.equal(nextTier('claude', chosen.claude), null);
  assert.deepEqual(resolveModels({ task: 'docs', presets: { docs: { claude: { model: 'haiku' } } } }).claude, { tier: 'docs', model: 'haiku' });
});

test('nextTier climbs light -> standard -> deep and stops at the top or on a custom tier', () => {
  assert.deepEqual(nextTier('claude', { tier: 'light' }), { tier: 'standard', model: 'sonnet', effort: 'medium' });
  assert.deepEqual(nextTier('codex', { tier: 'standard' }), { tier: 'deep', effort: 'high' });
  assert.equal(nextTier('claude', { tier: 'deep' }), null);
  assert.equal(nextTier('claude', { tier: 'docs' }), null);
  assert.deepEqual(nextTier('codex', { tier: 'light' }, { standard: { codex: { model: 'mid-model' } } }), { tier: 'standard', model: 'mid-model', effort: 'medium' });
});

test('access must be read, tools or act', () => {
  assert.equal(checkAccess('tools'), 'tools');
  assert.throws(() => checkAccess('write'), /Unknown --access "write"/);
});

test('unknown tasks, bad efforts and odd model names are refused', () => {
  assert.throws(() => resolveModels({ task: 'cheap' }), /Unknown --task "cheap"/);
  assert.throws(() => resolveModels({ presets: { standard: { codex: { model: 5 } } } }), /Invalid codex model name/);
  assert.throws(() => resolveModels({ task: 'light', presets: { deep: { claude: { effort: 'huge' } } } }), /Invalid claude effort/);
  assert.throws(() => resolveModels({ overrides: { claude: { effort: 'minimal' } } }), /Invalid claude effort/);
  assert.throws(() => resolveModels({ overrides: { codex: { effort: 'max' } } }), /Invalid codex effort/);
  assert.throws(() => resolveModels({ overrides: { codex: { model: 'x"; rm -rf /' } } }), /Invalid codex model name/);
});

test('describeModel says when the CLI default is kept', () => {
  assert.equal(describeModel({ effort: 'low' }), 'default model, low effort');
  assert.equal(describeModel({ model: 'haiku', effort: 'low' }), 'haiku, low effort');
  assert.equal(describeModel({ tier: 'deep', model: 'opus', effort: 'high' }), 'deep (opus, high effort)');
});

// A fake CLI that records its arguments and answers like the real one.
function recorder(dir) {
  const log = join(dir, 'args.txt');
  const bin = join(dir, 'agent');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[0] === 'exec') {
  console.log(JSON.stringify({ type: 'thread.started', thread_id: 'codex-session' }));
  fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ message: 'ok', status: 'done' }));
} else {
  console.log(JSON.stringify({ subtype: 'success', session_id: 'claude-session', structured_output: { message: 'ok', status: 'done' } }));
}
`);
  chmodSync(bin, 0o755);
  return { bin, calls: () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

test('the chosen model and effort reach both CLIs, on the first turn and on resume', async (t) => {
  const dir = tempDir(t);
  const { bin, calls } = recorder(dir);
  const opts = { cwd: dir, timeoutMs: 10000 };
  const claude = claudeAdapter({ bin, model: 'haiku', effort: 'low' });
  await claude.send('one', opts);
  await claude.send('two', opts);
  const codex = codexAdapter({ bin, model: 'cheap-model', effort: 'minimal' });
  await codex.send('one', opts);
  await codex.send('two', opts);
  const [c1, c2, x1, x2] = calls();
  for (const c of [c1, c2]) {
    assert.equal(c[c.indexOf('--model') + 1], 'haiku');
    assert.equal(c[c.indexOf('--effort') + 1], 'low');
  }
  assert.ok(c2.includes('--resume'));
  for (const x of [x1, x2]) {
    assert.equal(x[x.indexOf('-m') + 1], 'cheap-model');
    assert.ok(x.includes('model_reasoning_effort="minimal"'));
  }
  assert.equal(x2[1], 'resume');
});

test('with no model or effort the CLIs keep their own defaults', async (t) => {
  const dir = tempDir(t);
  const { bin, calls } = recorder(dir);
  await claudeAdapter({ bin }).send('one', { cwd: dir, timeoutMs: 10000 });
  await codexAdapter({ bin }).send('one', { cwd: dir, timeoutMs: 10000 });
  const [c, x] = calls();
  assert.ok(!c.includes('--model') && !c.includes('--effort'));
  assert.ok(!x.includes('-m') && !x.some((a) => a.startsWith('model_reasoning_effort')));
});
