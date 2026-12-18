# Security

Please report a vulnerability privately through [GitHub's private reporting](https://github.com/marcelovani/agent-relay/security/advisories/new), not in a public issue. I'll reply within a week.

By default the relay starts both agents read-only, but Codex can read any file your user can.

With `--test-run`, Codex runs with full access (`danger-full-access`) and your Codex config, including its MCP servers and sign-ins, such as Jira, GitHub and AWS. The rule against changing code, committing, pushing or merging is only in its prompt; nothing enforces it. Use `--test-run` only for requests you wrote yourself, and don't point it at text from people you don't trust. Never point a request at secrets: whatever an agent quotes ends up in the transcript.
