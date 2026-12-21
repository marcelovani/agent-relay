import { statSync } from 'node:fs';
import { AgentError, claudeAdapter, codexAdapter, validateReply } from './agents.mjs';
import { loadConfig } from './config.mjs';
import { checkAccess, describeModel, nextTier, resolveModels } from './models.mjs';
import { AGENTS, OTHER, buildPrompt, firstSpeaker, resumePrompt } from './prompts.mjs';
import { appendTurn, closeTranscript, createTranscript, isValidSlug, quotedMessage } from './transcript.mjs';

export class InputError extends Error {}

// Alternates the two agents until one says the request is answered or that the
// developer must act, the turn limit is reached, or a turn fails. Each turn is
// saved as soon as it returns, so an interrupted run still leaves a record.
export async function runRelay(request, opts = {}) {
  // Presets live in the config too, so it is skipped only when nothing needs it.
  const config = opts.chatsDir && opts.developer && opts.models ? {} : loadConfig();
  const {
    chatsDir = config.chatsDir,
    developer = config.developer,
    cwd = process.cwd(),
    first = firstSpeaker(request),
    maxTurns = 8,
    slug,
    timeoutMs = 15 * 60 * 1000,
    signal,
    adapters: suppliedAdapters,
    access = 'read',
    presets = config.presets,
    models = resolveModels({ presets }),
    log = (m) => process.stderr.write(`${m}\n`),
  } = opts;

  if (!request.trim() || !Object.hasOwn(AGENTS, first) || !Number.isSafeInteger(maxTurns) || maxTurns < 1) {
    throw new InputError('Provide a request, a valid first agent, and a positive turn limit.');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new InputError('Use a positive number of minutes for --turn-minutes.');
  }
  if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
    throw new InputError(`--cwd is not a folder: ${cwd}`);
  }
  if (slug !== undefined && !isValidSlug(slug)) {
    throw new InputError('Use up to 64 lowercase letters, digits, and separating hyphens for --slug.');
  }

  checkAccess(access);
  const file = createTranscript(chatsDir, request, { slug });
  appendTurn(file, developer, `${quotedMessage(request)}\n\n_Started by the relay runner. ${AGENTS[first]} speaks first; at most ${maxTurns} turns. Claude Code: ${describeModel(models.claude)}. Codex: ${describeModel(models.codex)}, ${access} access._`, AGENTS[first]);
  log(`Transcript: ${file}`);

  let adapters = suppliedAdapters;
  let speaker = first;
  let lastMessage;
  let outcome = { status: 'stopped', note: `Stopped at the ${maxTurns}-turn limit without an answer.` };

  try {
    adapters ??= { claude: claudeAdapter(models.claude), codex: codexAdapter({ access, ...models.codex }) };
    const tiers = { claude: models.claude, codex: models.codex };
    const started = { claude: false, codex: false };
    // Raises one agent a tier. Returns false at the top, so the run goes on as is.
    const raise = (agent, why) => {
      const up = nextTier(agent, tiers[agent], presets);
      if (!up) return false;
      tiers[agent] = up;
      adapters[agent].choose?.(up);
      appendTurn(file, 'Relay', `${AGENTS[agent]} raised to ${describeModel(up)}: ${why}.`, AGENTS[agent]);
      log(`${AGENTS[agent]} raised to ${up.tier}.`);
      return true;
    };
    let retry;
    for (let i = 1; i <= maxTurns; i++) {
      log(`Turn ${i}: ${AGENTS[speaker]}...`);
      if (signal?.aborted) throw new AgentError('Run interrupted.');
      // Each agent gets the full rules on its first turn, then resumes its own session.
      const prompt = retry ?? (started[speaker] ? resumePrompt(speaker, lastMessage)
        : buildPrompt(speaker, request, lastMessage, developer, { access }));
      retry = undefined;
      const reply = validateReply(await adapters[speaker].send(prompt, { cwd, timeoutMs, signal }));
      started[speaker] = true;
      // "me": the agent says it couldn't do this well; repeat its turn one tier up.
      if (reply.escalate === 'me' && i < maxTurns && raise(speaker, 'it asked for more effort')) {
        appendTurn(file, AGENTS[speaker], quotedMessage(reply.message), AGENTS[speaker]);
        retry = `${prompt}\n\nYou asked for more effort, and now have it. Answer again, fully.`;
        continue;
      }
      // The other agent gets to check a first answer (even one given after a
      // "me" retry), if there is a turn left for it.
      const status = !started[OTHER[speaker]] && i < maxTurns && reply.status === 'done' ? 'continue' : reply.status;
      const waitingOn = status === 'done' ? 'None'
        : status === 'continue' && i < maxTurns ? AGENTS[OTHER[speaker]] : developer;
      appendTurn(file, AGENTS[speaker], quotedMessage(reply.message), waitingOn);
      // "you": the other agent's last answer wasn't good enough; it answers this
      // at a higher tier. Only when it has answered before and will answer again.
      if (reply.escalate === 'you' && started[OTHER[speaker]] && status === 'continue' && i < maxTurns) {
        raise(OTHER[speaker], `${AGENTS[speaker]} found its last answer not good enough`);
      }
      if (status !== 'continue') {
        outcome = { status, note: reply.message };
        break;
      }
      lastMessage = reply.message;
      speaker = OTHER[speaker];
    }
  } catch (e) {
    outcome = {
      status: signal?.aborted ? 'stopped' : 'failed',
      note: e instanceof AgentError ? `${AGENTS[speaker]}: ${e.message}` : `${AGENTS[speaker]} could not finish the turn.`,
    };
  } finally {
    for (const adapter of Object.values(adapters ?? {})) {
      try {
        adapter.cleanup?.();
      } catch {
        log('Unable to remove temporary agent files.');
      }
    }
  }

  const sessions = Object.entries(adapters ?? {}).map(([k, a]) => `${AGENTS[k]} \`${a.session ?? 'not started'}\``).join(', ');
  const summary = ['done', 'blocked'].includes(outcome.status) ? 'See the last agent reply.' : outcome.note;
  appendTurn(file, 'Relay', `Outcome: **${outcome.status}**. ${summary}\n\nSessions: ${sessions}.`, 'None');
  closeTranscript(file);
  log(`Outcome: ${outcome.status}`);
  return { file, ...outcome };
}
