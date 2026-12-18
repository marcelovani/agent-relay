# Testing

1. `npm test` runs every test in `tests/`. It uses fake `claude` and `codex` programs, so no CLI or sign-in is needed.
2. `npm run lint` runs ShellCheck on `install.sh`.
3. A change to what the real agents receive (prompts, flags) needs a real run as well. Run one request with the flag involved and put the transcript path and outcome in the PR.
4. The `install.sh` tests use a throwaway HOME. Don't point them at your real home folder.
