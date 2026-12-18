# How the relay works

## Turns

1. The agent addressed by "ask", "tell", "message (to)" or "check with" speaks first, otherwise Claude Code. `--first` overrides it.
2. Each agent gets the request and the rules on its first turn, then resumes its own session with only the other agent's latest message.
3. Each reply is JSON `{message, status}`. `status` is `continue`, `done` or `blocked`.
4. A first-turn `done` goes to the other agent to check, unless the turn limit is 1. A `blocked` ends the run at once.
5. The run ends on `done` or `blocked`, after `--max-turns` (default 8), on an error, or on Ctrl-C. Each turn times out after 15 minutes.

## Modes

| Mode | Claude Code | Codex |
| --- | --- | --- |
| Default | Read, Grep, Glob only; no MCP, settings, hooks or plugins | Read-only sandbox; no user config, rules, MCP, apps, hooks or plugins |
| `--test-run` | Same as default | Full access and the user's Codex config, so the Atlassian MCP loads. May run tests, post Jira comments and update the tracker file the request names. No code changes, commits, pushes or merges |

Claude Code is read-only in both modes. The relay has no server: each run is a single process, and the agents are new each time.

## Model and effort

`lib/models.mjs` turns `--task` (`test`, `question`, `review`), any config `presets` and the per-agent flags into a model and effort for each agent. The caller decides, because a started agent can't change its own model. Claude Code gets `--model` and `--effort`; Codex gets `-m` and `-c model_reasoning_effort=...`, on the first turn and on resume. A value left out keeps that CLI's default.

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
