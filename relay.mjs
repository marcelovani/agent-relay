#!/usr/bin/env node
// Command line for the relay. The work is in lib/.
import { realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { configPath, loadConfig } from './lib/config.mjs';
import { InputError, runRelay } from './lib/relay.mjs';

const USAGE = `Usage: relay.mjs [options] "<request>"

  --first claude|codex   who speaks first (default: the agent addressed by "ask",
                         "tell", "message (to)" or "check with", else Claude)
  --max-turns N          stop after N agent turns (default 8)
  --cwd DIR              folder both agents work in (default: current folder)
  --chats-dir DIR        where transcripts go
  --developer NAME       your name in the transcript
  --slug TOPIC           topic for the file name, e.g. jira-access
  --test-run             Codex gets full access and your Codex config (Jira, GitHub,
                         AWS) and may run tests and update the tracker the request
                         names. Claude Code stays read-only. Off by default.
  --print-config         show the settings in use and exit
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
        'print-config': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (values.help) {
      console.log(USAGE);
    } else if (values['print-config']) {
      console.log(JSON.stringify({ configFile: configPath(), ...loadConfig() }, null, 2));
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
          testRun: values['test-run'] ?? false,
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
    console.error(error instanceof InputError ? error.message : `Could not run the relay: ${error.message}`);
    process.exitCode = 2;
  }
}
