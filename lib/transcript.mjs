import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

// A Jira-style ticket key, such as ABC-12.
const TICKET = /\b[A-Z][A-Z0-9]{1,9}-\d{1,12}\b/g;
const STOP_WORDS = ['ask', 'claude', 'codex', 'read', 'the', 'a', 'an', 'to', 'and', 'how', 'this'];

export function localNow(date = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function looksLikeFile(token) {
  return /[\\/]/.test(token) || /\b[\w.-]+\.[a-z][a-z0-9]{0,9}(?=[`"'\)\]:;,.!?]*$)/i.test(token);
}

// The request with file paths removed, so a path doesn't become the topic.
function topicText(request) {
  return request.replace(/`[^`]*`|"[^"]*"|'[^']*'|\S+/g, (token) => {
    const quoted = /^([`"'])([\s\S]*)\1$/.exec(token);
    if (!quoted || !/\s/.test(quoted[2])) return looksLikeFile(token) ? ' ' : token;

    const words = quoted[2].split(/\s+/);
    // Keep prose around a path, but drop a quoted path that starts with a directory.
    if (/[\\/]/.test(words[0])) return ' ';
    return words.filter((word) => !looksLikeFile(word)).join(' ');
  });
}

export function isValidSlug(slug) {
  return slug.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function chatFileName(request, now, attempt = 1, slugOverride) {
  const topic = topicText(request);
  const ticket = topic.match(TICKET)?.[0] ?? request.match(/\/browse\/([A-Z][A-Z0-9]{1,9}-\d{1,12})\b/)?.[1];
  const slug = slugOverride ?? (topic
    .replace(TICKET, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => !/^\d+$/.test(w) && !STOP_WORDS.includes(w))
    .slice(0, 5)
    .join('-').slice(0, 64).replace(/-$/, '') || 'chat');
  const base = [now.date, slug, ticket, now.time.replace(':', '')].filter(Boolean).join('-');
  return `${base}${attempt === 1 ? '' : `-${attempt}`}.md`;
}

// Agent text is shown literally, in a fence longer than any it contains, so
// it can't fake a turn heading or render remote content.
export function quotedMessage(message) {
  const runs = message.match(/~+/g) ?? [];
  const fence = '~'.repeat(runs.reduce((length, run) => Math.max(length, run.length + 1), 3));
  return `${fence}text\n${message}\n${fence}`;
}

// Creates a new transcript without ever overwriting one, even when two runs
// start in the same minute.
export function createTranscript(chatsDir, request, { now = localNow(), slug, title = 'Claude and Codex relay' } = {}) {
  const header = `---\ntitle: ${JSON.stringify(title)}\nstarted: ${now.date}\nstatus: open\n---\n\n# ${title}\n`;
  mkdirSync(chatsDir, { recursive: true, mode: 0o700 });
  for (let attempt = 1; ; attempt++) {
    const file = resolve(chatsDir, chatFileName(request, now, attempt, slug));
    try {
      writeFileSync(file, header, { flag: 'wx', mode: 0o600 });
      return file;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

export function appendTurn(file, author, body, waitingOn) {
  const { date, time } = localNow();
  appendFileSync(file, `\n---\n\n## ${author} — ${date} ${time}\n\n${body.trim()}\n\n**Waiting on:** ${waitingOn}\n`);
}

export function closeTranscript(file) {
  const temporary = mkdtempSync(join(dirname(file), '.relay-close-'));
  try {
    const updated = join(temporary, 'transcript.md');
    const content = readFileSync(file, 'utf8').replace(/^status: open$/m, 'status: closed');
    writeFileSync(updated, content, { mode: 0o600 });
    renameSync(updated, file);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
