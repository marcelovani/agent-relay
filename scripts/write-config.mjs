#!/usr/bin/env node
// Plugin session hook: records where this copy of relay.mjs lives in the relay
// config, so the agent-relay skill can find it. Keeps every other setting.
// A plugin install runs no install.sh, so this is the plugin's way in.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configPath } from '../lib/config.mjs';

const relayPath = join(dirname(dirname(fileURLToPath(import.meta.url))), 'relay.mjs');
const file = configPath();
let saved = {};
try {
  saved = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') {
    // Don't overwrite a config the user is editing; say so and stop.
    console.error(`agent-relay: ${file} is not valid JSON; relayPath not written.`);
    process.exit(0);
  }
}
if (saved.relayPath === relayPath) process.exit(0);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify({ ...saved, relayPath }, null, 2) + '\n');
