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

`install.sh` does three things:

1. Links `skills/agent-relay` into `~/.agents/skills/agent-relay` (Codex) and `~/.claude/skills/agent-relay` (Claude Code), so both load [skills/agent-relay/SKILL.md](skills/agent-relay/SKILL.md). A real folder already there is moved to `~/.config/agent-relay/backups/`; an old link is replaced. It links [skills/relay-chat](skills/relay-chat/SKILL.md) the same way, as the `relay-chat` skill, which says when to use a relay and how to work with the other agent.
2. Writes `~/.config/agent-relay/config.json` with your chats folder, your name, the path to `relay.mjs` (`relayPath`) and the update channel. Keys it doesn't manage, such as `presets`, are kept.
3. On the release channel, checks out the newest release.

Moving or deleting the clone breaks the links. Re-run `install.sh` to change the settings or after moving the clone. To uninstall, delete the four links (`agent-relay` and `relay-chat` in both skills folders) and the config file.

## Updates

A clone installs on the **release** channel: it uses the newest `v*` release and moves to new ones by itself. The first relay command of the day (`--print-config`, which both skills run first) fetches tags and checks out the newest one, and the skill tells you when it did. A clone with local changes is never moved; it says so instead. To update at once, run `install.sh --update`.

To follow a branch instead, for working on the relay itself, install with `--channel main`. That clone never moves: update it with `git pull`. An install from before channels existed stays on `main` until you re-run `install.sh --channel release`.

The Claude Code plugin is updated by Claude Code's own plugin updates, not by this.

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

Run `node "$RELAY" --help` for the options, and `--print-config` to see the settings in use. Each request is one run, with no server; the result prints as JSON with the transcript path.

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

**Raising the tier.** When one agent finds the other's answer not good enough, or can't do the job well itself, the relay raises that agent one tier, up to `deep`. An agent whose model or effort you set by flag is never raised. [How it works](docs/how-it-works.md#raising-the-tier) has the details.

**Access (`--access`)** sets what Codex may touch. Claude Code stays read-only in every mode.

| `--access` | Codex | Use for |
| --- | --- | --- |
| `read` (default) | Read-only sandbox, none of your config, MCP servers, hooks or plugins | Anything that only needs local files |
| `tools` | Read-only sandbox with your Codex config, so MCP servers such as Jira load. Its MCP tools (Jira, GitHub) can still write; only the prompt stops it. | Ticket review, lookups in Jira or on the web |
| `act` | Full access with your Codex config. Its prompt limits it to what the request names | QA test runs that post Jira comments or update a tracker |

`--test-run` is a shortcut for `--access act --task light`.

```sh
node "$RELAY" --test-run --first codex --cwd /path/to/context \
  'Ask Codex to QA-test ABC-123 on staging, post one Jira comment and update its row in tracker.md.'
```

The first turn of each transcript records the tier, model, effort and access each agent started with. [What each agent can do](docs/how-it-works.md#what-each-agent-can-do) has the full detail for each access level.

Keep credentials out of requests, and never ask the agents about files that hold secrets: whatever an agent quotes ends up in the transcript.

## Settings

| Setting | Config key | Environment variable | Flag | Default |
| --- | --- | --- | --- | --- |
| Chats folder | `chatsDir` | `RELAY_CHATS_DIR` | `--chats-dir` | `~/agent-relay/chats` |
| Your name | `developer` | `RELAY_DEVELOPER` | `--developer` | `Developer` |
| Update channel | `channel` | | `install.sh --channel` | `release` for a new install, `main` for one from before channels |
| Config file | | `RELAY_CONFIG` | | `~/.config/agent-relay/config.json` |
| Claude Code CLI | | `RELAY_CLAUDE_BIN` | | `claude` on `PATH` |
| Codex CLI | | `RELAY_CODEX_BIN` | | `codex` on `PATH` |

A flag beats the environment variable, which beats the config file.

## More

1. [Guide](docs/guide.md): when a second agent is worth asking, what to ask, and how to read the answer.
2. [How it works](docs/how-it-works.md): turns, raising the tier, what each agent can do, transcripts, when a turn fails, and where the code is.
3. [Contributing](CONTRIBUTING.md), [AGENTS.md](AGENTS.md) and [testing](docs/testing.md).
4. Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) explains.

## License

[MIT](LICENSE)
