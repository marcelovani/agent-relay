import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export class AgentError extends Error {}

export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    message: { type: 'string' },
    status: { type: 'string', enum: ['continue', 'done', 'blocked'] },
    // "you": the other agent's last answer wasn't good enough, ask it again at a
    // higher tier. "me": I couldn't do this well at my tier, repeat my turn higher.
    escalate: { type: 'string', enum: ['none', 'me', 'you'] },
  },
  required: ['message', 'status', 'escalate'],
  additionalProperties: false,
};

const OUTPUT_LIMIT = 8 * 1024 * 1024;

// Runs one agent turn in its own process group, so a timeout or Ctrl-C stops
// everything the CLI started. Stderr is discarded: it can hold tool output.
function run(bin, args, { cwd, timeoutMs, signal }) {
  return new Promise((done, fail) => {
    // stdin must be closed: codex exec otherwise waits on "Reading additional input from stdin".
    const child = spawn(bin, args, { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let bytes = 0;
    let failure;
    let killTimer;
    function killGroup(sig) {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, sig);
      } catch (error) {
        if (error.code !== 'ESRCH') failure ??= new AgentError('Unable to stop the agent process.');
      }
    }
    function stop(message) {
      if (failure) return;
      failure = new AgentError(message);
      killGroup('SIGTERM');
      killTimer = setTimeout(() => {
        killGroup('SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
        fail(failure);
      }, 2000);
    }
    const abort = () => stop('Run interrupted.');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => stop('Agent timed out.'), timeoutMs);
    child.stdout.on('data', (chunk) => {
      if (failure) return;
      bytes += chunk.length;
      if (bytes > OUTPUT_LIMIT) {
        stop('Agent output exceeded the size limit.');
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.resume();
    child.on('error', () => {
      failure ??= new AgentError('Unable to start the agent executable.');
    });
    child.on('close', (code, exitSignal) => {
      signal?.removeEventListener('abort', abort);
      clearTimeout(timer);
      if (killTimer) killGroup('SIGKILL');
      clearTimeout(killTimer);
      if (failure) return fail(failure);
      if (code !== 0) return fail(new AgentError(`Agent exited with ${exitSignal || `status ${code}`}.`));
      done(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

// escalate may be left out (older replies, fakes); it then means "none".
export function validateReply(reply) {
  const keys = Object.keys(reply ?? {});
  if (typeof reply?.message !== 'string' || !reply.message.trim() ||
      !['continue', 'done', 'blocked'].includes(reply.status) ||
      !['none', 'me', 'you', undefined].includes(reply.escalate) ||
      keys.some((k) => !['message', 'status', 'escalate'].includes(k))) {
    throw new AgentError('Agent returned an invalid structured reply.');
  }
  return { message: reply.message, status: reply.status, escalate: reply.escalate ?? 'none' };
}

function claudeChoice({ model, effort } = {}) {
  return [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
}

function codexChoice({ model, effort } = {}) {
  return [...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : [])];
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new AgentError('Agent returned malformed JSON.');
  }
}

function sessionId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new AgentError('Agent did not return a valid session ID.');
  }
  return value;
}

// Claude Code: read-only file tools, no MCP servers, no settings, hooks or
// plugins. The first call starts a session; later calls resume it.
// choose() changes the model and effort for the next turn; the session resumes
// with the new values, which is how the relay raises an agent's tier.
export function claudeAdapter({ bin = process.env.RELAY_CLAUDE_BIN || 'claude', model, effort } = {}) {
  let choice = claudeChoice({ model, effort });
  let session;
  return {
    get session() { return session; },
    choose(pick) { choice = claudeChoice(pick); },
    async send(prompt, options) {
      const args = ['--print', '--output-format', 'json', '--json-schema', JSON.stringify(REPLY_SCHEMA),
        '--permission-mode', 'dontAsk', '--safe-mode', '--restricted', '--tools', 'Read,Grep,Glob',
        '--allowedTools', 'Read,Grep,Glob', '--strict-mcp-config',
        '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--no-chrome', '--max-turns', '20', ...choice];
      if (session) args.push('--resume', session);
      args.push('--', prompt);
      const result = parseJson(await run(bin, args, options));
      if (result.is_error || result.subtype !== 'success') {
        throw new AgentError('Claude Code did not complete the turn.');
      }
      session = sessionId(result.session_id);
      return validateReply(result.structured_output ?? parseJson(result.result));
    },
  };
}

// Codex, by access level:
//   read  (default) read-only sandbox, no user config, rules, MCP servers, apps,
//         hooks or plugins;
//   tools read-only sandbox with the user's config, so MCP servers such as
//         Atlassian load for lookups;
//   act   full access with the user's config, to do what the request names.
// The session id comes from the first `thread.started` event.
export function codexAdapter({ bin = process.env.RELAY_CODEX_BIN || 'codex', access = 'read', model, effort } = {}) {
  let choice = codexChoice({ model, effort });
  const sandbox = access === 'act' ? 'danger-full-access' : 'read-only';
  const userConfig = access === 'read' ? ['--ignore-user-config'] : [];
  const isolation = access === 'read' ? ['-c', 'mcp_servers={}', '-c', 'plugins={}', '--disable', 'apps', '--disable', 'hooks', '--disable', 'plugins'] : [];
  let session;
  const dir = mkdtempSync(join(tmpdir(), 'agent-relay-'));
  const schema = join(dir, 'schema.json');
  const last = join(dir, 'last.txt');
  writeFileSync(schema, JSON.stringify(REPLY_SCHEMA));
  return {
    get session() { return session; },
    choose(pick) { choice = codexChoice(pick); },
    cleanup() { rmSync(dir, { recursive: true, force: true }); },
    async send(prompt, options) {
      const common = ['--json', ...userConfig, '--ignore-rules', '-c', 'approval_policy="never"',
        ...isolation, ...choice, '--skip-git-repo-check', '--output-schema', schema, '-o', last];
      // `codex exec resume` has no -s flag, hence the -c override.
      const args = session
        ? ['exec', 'resume', ...common, '-c', `sandbox_mode="${sandbox}"`, session, '--', prompt]
        : ['exec', ...common, '-s', sandbox, '--', prompt];
      rmSync(last, { force: true });
      const out = await run(bin, args, options);
      const started = out.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((e) => e?.type === 'thread.started');
      session = sessionId(started?.thread_id ?? session);
      if (!existsSync(last)) throw new AgentError('Codex wrote no final message');
      return validateReply(parseJson(readFileSync(last, 'utf8')));
    },
  };
}
