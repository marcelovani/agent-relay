# Agent instructions

Rules for any LLM agent (Claude Code, Codex or another) working on this repo.

## Before you change anything

1. Every change starts from an issue. Create one with `gh issue create --repo marcelovani/agent-relay` if none exists, and link it in the PR.
2. Work in a fresh worktree cut from `origin/main`, never in the main checkout, and never switch the main checkout's branch:
   ```sh
   git fetch origin
   git worktree add /absolute/path/agent-relay-worktrees/<branch> origin/main -b <branch>
   ```
   One issue, one worktree, one branch.
3. Read this file, `README.md` and the `docs/` pages that cover what you are changing.

## Making the change

1. Keep the change to the issue. Don't bundle unrelated fixes.
2. Update the docs in the same change when behaviour, flags, files, install steps or the transcript format change:
   - `README.md`: what users run, install, flags, settings.
   - `docs/`: how it works and how to test it.
   - `skills/agent-relay/SKILL.md`: what the agents read. It is the instruction both agents follow, so keep it in step with the flags.
   - `CONTRIBUTING.md`: only if the contribution steps change.
3. Add or change tests for the behaviour you change. Tests use fake agents, not the real CLIs.
4. Run `npm test` before every commit. Run `npm run lint` if you change `install.sh`.
5. Don't add dependencies. The repo has none, and it should stay that way unless the issue says otherwise.

## Commits and PRs

1. Commit message: a short imperative line, then a body saying what and why. Refer to the issue as `Refs #N` or `Closes #N` in the body.
2. Push the branch and open a PR into `main`. The PR says what changed, why, the issue it closes, and how it was tested, including any real run and its result.
3. Never merge a PR yourself. The developer merges.
4. Never force-push a shared branch.

## Secrets and data

1. No tokens, cookies, auth headers, `.env` values or real Jira/GitHub content in code, tests, docs, issues, PRs or commit messages. Use placeholders.
2. Don't commit transcripts or local config (`~/.config/agent-relay`, chats folders).

## After merge

Once the developer has merged, switch back to `main` in the main checkout and remove the worktree (`git worktree remove <path>`, then `git branch -d <branch>`).
