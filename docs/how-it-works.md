# How the relay works

## Turns

1. The agent addressed by "ask", "tell", "message (to)" or "check with" speaks first, otherwise Claude Code. `--first` overrides it.
2. Each agent gets the request and the rules on its first turn, then resumes its own session with only the other agent's latest message.
3. Each reply is JSON `{message, status, escalate}`. `status` is `continue`, `done` or `blocked`; `escalate` is `none`, `me` or `you` (see below).
4. A first `done` goes to the other agent to check, if it hasn't answered yet and a turn is left. A `blocked` ends the run at once.
5. The run ends on `done` or `blocked`, after `--max-turns` (default 8), on an error, or on Ctrl-C. Each turn times out after 15 minutes.

## Tiers and access

`lib/models.mjs` turns `--task` (`light`, `standard`, `deep`, or the old names `test`, `question`, `review`), any config `presets` and the per-agent flags into a tier, model and effort for each agent. The caller decides, because a started agent can't change its own model. Claude Code gets `--model` and `--effort`; Codex gets `-m` and `-c model_reasoning_effort=...`. A value left out keeps that CLI's default.

Escalation: every reply has `escalate` (`none`, `me` or `you`). On `you`, the relay raises the other agent one tier (`nextTier`) before its next turn; on `me`, it raises the speaker and repeats its turn. The adapter's `choose()` sets the new values, and the session resumes with them. Raising stops at `deep`; a custom tier, or an agent whose model or effort was set by flag, never rises.

A first `done` goes to the other agent to check if it hasn't answered yet and a turn is left, including a `done` given after a `me` retry.

| `--access` | Claude Code | Codex |
| --- | --- | --- |
| `read` (default) | Read, Grep, Glob only; no MCP, settings, hooks or plugins | Read-only sandbox; no user config, rules, MCP, apps, hooks or plugins |
| `tools` | Same as `read` | Read-only sandbox with the user's Codex config, so MCP servers (Jira) load. Its MCP tools (Jira, GitHub) can still write; only the prompt stops it. |
| `act` (`--test-run`) | Same as `read` | Full access and the user's config. The prompt limits it to what the request names; no sandbox enforces that |

## Transcripts

1. One file per run in the chats folder, named `YYYY-MM-DD-<topic>[-<TICKET>]-<HHMM>.md`.
2. Each turn is written as soon as it arrives. Agent text is shown literally, so it can't fake a turn.
3. The last turn gives the outcome and both session IDs.

## Where the code is

1. `relay.mjs`: the command line.
2. `lib/relay.mjs`: the turn loop and the transcript.
3. `lib/agents.mjs`: the Claude Code and Codex adapters, including the flags each one gets.
4. `lib/prompts.mjs`: the rules each agent is given.
5. `lib/models.mjs`: model and effort presets per task.
6. `lib/transcript.mjs`: file names and turn format.
7. `lib/config.mjs`: the config file and the settings order.
8. `install.sh`: links the skills and writes the config.
