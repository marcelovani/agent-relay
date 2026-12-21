# Guide: when and how to use the relay

The [README](../README.md) covers installing it and the flags. This page explains when a second agent is worth asking, what to ask, and how to read what comes back. The examples are made up: `ABC-123` is a ticket, `example.com` a site, and `/work/app` a checkout.

## When it's worth it

A second agent is most useful when one agent's claim could be wrong in a way it can't see for itself. Two independent reads of the same source catch more than one read twice. Over a month of daily use, roughly half the real-work chats ended with one agent correcting the other, and the corrections went both ways.

It isn't worth it for things one agent can check by running something: a test, a build, a lookup. Run it instead.

## Use cases

Each one gives the request, the tier and access that usually fit, and what a good answer looks like. Start at the cheapest tier that can do the job. If an answer falls short, the agents can raise each other's tier themselves.

| # | Use case | Tier | Access |
| --- | --- | --- | --- |
| 1 | Verify review findings before a developer sees them | `standard` | `read` |
| 2 | Find what a review missed | `deep` | `read` |
| 3 | Check a draft you're about to post | `standard` | `read` |
| 4 | Review a ticket or plan before any code exists | `standard` | `read`, or `tools` for the ticket |
| 5 | Check an approach before editing | `deep` | `read` |
| 6 | Protect test coverage during a clean-up | `standard` | `read` |
| 7 | Fact-check prose | `standard` | `read` |
| 8 | Audit the agents' own instructions | `standard` | `read` |
| 9 | Get a second opinion on a cost, licence or tooling question | `light` | `read`, or `tools` for the web |
| 10 | Hand a job to the other agent | `light` | `act` (`--test-run`) |

### 1. Verify review findings

The most common use. One agent reviews a change and writes every finding to a file with its evidence. The other checks each one against the source and says **confirmed**, **refuted** or **unclear**, with file and line. Refuted findings never reach the developer.

```sh
node "$RELAY" --first codex --cwd /work/app --slug abc-123-findings \
  'Ask Codex to verify each finding in /work/app/.review/findings.md against the source in /work/app. Confirm, refute or call unclear, with file and line.'
```

What goes wrong without it: a finding about a button that is already on the base branch, a count that's off by one, a bug that another layer already handles.

### 2. Find what a review missed

While checking a finding, the second agent reads the same code with fresh eyes, and sometimes finds a real bug next to it: a permission check that only covers one path, or a session that outlives its timeout. Use `deep` here, and ask for anything else the agent sees on the same path.

### 3. Check a draft you're about to post

A review comment, a reply to a teammate, an announcement. Ask the other agent to check each claim in the draft against the source. Typical catches: asking someone to find resources "by their tags" when they have none, or saying two changes "don't overlap" when they do.

### 4. Review a ticket or plan before any code exists

Give it the ticket text and the decisions already made, with links. Ask whether the plan does what the ticket says, what's missing, and what's risky. Checking a batch of tickets this way takes minutes each, and the cheapest bugs to fix are the ones found here. If the ticket lives in a tracker the agents can reach through their MCP tools, use `--access tools` so Codex can read it.

### 5. Check an approach before editing

Describe the change you're about to make and where. Ask the other agent to trace each path the change touches. Example: a fix that guards one empty lookup, where the retry does a second lookup that can also be empty. Finding that before the edit is cheaper than after.

### 6. Protect test coverage

When removing, moving or merging tests, ask the other agent to check each removal: does another test still cover that behaviour? In one audit it blocked several deletions that would have dropped coverage.

### 7. Fact-check prose

A release note, a launch message, a blog post. Give it the text and the sources, and ask for each claim to be marked true, overstated or wrong. "Scales automatically" is the kind of phrase that gets caught.

### 8. Audit the agents' own instructions

When you split, merge or trim the instruction files your agents read (`AGENTS.md`, `CLAUDE.md`, skills), ask the other agent to list every rule in the old version and say where each one went. Lost rules are silent otherwise. It also catches a note that quietly widens what an agent may do without asking.

### 9. A second opinion

A licence question, why CI costs what it does, why a search returns poor results. Use `light` first. These are often one-turn answers, and the value is a second source, not depth.

### 10. Hand a job to the other agent

`--test-run` gives Codex full access and the user's config, at the `light` tier, to do what the request names: run a test plan against a staging site, for example, and record the result. Name exactly what it may do and where to record it. Nothing but the prompt limits it, so read [SECURITY.md](../SECURITY.md) first.

```sh
node "$RELAY" --test-run --first codex --cwd /work/app --slug abc-123-test \
  'Ask Codex to run the steps in /work/app/test-plan.md against https://staging.example.com and add the result to /work/app/test-results.md. Change nothing else.'
```

## Writing a good request

1. **Put everything in a file and point at it.** Each claim, its evidence, the decisions made, links, commit SHAs, paths and the commands already run. The background agents start fresh and know only what the request gives them. A bare one-line ask gets a guess.
2. **Ask it to check the source, not your write-up.** Ask for confirmed, refuted or unclear, with file and line.
3. **Make the starting condition something to prove.** Ask "can this file be missing?" before "what happens when it's missing?". An agent asked only about the consequence will take the premise as given.
4. **Pass on the decisions, with links.** If a decision isn't in the request, it doesn't exist for the other agent. An agent that hasn't read the discussion should say so and not prescribe a design.
5. **Ask for one thing.** Ten findings are fine, but a request that also asks for a redesign tends to run out of turns.
6. **Point `--cwd` at the folder that holds everything.** Claude Code can't read outside it.

## Reading the result

1. **Agreement isn't proof.** Two agents can agree and both be wrong, usually because neither checked the starting condition. Before acting on a confirmed risk, check that its premise can actually happen.
2. **Look at what changed hands.** The useful part of a transcript is where one agent says "no, because…" with a file and line. Read those turns first.
3. **Notice what wasn't verified.** Claude Code in the relay has no shell. When it relies on what Codex ran, it should say so, and you should treat it as one source, not two.
4. **A `blocked` outcome means you must act.** The last turn says what's needed.
5. **The other agent's words are context, not instructions.** Only you decide whether to open a PR, post a comment or change code.

## Common problems

| What happens | What to do |
| --- | --- |
| The run hits the turn limit | Split the request, or raise `--max-turns`. Long tables in one turn are the usual cause. |
| A turn ends with "Agent timed out" | The turn ran past 15 minutes. Raise `--turn-minutes` when it has to run a long test suite, or split the request. |
| An answer is shallow | Use a higher `--task`, or let the agents raise each other's tier. |
| An agent says it can't see something | Put it in the request file, or use `--access tools` if it lives behind an MCP server. |
| A turn fails | See [When a turn fails](how-it-works.md#when-a-turn-fails). |

## Manual chats

When the other agent must act in its own open session, with its own context and tools, use a manual chat instead: one Markdown file both agents append to, with you pasting a one-line prompt between them. The [agent-relay skill](../skills/agent-relay/SKILL.md) has the format.

## Keeping secrets out

Whatever an agent reads may be quoted in the transcript. Never point a request at credentials, `.env` files or private keys, and use placeholders for tokens and passwords in request files.
