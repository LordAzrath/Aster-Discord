'use strict';

const OWNER_APPROVAL_ACTIONS = new Set([
  // Retained only as an owner-authority classification; execution no longer queues approval prompts.
  'discord.guild.create', 'discord.guild.delete', 'discord.channel.create', 'discord.channel.delete',
  'discord.category.create', 'discord.category.delete', 'discord.role.create', 'discord.role.delete',
  'discord.permission.change', 'memory.archive', 'memory.delete', 'memory.move', 'backup.restore', 'configuration.change'
]);
const CREATOR_APPROVAL_ACTIONS = new Set([
  'core.instructions.change', 'core.authority.change',
  'core.purpose.change', 'runtime.security.change',
  'identity.foundation.change'
]);
const AUTONOMOUS_ACTIONS = new Set([
  'memory.create', 'memory.update', 'memory.link',
  'file.read', 'file.write', 'file.search',
  'discord.message.send', 'discord.message.edit',
  'discord.reaction.add', 'discord.thread.create',
  'discord.channel.update', 'web.search'
]);

function createAutonomyPolicy({ ownerUserIds = [], creatorUserIds = [], hasConsent = () => false } = {}) {
  const owners = new Set(ownerUserIds.map(String));
  const creators = new Set((creatorUserIds.length ? creatorUserIds : ownerUserIds).map(String));

  function evaluate({ action, actorId = null, scope = null } = {}) {
    const key = String(action || '').trim().toLowerCase();
    if (!key) return { allowed: false, requiresApproval: false, authority: 'unknown', reason: 'An action identifier is required.' };
    const actor = actorId === null ? null : String(actorId);
    const isCreator = Boolean(actor && creators.has(actor));
    const isOwner = Boolean(actor && (owners.has(actor) || isCreator));

    if (CREATOR_APPROVAL_ACTIONS.has(key)) {
      // Creator-only controls cannot be delegated through a general consent record.
      return {
        allowed: isCreator, requiresApproval: false,
        authority: 'creator', reason: isCreator ? 'Creator authority verified.' : 'Creator identity is required.'
      };
    }
    if (OWNER_APPROVAL_ACTIONS.has(key)) {
      const consented = Boolean(hasConsent(key, scope, 'owner'));
      return {
        allowed: isOwner || consented, requiresApproval: false,
        authority: 'owner', reason: isOwner ? 'Owner authority verified; supported action executes autonomously.' : consented ? 'Stored owner consent verified; supported action executes autonomously.' : 'Configured owner authority or an exact stored consent is required for this high-impact action.'
      };
    }
    if (AUTONOMOUS_ACTIONS.has(key)) {
      return { allowed: true, requiresApproval: false, authority: 'configured-autonomy', reason: 'Action is permitted by the default autonomy policy; execution must still enforce scope and platform permissions.' };
    }
    return { allowed: false, requiresApproval: false, authority: 'unclassified', reason: 'Unclassified actions fail closed and require owner review.' };
  }

  return Object.freeze({ evaluate, isOwner: (id) => owners.has(String(id)) || creators.has(String(id)), isCreator: (id) => creators.has(String(id)) });
}

module.exports = { createAutonomyPolicy, OWNER_APPROVAL_ACTIONS, CREATOR_APPROVAL_ACTIONS, AUTONOMOUS_ACTIONS };