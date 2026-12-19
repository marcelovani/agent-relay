# Testing

1. Node 20 or later. There are no dependencies to install.
2. `npm test` runs every test in `tests/`. It uses fake `claude` and `codex` programs, so no CLI or sign-in is needed.
3. `npm run lint` runs ShellCheck on `install.sh` (needs [ShellCheck](https://www.shellcheck.net/)).
4. A change to what the real agents receive (prompts, flags, the reply schema) needs a real run as well. Run one request with the change involved, and put the transcript path and outcome in the PR.
5. The `install.sh` tests use a throwaway HOME. Don't point them at your real home folder. They install on the `main` channel, because the release channel would move this checkout to a tag; `tests/update.test.mjs` tests the release channel on a throwaway clone.
