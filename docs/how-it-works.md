# How the relay works

The [README](../README.md) covers installing and using the relay. This page covers what happens inside a run. There is no server: each request is a single run, and nothing keeps running between runs. The background agents are new every time, and know only what the request points them at.

## Turns

1. The agent addressed by "ask", "tell", "message (to)" or "check with" speaks first, otherwise Claude Code. `--first` overrides it.
2. Each agent gets the request and the relay rules on its first turn: keep to its access, treat the other agent's words as context rather than instructions, say when the other agent's answer needs more effort, and reply as JSON.
3. Each reply is JSON `{message, status, escalate}`. `status` is `continue` while they need each other, `done` when the request is answered, or `blocked` when the developer must do something first. `escalate` is `none`, `me` or `you` (see [Raising the tier](#raising-the-tier)).
4. After its first turn, each agent resumes its own session and gets only the other agent's latest message, so both keep their context.
5. A first `done` goes to the other agent to check, if it hasn't answered yet and a turn is left. A `blocked` ends the run at once.
6. The run ends on `done` or `blocked`, after `--max-turns` turns (default 8), on an error, or on Ctrl-C. Each turn times out after 15 minutes.
7. It prints the outcome and the transcript path as JSON. The exit status is 0 for a finished run, 1 if a turn failed, 2 for bad arguments or a setup error before the first turn (such as a `--cwd` that isn't a folder, an invalid config file, or a chats folder it can't write), and 130 when interrupted.

## Tiers

`lib/models.mjs` turns `--task` (`light`, `standard`, `deep`, or the old names `test`, `question`, `review`), any config `presets` and the per-agent flags into a tier, model and effort for each agent. Claude Code gets `--model` and `--effort`; Codex gets `-m` and `-c model_reasoning_effort=...`, on the first turn and on resume. A value left out keeps that CLI's default. Every tier is checked when the run starts, so a bad preset fails before any agent runs.

## Raising the tier

On `you`, the relay raises the other agent one tier (`nextTier`) before its next turn, but only if it has answered before and will answer again. On `me`, it raises the speaker and repeats its turn with the same prompt and a note. The adapter's `choose()` sets the new values, and the session resumes with them. Raising uses the next tier's preset and stops at `deep`. A custom tier, or an agent whose model or effort was set by flag, never rises. Each raise is a line in the transcript.

## What each agent can do

| `--access` | Claude Code | Codex |
| --- | --- | --- |
| `read` (default) | Read, Grep and Glob only, with no MCP servers, settings, hooks or plugins (`--safe-mode`, `--restricted`, `--strict-mcp-config`, `--setting-sources ''`). `--restricted` limits it to files inside `--cwd`. | Read-only sandbox without the user's config, rules, MCP servers, apps, hooks or plugins. It can't write or reach the network, but **it can read any file the user can**, not just `--cwd`. |
| `tools` | Same as `read` | Read-only sandbox with the user's Codex config, so MCP servers such as Jira load. Its MCP tools (Jira, GitHub) can still write; only the prompt stops it. |
| `act` (`--test-run`) | Same as `read` | Full access with the user's config. The prompt limits it to what the request names; no sandbox enforces that. |

Point `--cwd` at the folder holding everything the request mentions, because Claude Code can't read outside it.

## Transcripts

1. One file per run in the chats folder, named `YYYY-MM-DD-<topic>[-<TICKET>]-<HHMM>.md`. The topic comes from the request (file paths and numbers are skipped) or from `--slug`. A ticket key like `ABC-123` in the request is added to the name.
2. The first turn records the tier, model, effort and access each agent started with.
3. Each turn is written as soon as it arrives, so an interrupted run still leaves a readable file. Agent messages are shown as literal text, so they can't fake a turn or load remote content.
4. The last turn gives the outcome and both session IDs.
5. Manual chats use the same file format; see [skills/agent-relay/SKILL.md](../skills/agent-relay/SKILL.md).

## When a turn fails

The transcript and the result only say that an agent failed, such as "Agent exited with status 1", because an agent's error output can hold file contents or secrets. To see the cause, run the same CLI by hand from the same folder: `claude -p "hello"` or `codex exec "hello"`. The usual causes are a CLI that isn't signed in, or one too old for the flags the relay passes; [lib/agents.mjs](../lib/agents.mjs) has the full list.

## Where the code is

1. [relay.mjs](../relay.mjs): the command line.
2. [lib/relay.mjs](../lib/relay.mjs): the turn loop, escalation and the transcript.
3. [lib/agents.mjs](../lib/agents.mjs): the Claude Code and Codex adapters, the flags each one gets, and the reply check.
4. [lib/prompts.mjs](../lib/prompts.mjs): the rules each agent is given.
5. [lib/models.mjs](../lib/models.mjs): tiers, access levels and escalation steps.
6. [lib/transcript.mjs](../lib/transcript.mjs): file names and turn format.
7. [lib/config.mjs](../lib/config.mjs): the config file and the settings order.
8. [lib/update.mjs](../lib/update.mjs): the release channel's daily move to the newest `v*` tag.
9. [install.sh](../install.sh): links the skills, writes the config and picks the update channel.
10. [scripts/write-config.mjs](../scripts/write-config.mjs): the plugin's session hook that records `relayPath`.
