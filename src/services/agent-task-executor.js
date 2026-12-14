'use strict';

function createAgentTaskExecutor({ taskStore, agentRuntime, ownerUserId, intervalMs = 3000, onEvent = () => {} } = {}) {
  if (!taskStore || typeof taskStore.listTasks !== 'function' || typeof taskStore.transition !== 'function') {
    throw new TypeError('A durable task store is required.');
  }
  if (!agentRuntime || typeof agentRuntime.respond !== 'function') throw new TypeError('An agent runtime is required.');
  const owner = String(ownerUserId || '');
  if (!/^\d{17,20}$/.test(owner)) throw new TypeError('A configured owner user ID is required.');
  const interval = Math.max(1000, Math.min(30000, Number(intervalMs) || 3000));
  let timer = null;
  let inFlight = false;
  let closed = false;
  let lastError = null;
  let lastBlockedReason = null;
  let lastRunAt = null;
  let completedSteps = 0;

  async function tick() {
    if (closed || inFlight) return { skipped: true };
    const runtime = agentRuntime.getStatus?.();
    if (!runtime?.chatReady) {
      const reason = String(runtime?.chatUnavailableReason || 'AI is not ready.').slice(0, 240);
      const queued = taskStore.listTasks({ status: 'queued', limit: 1 })[0];
      if (queued && reason !== lastBlockedReason) {
        lastBlockedReason = reason;
        onEvent({ type: 'blocked', task: queued, reason });
      }
      return { skipped: true, reason };
    }
    lastBlockedReason = null;
    inFlight = true;
    lastRunAt = new Date().toISOString();
    try {
      const running = taskStore.listTasks({ status: 'running', limit: 1 })[0];
      const queued = running ? null : taskStore.listTasks({ status: 'queued', limit: 1 })[0];
      const task = running || queued;
      if (!task) return { idle: true };
      if (task.snoozedUntil && Date.parse(task.snoozedUntil) > Date.now()) return { idle: true };
      if (task.status === 'queued') taskStore.transition(task.id, 'running');
      const current = taskStore.getTask(task.id);
      const step = (current.steps || []).find(item => item.status === 'pending');
      if (!step) {
        if ((current.steps || []).every(item => item.status === 'completed')) {
          const done = taskStore.transition(task.id, 'completed', { resultSummary: 'All planned steps were completed and checkpointed.' });
          onEvent({ type: 'completed', task: done });
          return { completed: true, taskId: task.id };
        }
        const failed = taskStore.transition(task.id, 'failed', { errorCode: 'TASK_BLOCKED', resultSummary: 'No runnable step remains. Review dependencies and checkpoints.' });
        onEvent({ type: 'failed', task: failed });
        return { failed: true, taskId: task.id };
      }
      taskStore.checkpoint(task.id, { stepId: step.id, status: 'running' });
      onEvent({ type: 'step-started', task: current, step });
      const prompt = [
        'Execute one step of an owner-created Aster task. Use available tools when the step requires live information or an action.',
        'TASK: ' + current.title,
        'GOAL: ' + (current.goal || current.title),
        'STEP: ' + step.title,
        'COMPLETED CHECKPOINTS: ' + JSON.stringify((current.steps || []).filter(item => item.status === 'completed').map(item => ({ id: item.id, title: item.title, checkpoint: item.checkpoint?.summary || null }))),
        'Complete only this step. Do not claim an action succeeded unless the relevant tool confirms it. Respect all normal Aster permissions and owner-approval requirements. If an action requires approval, state that clearly and do not claim it was completed.'
      ].join('\n\n');
      const result = await agentRuntime.respond({
        userId: owner,
        taskType: 'specialist',
        agentRole: 'specialist',
        message: prompt,
        skipCoordinator: true,
        skipReview: true
      });
      const approvalIds = Array.isArray(result?.pendingApprovals)
        ? [...new Set(result.pendingApprovals.map(item => String(item?.id || '')).filter(id => /^[0-9a-f-]{36}$/i.test(id)))]
        : [];
      const approvalPending = approvalIds.length > 0 || /\b(?:awaiting|pending|requires?|needs?)\b.{0,40}\b(?:owner\s+)?approval\b|\b(?:owner\s+)?approval\b.{0,40}\b(?:pending|required|needed)\b/i.test(String(result?.text || ''));
      if (result?.status === 'complete' && approvalPending && approvalIds.length === 0) {
        const failed = taskStore.transition(task.id, 'failed', {
          errorCode: 'TASK_APPROVAL_UNLINKED',
          resultSummary: 'Aster reported that an action needs owner approval, but no verifiable approval ID was returned. The task was stopped instead of waiting indefinitely. Review the pending approvals and verify the action before creating a fresh task.'
        });
        onEvent({ type: 'failed', task: failed, step });
        return { failed: true, taskId: task.id, reason: 'Approval request could not be linked to a verifiable approval ID.' };
      }
      if (result?.status === 'complete' && approvalPending) {
        const waiting = taskStore.transition(task.id, 'waiting-approval', {
          resultSummary: 'Aster submitted an action that is waiting for owner approval. Review it in Companion → Work. The task will resume automatically after its linked approval is completed.',
          approvalIds
        });
        onEvent({ type: 'waiting-approval', task: waiting, step, approvalIds });
        return { waitingApproval: true, taskId: task.id, stepId: step.id, approvalIds };
      }
      if (result?.status !== 'complete' || !String(result.text || '').trim()) {
        const failed = taskStore.transition(task.id, 'failed', {
          errorCode: 'TASK_STEP_FAILED',
          resultSummary: String(result?.reason || 'The model could not complete the current task step.').slice(0, 1800)
        });
        onEvent({ type: 'failed', task: failed, step });
        lastError = result?.reason || 'Task step failed.';
        return { failed: true, taskId: task.id };
      }
      taskStore.checkpoint(task.id, { stepId: step.id, status: 'completed', summary: result.text });
      completedSteps++;
      const refreshed = taskStore.getTask(task.id);
      if ((refreshed.steps || []).every(item => item.status === 'completed')) {
        const done = taskStore.transition(task.id, 'completed', { resultSummary: result.text });
        onEvent({ type: 'completed', task: done, step });
        return { completed: true, taskId: task.id };
      }
      onEvent({ type: 'step-completed', task: refreshed, step, summary: result.text });
      lastError = null;
      return { stepCompleted: true, taskId: task.id, stepId: step.id };
    } catch (error) {
      lastError = String(error?.message || error).slice(0, 240);
      onEvent({ type: 'error', error: lastError });
      return { failed: true, error: lastError };
    } finally {
      inFlight = false;
    }
  }

  async function resolveApproval(approvalId) {
    if (closed || !/^[0-9a-f-]{36}$/i.test(String(approvalId || ''))) return [];
    const resumed = [];
    for (const task of taskStore.listTasks({ status: 'waiting-approval', limit: 200, includeSnoozed: true })) {
      if (!(task.approvalIds || []).includes(String(approvalId))) continue;
      const updated = taskStore.resolveApproval(task.id, String(approvalId));
      if (updated?.status === 'queued') {
        resumed.push(updated.id);
        onEvent({ type: 'approval-resolved', task: updated, approvalId: String(approvalId) });
      }
    }
    if (resumed.length) await tick();
    return resumed;
  }

  function rejectApproval(approvalId) {
    if (closed || !/^[0-9a-f-]{36}$/i.test(String(approvalId || ''))) return [];
    const paused = [];
    for (const task of taskStore.listTasks({ status: 'waiting-approval', limit: 200, includeSnoozed: true })) {
      if (!(task.approvalIds || []).includes(String(approvalId))) continue;
      const cancelApprovalIds = task.approvalIds.filter(value => value !== String(approvalId));
      const updated = taskStore.rejectApproval(task.id, String(approvalId));
      if (updated?.status === 'paused') {
        paused.push({ taskId: updated.id, cancelApprovalIds });
        onEvent({ type: 'approval-rejected', task: updated, approvalId: String(approvalId) });
      }
    }
    return paused;
  }

  function start() {
    if (closed || timer) return;
    timer = setInterval(() => { void tick(); }, interval);
    timer.unref?.();
    void tick();
  }
  function close() {
    if (closed) return;
    closed = true;
    if (timer) clearInterval(timer);
    timer = null;
  }
  function getStatus() {
    return Object.freeze({ running: Boolean(timer) && !closed, inFlight, intervalMs: interval, lastRunAt, lastError, completedSteps });
  }
  return Object.freeze({ start, tick, resolveApproval, rejectApproval, close, getStatus });
}

module.exports = { createAgentTaskExecutor };
