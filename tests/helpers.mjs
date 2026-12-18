import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A stand-in agent that returns the given replies in order and records prompts.
export function fake(replies) {
  const sent = [];
  return {
    sent,
    session: 'fake-session',
    async send(prompt) {
      sent.push(prompt);
      if (!replies.length) throw new Error('fake agent ran out of replies');
      const r = replies.shift();
      if (r instanceof Error) throw r;
      return r;
    },
  };
}

export const quiet = () => {};

export function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'relay-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
