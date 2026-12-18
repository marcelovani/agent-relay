# Security

Please report a vulnerability privately through [GitHub's private reporting](https://github.com/marcelovani/agent-relay/security/advisories/new), not in a public issue. I'll reply within a week.

The relay starts both agents read-only, but Codex can read any file your user can. Never point a request at secrets: whatever an agent quotes ends up in the transcript.
