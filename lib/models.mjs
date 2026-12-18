// Which model and effort each agent runs with. The caller picks a task kind
// (or explicit values); the agent being asked can't change its own model once
// its process has started, so the choice is made here, before it starts.

// Cheapest first. A preset leaves a value out to keep that CLI's own default.
// Codex model names change often and differ by account, so presets set only its
// effort; set a model per task in the config's `presets` when you want one.
export const DEFAULT_PRESETS = {
  test: { claude: { model: 'haiku', effort: 'low' }, codex: { effort: 'low' } },
  question: { claude: { model: 'sonnet', effort: 'medium' }, codex: { effort: 'medium' } },
  review: { claude: { model: 'opus', effort: 'high' }, codex: { effort: 'high' } },
};
export const DEFAULT_TASK = 'question';

const EFFORTS = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['minimal', 'low', 'medium', 'high', 'xhigh'],
};
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export class ModelError extends Error {}

// presets: the config's `presets`, merged over the defaults per task and agent.
// overrides: { claude: { model, effort }, codex: { model, effort } } from flags.
export function resolveModels({ task = DEFAULT_TASK, presets = {}, overrides = {} } = {}) {
  const tasks = { ...DEFAULT_PRESETS };
  for (const [name, preset] of Object.entries(presets ?? {})) {
    tasks[name] = {
      claude: { ...tasks[name]?.claude, ...preset?.claude },
      codex: { ...tasks[name]?.codex, ...preset?.codex },
    };
  }
  if (!Object.hasOwn(tasks, task)) {
    throw new ModelError(`Unknown --task "${task}". Use one of: ${Object.keys(tasks).join(', ')}.`);
  }
  const chosen = {};
  for (const agent of ['claude', 'codex']) {
    const pick = { ...tasks[task][agent] };
    for (const key of ['model', 'effort']) {
      if (overrides[agent]?.[key] !== undefined) pick[key] = overrides[agent][key];
    }
    if (pick.model !== undefined && !MODEL.test(pick.model)) {
      throw new ModelError(`Invalid ${agent} model name: ${pick.model}`);
    }
    if (pick.effort !== undefined && !EFFORTS[agent].includes(pick.effort)) {
      throw new ModelError(`Invalid ${agent} effort "${pick.effort}". Use one of: ${EFFORTS[agent].join(', ')}.`);
    }
    chosen[agent] = pick;
  }
  return chosen;
}

export function describeModel({ model, effort } = {}) {
  return `${model ?? 'default model'}, ${effort ?? 'default'} effort`;
}
