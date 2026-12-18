// Which model and effort each agent runs with, and how much it may touch.
// The caller picks the tier and the access; the agent being asked can't
// change its own model once started. The relay raises an agent's tier when
// a reply says the answer wasn't good enough (see lib/relay.mjs).

// Cheapest first. A preset leaves a value out to keep that CLI's own default.
// Codex model names change often and differ by account, so presets set only its
// effort; set a model per tier in the config's `presets` when you want one.
export const TIERS = ['light', 'standard', 'deep'];
export const DEFAULT_PRESETS = {
  light: { claude: { model: 'haiku', effort: 'low' }, codex: { effort: 'low' } },
  standard: { claude: { model: 'sonnet', effort: 'medium' }, codex: { effort: 'medium' } },
  deep: { claude: { model: 'opus', effort: 'high' }, codex: { effort: 'high' } },
};
// Older names, kept so existing commands and skills keep working.
export const ALIASES = { test: 'light', question: 'standard', review: 'deep' };
export const DEFAULT_TASK = 'standard';
export const ACCESS = ['read', 'tools', 'act'];

const EFFORTS = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['minimal', 'low', 'medium', 'high', 'xhigh'],
};
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export class ModelError extends Error {}

function presetTable(presets = {}) {
  const tasks = { ...DEFAULT_PRESETS };
  for (const [name, preset] of Object.entries(presets ?? {})) {
    const key = ALIASES[name] ?? name;
    tasks[key] = {
      claude: { ...tasks[key]?.claude, ...preset?.claude },
      codex: { ...tasks[key]?.codex, ...preset?.codex },
    };
  }
  return tasks;
}

function check(agent, pick) {
  if (pick.model !== undefined && (typeof pick.model !== 'string' || !MODEL.test(pick.model))) {
    throw new ModelError(`Invalid ${agent} model name: ${pick.model}`);
  }
  if (pick.effort !== undefined && !EFFORTS[agent].includes(pick.effort)) {
    throw new ModelError(`Invalid ${agent} effort "${pick.effort}". Use one of: ${EFFORTS[agent].join(', ')}.`);
  }
  return pick;
}

// presets: the config's `presets`, merged over the defaults per tier and agent.
// overrides: { claude: { model, effort }, codex: { model, effort } } from flags.
// Returns { claude: {tier, model, effort}, codex: {...} }.
export function resolveModels({ task = DEFAULT_TASK, presets = {}, overrides = {} } = {}) {
  const tasks = presetTable(presets);
  const tier = ALIASES[task] ?? task;
  if (!Object.hasOwn(tasks, tier)) {
    const names = [...Object.keys(tasks), ...Object.keys(ALIASES)];
    throw new ModelError(`Unknown --task "${task}". Use one of: ${names.join(', ')}.`);
  }
  // Check every tier now, so a bad preset fails at start rather than mid-run on a raise.
  for (const name of Object.keys(tasks)) for (const agent of ['claude', 'codex']) check(agent, { ...tasks[name][agent] });
  const chosen = {};
  for (const agent of ['claude', 'codex']) {
    const pick = { ...tasks[tier][agent] };
    let pinned = false;
    for (const key of ['model', 'effort']) {
      if (overrides[agent]?.[key] !== undefined) { pick[key] = overrides[agent][key]; pinned = true; }
    }
    // A model or effort set by flag is the caller's explicit choice: never raised.
    chosen[agent] = { tier, ...check(agent, pick), ...(pinned ? { pinned: true } : {}) };
  }
  return chosen;
}

// The next tier up for one agent, or null at the top, for a custom tier, or when
// the caller pinned the agent's model or effort with a flag.
// Escalation uses the preset, not the flags the run started with.
export function nextTier(agent, current, presets = {}) {
  if (current.pinned) return null;
  const i = TIERS.indexOf(current.tier);
  if (i < 0 || i === TIERS.length - 1) return null;
  const tier = TIERS[i + 1];
  return { tier, ...check(agent, { ...presetTable(presets)[tier][agent] }) };
}

export function checkAccess(access) {
  if (!ACCESS.includes(access)) throw new ModelError(`Unknown --access "${access}". Use one of: ${ACCESS.join(', ')}.`);
  return access;
}

export function describeModel({ tier, model, effort } = {}) {
  return `${tier ? `${tier} (` : ''}${model ?? 'default model'}, ${effort ?? 'default'} effort${tier ? ')' : ''}`;
}
