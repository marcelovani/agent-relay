#!/usr/bin/env node
// Command line for the relay. The work is in lib/.
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { configPath, loadConfig } from './lib/config.mjs';
import { maybeUpdate } from './lib/update.mjs';
import { InputError, runRelay } from './lib/relay.mjs';
import { DEFAULT_TASK, ModelError, checkAccess, resolveModels } from './lib/models.mjs';

const USAGE = `Usage: relay.mjs [options] "<request>"

  --first claude|codex   who speaks first (default: the agent addressed by "ask",
                         "tell", "message (to)" or "check with", else Claude)
  --max-turns N          stop after N agent turns (default 8)
  --cwd DIR              folder both agents work in (default: current folder)
  --chats-dir DIR        where transcripts go
  --developer NAME       your name in the transcript
  --slug TOPIC           topic for the file name, e.g. jira-access
  --task TIER            light, standard (default) or deep: each agent's model
                         and effort. Use the cheapest that can do the job; the
                         relay raises an agent's tier when a reply asks for it.
                         Old names: test = light, question = standard, review = deep.
  --access LEVEL         what Codex may touch: read (default, sandboxed), tools
                         (your Codex config, e.g. Jira and the web, read-only) or
                         act (full access, does what the request names).
  --claude-model NAME    override Claude Code's model (e.g. haiku, sonnet, opus)
  --claude-effort LEVEL  override Claude Code's effort (low ... max)
  --codex-model NAME     override Codex's model
  --codex-effort LEVEL   override Codex's effort (minimal ... xhigh)
  --test-run             shortcut for --access act --task light (a QA test run).
                         Claude Code stays read-only in every mode.
  --print-config         show the settings in use and exit; on the release
                         channel, first update to the newest release (once a day)
  --update               update to the newest release now, then exit
  -h, --help             show this help

--chats-dir and --developer fall back to RELAY_CHATS_DIR and RELAY_DEVELOPER,
then to the config file, then to ~/agent-relay/chats and "Developer".

Environment:
  RELAY_CONFIG       config file (default ~/.config/agent-relay/config.json,
                     written by install.sh)
  RELAY_CHATS_DIR    chats folder
  RELAY_DEVELOPER    your name
  RELAY_CLAUDE_BIN   claude executable (default: claude on PATH)
  RELAY_CODEX_BIN    codex executable (default: codex on PATH)`;

// realpath on both sides: install.sh runs this through a symlinked skill folder.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        first: { type: 'string' },
        'max-turns': { type: 'string', default: '8' },
        cwd: { type: 'string' },
        'chats-dir': { type: 'string' },
        developer: { type: 'string' },
        slug: { type: 'string' },
        'test-run': { type: 'boolean' },
        task: { type: 'string' },
        access: { type: 'string' },
        'claude-model': { type: 'string' },
        'claude-effort': { type: 'string' },
        'codex-model': { type: 'string' },
        'codex-effort': { type: 'string' },
        'print-config': { type: 'boolean' },
        update: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (values.help) {
      console.log(USAGE);
    } else if (values['print-config'] || values.update) {
      const config = loadConfig();
      const update = maybeUpdate({
        repo: dirname(realpathSync(fileURLToPath(import.meta.url))),
        channel: values.update ? 'release' : config.channel,
        stampFile: join(dirname(configPath()), 'last-update-check'),
        force: Boolean(values.update),
      });
      if (values.update) console.log(update ?? 'Agent relay: nothing to update.');
      else console.log(JSON.stringify({ configFile: configPath(), ...config, ...(update ? { update } : {}) }, null, 2));
    } else {
      const config = loadConfig();
      const controller = new AbortController();
      const interrupt = () => controller.abort();
      process.once('SIGINT', interrupt);
      process.once('SIGTERM', interrupt);
      try {
        const outcome = await runRelay(positionals.join(' ').trim(), {
          first: values.first,
          maxTurns: Number(values['max-turns']),
          cwd: values.cwd,
          chatsDir: values['chats-dir'] ?? config.chatsDir,
          developer: values.developer ?? config.developer,
          slug: values.slug,
          access: checkAccess(values.access ?? (values['test-run'] ? 'act' : 'read')),
          presets: config.presets,
          models: resolveModels({
            task: values.task ?? (values['test-run'] ? 'light' : DEFAULT_TASK),
            presets: config.presets,
            overrides: {
              claude: { model: values['claude-model'], effort: values['claude-effort'] },
              codex: { model: values['codex-model'], effort: values['codex-effort'] },
            },
          }),
          signal: controller.signal,
        });
        console.log(JSON.stringify(outcome));
        process.exitCode = controller.signal.aborted ? 130 : outcome.status === 'failed' ? 1 : 0;
      } finally {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', interrupt);
      }
    }
  } catch (error) {
    console.error(error instanceof InputError || error instanceof ModelError ? error.message : `Could not run the relay: ${error.message}`);
    process.exitCode = 2;
  }
}
