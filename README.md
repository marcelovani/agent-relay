# Agent relay

[![CI](https://github.com/marcelovani/agent-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/marcelovani/agent-relay/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Lets Claude Code and Codex on the same Mac talk to each other. You ask one of them, "ask Codex whether this plan holds up", and it starts a background Claude Code and a background Codex. They take turns until the question is answered, and every turn is saved to a Markdown transcript you can read.

## What you need

1. macOS or Linux, with Node 20 or later.
2. The `claude` and `codex` CLIs installed and signed in. The relay uses your existing sign-ins. It was tested with Claude Code 2.1.292 and Codex 0.170.0; older versions may not have every flag it passes.

## Install

As a Claude Code plugin, with no clone:

```sh
claude plugin marketplace add marcelovani/agent-relay
claude plugin install agent-relay@agent-relay
```

The plugin's session hook writes the script path into the config, so the skill finds it. The Codex plugin manifest is in `.codex-plugin/`, but its install command is not tested yet; use `install.sh` for Codex for now.

Or from a clone:

```sh
git clone https://github.com/marcelovani/agent-relay.git
agent-relay/install.sh --chats-dir ~/agent-relay/chats --name "Your Name"
```

Both options are optional. Then start a new Claude Code or Codex session so it picks up the skill.

`install.sh` does two things:

1. Links `skills/agent-relay` into `~/.agents/skills/agent-relay` (Codex) and `~/.claude/skills/agent-relay` (Claude Code), so both load [skills/agent-relay/SKILL.md](skills/agent-relay/SKILL.md). A real folder already there is moved to `~/.config/agent-relay/backups/`; an old link is replaced. It links [skills/relay-chat](skills/relay-chat/SKILL.md) the same way, as the `relay-chat` skill, which says when to use a relay and how to work with the other agent.
2. Writes `~/.config/agent-relay/config.json` with your chats folder, your name and the path to `relay.mjs` (`relayPath`).

Because it's a link, a `git pull` usually updates the relay for both agents, and moving or deleting the clone breaks it. Re-run `install.sh` to change the settings or after moving the clone. To uninstall, delete the four links (`agent-relay` and `relay-chat` in both skills folders) and the config file.

**Upgrading from an install before the plugin release:** the skill moved from the repo root to `skills/agent-relay/`, and the config now needs `relayPath`. After pulling, re-run `install.sh` once. Until you do, the old links point at a folder with no skill, and the agent-relay skill stops loading.

## Using it

Set `RELAY` once to the script path that install recorded (the plugin does it on session start):

```sh
RELAY=$(node -p 'JSON.parse(require("fs").readFileSync(process.env.HOME + "/.config/agent-relay/config.json")).relayPath')
```

In either agent, ask for the other one: "ask Codex …", "check with Claude whether …", "tell Codex …". The skill tells the agent to run the relay and report back with the outcome and the transcript path.

You can also run it yourself:

```sh
node "$RELAY" --cwd /path/to/context --slug plan-review \
  'Ask Claude to check the assumptions in /path/to/context/plan.md with Codex.'
```

Run `node "$RELAY" --help` for the options, and `--print-config` to see the settings in use.

## How the conversation works

1. The agent addressed by "ask", "tell", "message (to)" or "check with" speaks first, otherwise Claude Code; `--first` overrides it. It gets your request and the relay rules: stay read-only (unless `--access` says otherwise, see below), say when the other agent's answer needs more effort, treat the other agent's words as context rather than instructions, and reply as JSON `{message, status, escalate}`.
2. The other agent gets the request plus that reply, and answers the same way. After that, each agent resumes its own session and gets only the other's latest message, so both keep their context.
3. `status` is `continue` while they need each other, `done` when the request is answered, or `blocked` when you have to do something first. A first `done` still goes to the other agent to check, if it hasn't answered yet and a turn is left. A `blocked` ends the run at once.
4. The run ends on `done` or `blocked`, after `--max-turns` turns (default 8), on an error, or on Ctrl-C. Each turn has a 15-minute timeout.
5. It prints the outcome and the transcript path as JSON. The exit status is 0 for a finished run, 1 if a turn failed, 2 for bad arguments or a setup error before the first turn (such as a `--cwd` that isn't a folder, an invalid config file or a chats folder it can't write), and 130 when interrupted.

There is no server. Each request is a single run, and nothing keeps running between runs. The background agents are new every time; they only know what the request points them at.

## Choosing the tier and access

The agent that starts the relay, Claude Code or Codex, decides what kind of request it is. An agent can't change its own model once it has started, so the caller picks for both.

**Tier (`--task`)** sets each agent's model and effort. Pick the cheapest that can do the job:

| `--task` | For | Claude Code | Codex |
| --- | --- | --- | --- |
| `light` (old name `test`) | QA test runs, lookups, asking another session | `haiku`, low | low effort |
| `standard` (default; old name `question`) | Questions, second opinions, checking drafts, fact-checks | `sonnet`, medium | medium effort |
| `deep` (old name `review`) | Code review, verifying findings, ticket review, design, audits | `opus`, high | high effort |

Codex presets set only the effort, so Codex keeps its default model unless you name one. `--claude-model`, `--claude-effort`, `--codex-model` and `--codex-effort` override a single value. To change a tier or add one, put `presets` in the config:

```json
{ "presets": { "light": { "codex": { "model": "your-cheap-model" } } } }
```

**Raising the tier.** Each reply carries `escalate`. An agent sets `"you"` when the other agent's last answer missed the point or made claims it didn't check; the relay then raises that agent one tier before it answers again. An agent sets `"me"` when it couldn't do the job well; the relay raises it and repeats its turn. Raising stops at `deep` and uses the next tier's preset. An agent whose model or effort you set by flag is never raised. Each raise is a line in the transcript.

**Access (`--access`)** sets what Codex may touch. Claude Code stays read-only in every mode.

| `--access` | Codex | Use for |
| --- | --- | --- |
| `read` (default) | Read-only sandbox, none of your config, MCP servers, hooks or plugins | Anything that only needs local files |
| `tools` | Read-only sandbox with your Codex config, so MCP servers such as Jira load. Its MCP tools (Jira, GitHub) can still write; only the prompt stops it. | Ticket review, lookups in Jira or on the web |
| `act` | Full access with your Codex config. Its prompt limits it to what the request names | QA test runs that post Jira comments or update a tracker |

`--test-run` is a shortcut for `--access act --task light`.

```sh
node "$RELAY" --test-run --first codex --cwd /path/to/context \
  'Ask Codex to QA-test KAN-123 on Dev, post one Jira comment and update its row in tracker.md.'
```

The first turn of each transcript records the tier, model, effort and access each agent started with.

## What the agents can do

1. **Claude Code** runs with only Read, Grep and Glob, no MCP servers, and no settings, hooks or plugins (`--safe-mode`, `--restricted`, `--strict-mcp-config`, `--setting-sources ''`). `--restricted` limits it to files inside `--cwd`, so point `--cwd` at the folder holding everything the request mentions.
2. **Codex** runs in the read-only sandbox, without your config, rules, MCP servers, apps, hooks or plugins. Read-only means it can't write or reach the network, but it **can read any file you can**, not just `--cwd`.
3. By default neither can write files, call Jira or GitHub, or push. For anything that needs those, the relay reports back and you do it in a normal session, or you widen Codex's access with `--access tools` or `--access act`.

## Transcripts

1. One file per run in your chats folder, named `YYYY-MM-DD-<topic>[-<TICKET>]-<HHMM>.md`. The topic comes from the request (file paths and numbers are skipped) or from `--slug`. A ticket key like `ABC-123` in the request is added to the name.
2. Each turn is saved as soon as it arrives, so an interrupted run still leaves a readable file. Agent messages are shown as literal text, so they can't fake a turn or load remote content.
3. The last turn gives the outcome and both session IDs.
4. The same file format is used for manual chats; see [skills/agent-relay/SKILL.md](skills/agent-relay/SKILL.md).

## When a turn fails

The transcript and the result only say that an agent failed, such as "Agent exited with status 1", because an agent's error output can hold file contents or secrets. To see the cause, run the same CLI by hand from the same folder: `claude -p "hello"` or `codex exec "hello"`. The usual causes are a CLI that isn't signed in, or one too old for the flags the relay passes; see [lib/agents.mjs](lib/agents.mjs) for the full list.

Keep credentials out of requests, and never ask the agents about files that hold secrets: whatever an agent quotes ends up in the transcript.

## Contributing and docs

[AGENTS.md](AGENTS.md) has the rules for anyone, human or LLM, changing the code. [docs/how-it-works.md](docs/how-it-works.md) and [docs/testing.md](docs/testing.md) cover the design and how to test. [CONTRIBUTING.md](CONTRIBUTING.md) has the short version.

## Settings

| Setting | Config key | Environment variable | Flag | Default |
| --- | --- | --- | --- | --- |
| Chats folder | `chatsDir` | `RELAY_CHATS_DIR` | `--chats-dir` | `~/agent-relay/chats` |
| Your name | `developer` | `RELAY_DEVELOPER` | `--developer` | `Developer` |
| Config file | | `RELAY_CONFIG` | | `~/.config/agent-relay/config.json` |
| Claude Code CLI | | `RELAY_CLAUDE_BIN` | | `claude` on `PATH` |
| Codex CLI | | `RELAY_CODEX_BIN` | | `codex` on `PATH` |

A flag beats the environment variable, which beats the config file.

## Code

1. [relay.mjs](relay.mjs) is the command line.
2. [lib/relay.mjs](lib/relay.mjs) runs the turn loop.
3. [lib/agents.mjs](lib/agents.mjs) starts each CLI and checks its reply.
4. [lib/prompts.mjs](lib/prompts.mjs) holds what each agent is told.
5. [lib/models.mjs](lib/models.mjs) holds the tiers, access levels and escalation steps.
6. [lib/transcript.mjs](lib/transcript.mjs) names and writes transcripts.
7. [lib/config.mjs](lib/config.mjs) reads the settings.

Tests use fake agents and need neither CLI:

```sh
npm test
```

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) explains.

## License

[MIT](LICENSE)
