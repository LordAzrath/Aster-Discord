'use strict';

const TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'release-validation',
    version: 1,
    title: 'Release validation',
    goal: 'Validate a release candidate without publishing or merging it.',
    priority: 4,
    steps: Object.freeze([
      Object.freeze({ id: 'inspect', title: 'Inspect changed files and release scope', replaySafe: true, idempotencyKey: 'release-inspect-001' }),
      Object.freeze({ id: 'tests', title: 'Run automated tests and syntax checks', replaySafe: true, idempotencyKey: 'release-tests-001' }),
      Object.freeze({ id: 'review', title: 'Review CI results and unresolved risks', replaySafe: true, idempotencyKey: 'release-review-001', dependsOn: ['tests'] })
    ])
  }),
  Object.freeze({
    id: 'memory-review',
    version: 1,
    title: 'Memory maintenance review',
    goal: 'Review memory quality and propose safe maintenance actions. Do not mutate records.',
    priority: 3,
    steps: Object.freeze([
      Object.freeze({ id: 'integrity', title: 'Check memory store integrity', replaySafe: true, idempotencyKey: 'memory-integrity-001' }),
      Object.freeze({ id: 'quality', title: 'Review stale, uncertain and duplicate candidates', replaySafe: true, idempotencyKey: 'memory-quality-001', dependsOn: ['integrity'] }),
      Object.freeze({ id: 'report', title: 'Prepare an advisory report for owner review', replaySafe: true, idempotencyKey: 'memory-report-001', dependsOn: ['quality'] })
    ])
  }),
  Object.freeze({
    id: 'discord-server-audit',
    version: 1,
    title: 'Discord server audit',
    goal: 'Inspect server configuration and report findings. Do not change server settings.',
    priority: 3,
    steps: Object.freeze([
      Object.freeze({ id: 'channels', title: 'Review channel and forum structure', replaySafe: true, idempotencyKey: 'server-channels-001' }),
      Object.freeze({ id: 'roles', title: 'Review roles and permission configuration', replaySafe: true, idempotencyKey: 'server-roles-001' }),
      Object.freeze({ id: 'report', title: 'Summarise findings and suggested changes', replaySafe: true, idempotencyKey: 'server-report-001', dependsOn: ['channels', 'roles'] })
    ])
  })
]);

function createTaskTemplates({ taskStore } = {}) {
  if (!taskStore || typeof taskStore.createTask !== 'function') throw new TypeError('A durable task store is required.');
  function list() {
    return TEMPLATES.map(({ id, title, goal, priority, steps }) => ({
      id, version: TEMPLATES.find(item => item.id === id).version, title, goal, priority,
      steps: steps.map(step => ({ id: step.id, title: step.title, dependsOn: [...(step.dependsOn || [])] }))
    }));
  }
  function get(templateId) {
    const template = TEMPLATES.find(item => item.id === String(templateId));
    if (!template) throw new Error('Unknown task template.');
    return {
      ...template,
      steps: template.steps.map(step => ({ ...step, dependsOn: [...(step.dependsOn || [])] }))
    };
  }
  function create(templateId, overrides = {}) {
    const template = get(templateId);
    const title = overrides.title === undefined ? template.title : String(overrides.title).trim();
    const goal = overrides.goal === undefined ? template.goal : String(overrides.goal).trim();
    const priority = overrides.priority === undefined ? template.priority : Number(overrides.priority);
    if (!title || title.length > 180 || !goal || goal.length > 4000) throw new Error('Template overrides require a valid title and goal.');
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new Error('Task priority must be an integer from 1 to 5.');
    // Template steps and their safety/idempotency metadata are fixed; callers may customise only task-level fields.
    return taskStore.createTask({
      title, goal, priority,
      source: 'template:' + template.id,
      steps: template.steps.map(step => ({ ...step, dependsOn: [...(step.dependsOn || [])] }))
    });
  }
  return Object.freeze({ list, get, create });
}

module.exports = { createTaskTemplates, TASK_TEMPLATES: TEMPLATES };
