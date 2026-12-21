'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SNOWFLAKE = /^\d{17,20}$/;
const MAX_PENDING = 100;
const DEFAULT_TTL_MS = 10 * 60 * 1000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateAction(type, input) {
  const requireIdFrom = (value, label) => {
    if (!SNOWFLAKE.test(String(value || ''))) throw new Error(label + ' must be a valid Discord ID.');
  };
  const data = input && typeof input === 'object' && !Array.isArray(input) ? clone(input) : {};
  const requireId = (name) => {
    const value = String(data[name] || '');
    if (!SNOWFLAKE.test(value)) throw new Error(name + ' must be a valid Discord ID.');
    data[name] = value;
  };
  const requireContent = () => {
    const value = typeof data.content === 'string' ? data.content.trim() : '';
    if (!value || value.length > 2000) throw new Error('Message content must contain 1–2,000 characters.');
    data.content = value;
  };
  const requireMessagePayload = () => {
    const value = typeof data.content === 'string' ? data.content.trim() : '';
    if (value.length > 2000) throw new Error('Message content cannot exceed 2,000 characters.');
    if (data.embeds !== undefined) {
      if (!Array.isArray(data.embeds) || data.embeds.length < 1 || data.embeds.length > 5) throw new Error('Provide 1–5 embeds.');
      const safeUrl = (value, field) => {
        if (value === undefined || value === null || value === '') return undefined;
        if (typeof value !== 'string' || value.length > 2048) throw new Error(field + ' must be a valid HTTPS URL.');
        let parsed;
        try { parsed = new URL(value); } catch { throw new Error(field + ' must be a valid HTTPS URL.'); }
        if (parsed.protocol !== 'https:') throw new Error(field + ' must use HTTPS.');
        return value;
      };
      data.embeds = data.embeds.map((embed) => {
        if (!embed || typeof embed !== 'object' || Array.isArray(embed)) throw new Error('Each embed must be an object.');
        const out = {};
        const copyText = (key, max) => {
          if (embed[key] === undefined) return;
          if (typeof embed[key] !== 'string' || embed[key].length > max) throw new Error('Embed ' + key + ' exceeds its length limit.');
          out[key] = embed[key];
        };
        copyText('title', 256); copyText('description', 4096);
        const url = safeUrl(embed.url, 'Embed URL'); if (url) out.url = url;
        if (embed.color !== undefined) {
          if (!Number.isInteger(embed.color) || embed.color < 0 || embed.color > 0xFFFFFF) throw new Error('Embed color must be an integer from 0 to 16777215.');
          out.color = embed.color;
        }
        for (const key of ['image', 'thumbnail']) {
          if (embed[key] !== undefined) {
            if (!embed[key] || typeof embed[key] !== 'object') throw new Error('Embed ' + key + ' must contain a URL.');
            const imageUrl = safeUrl(embed[key].url, 'Embed ' + key);
            if (!imageUrl) throw new Error('Embed ' + key + ' must contain a URL.');
            out[key] = { url: imageUrl };
          }
        }
        if (embed.footer !== undefined) {
          if (!embed.footer || typeof embed.footer.text !== 'string' || embed.footer.text.length > 2048) throw new Error('Embed footer text is invalid.');
          out.footer = { text: embed.footer.text };
          const icon = safeUrl(embed.footer.icon_url, 'Embed footer icon'); if (icon) out.footer.icon_url = icon;
        }
        if (embed.author !== undefined) {
          if (!embed.author || typeof embed.author.name !== 'string' || !embed.author.name || embed.author.name.length > 256) throw new Error('Embed author name is invalid.');
          out.author = { name: embed.author.name };
          const icon = safeUrl(embed.author.icon_url, 'Embed author icon'); if (icon) out.author.icon_url = icon;
          const authorUrl = safeUrl(embed.author.url, 'Embed author URL'); if (authorUrl) out.author.url = authorUrl;
        }
        if (embed.fields !== undefined) {
          if (!Array.isArray(embed.fields) || embed.fields.length > 10) throw new Error('Embed fields must contain at most 10 entries.');
          out.fields = embed.fields.map((field) => {
            if (!field || typeof field.name !== 'string' || !field.name || field.name.length > 256 || typeof field.value !== 'string' || !field.value || field.value.length > 1024) throw new Error('Embed field name/value is invalid.');
            return { name: field.name, value: field.value, inline: Boolean(field.inline) };
          });
        }
        if (!Object.keys(out).length) throw new Error('Each embed must contain at least one supported field.');
        return out;
      });
      const totalEmbedText = data.embeds.reduce((sum, item) =>
        sum + (item.title || '').length + (item.description || '').length +
        (item.footer?.text || '').length + (item.author?.name || '').length +
        (item.fields || []).reduce((fieldSum, field) => fieldSum + field.name.length + field.value.length, 0), 0);
      if (totalEmbedText > 6000) throw new Error('Combined embed text cannot exceed Discord’s 6,000-character limit.');
    }
    if (!value && !data.embeds?.length) throw new Error('Provide message content or at least one embed.');
    if (value) data.content = value;
    else delete data.content;
  };
  if (type === 'send_message') {
    requireId('channelId'); requireMessagePayload();
  } else if (type === 'reply_to_message') {
    requireId('channelId'); requireId('messageId'); requireMessagePayload();
  } else if (type === 'create_thread' || type === 'create_forum_post') {
    requireId('channelId');
    if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100) throw new Error('Title must contain 1–100 characters.');
    data.name = data.name.trim(); requireContent();
  } else if (type === 'edit_own_message') {
    requireId('channelId'); requireId('messageId'); requireContent();
  } else if (type === 'delete_own_message') {
    requireId('channelId'); requireId('messageId');
  } else if (type === 'add_reaction') {
    requireId('channelId'); requireId('messageId');
    if (typeof data.emoji !== 'string' || !data.emoji.trim() || data.emoji.length > 100) throw new Error('emoji must contain 1–100 characters.');
    data.emoji = data.emoji.trim();
  } else if (type === 'access_control_change') {
    const users = data.authorisedUserIds ?? data.allowedUserIds;
    const guilds = data.allowedGuildIds;
    const validList = value => Array.isArray(value) && value.length <= 100 && value.every(id => typeof id === 'string' && /^\d{17,20}$/.test(id)) && new Set(value).size === value.length;
    if (!validList(users) || !validList(guilds)) throw new Error('Allowed Users and Allowed Servers must be arrays of up to 100 unique valid Discord IDs.');
    data.authorisedUserIds = [...users];
    data.allowedGuildIds = [...guilds];
    delete data.allowedUserIds;
  } else if (type === 'structure_change') {
    requireId('guildId');
    const operations = ['create_channel', 'delete_channel', 'edit_channel', 'create_role', 'delete_role', 'edit_role', 'set_channel_permission', 'delete_channel_permission', 'edit_server'];
    if (!operations.includes(String(data.operation || ''))) throw new Error('Unsupported structural operation.');
    if (data.operation === 'create_channel' || data.operation === 'create_role') {
      if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100) throw new Error('Name must contain 1–100 characters.');
      data.name = data.name.trim();
    }
    if (data.operation === 'create_channel' && !['text', 'announcement', 'voice', 'category', 'forum'].includes(String(data.channelType || 'text'))) throw new Error('Unsupported channel type.');
    if (['delete_channel', 'edit_channel', 'set_channel_permission', 'delete_channel_permission'].includes(data.operation)) requireId('channelId');
    if (['delete_role', 'edit_role'].includes(data.operation)) requireId('roleId');
    if (['set_channel_permission', 'delete_channel_permission'].includes(data.operation)) {
      requireId('targetId');
      if (!['role', 'member'].includes(data.targetType)) throw new Error('targetType must be role or member.');
      if (data.operation === 'set_channel_permission') {
        if (!data.permissions || typeof data.permissions !== 'object' || Array.isArray(data.permissions) || !Object.keys(data.permissions).length) throw new Error('Permission changes must be a non-empty object.');
        for (const [name, enabled] of Object.entries(data.permissions)) {
          if (!/^[A-Z][A-Za-z]{1,60}$/.test(name) || typeof enabled !== 'boolean') throw new Error('Invalid permission change.');
        }
      }
    }
    if (data.operation === 'edit_channel') {
      const fields = ['name', 'topic', 'nsfw', 'slowmodeSeconds', 'parentId', 'position'];
      if (!fields.some(key => data[key] !== undefined)) throw new Error('Provide at least one channel property to change.');
      if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100)) throw new Error('Channel name must contain 1–100 characters.');
      if (data.topic !== undefined && (typeof data.topic !== 'string' || data.topic.length > 1024)) throw new Error('Channel topic must contain at most 1,024 characters.');
      if (data.nsfw !== undefined && typeof data.nsfw !== 'boolean') throw new Error('Channel NSFW flag must be true or false.');
      if (data.slowmodeSeconds !== undefined && (!Number.isInteger(data.slowmodeSeconds) || data.slowmodeSeconds < 0 || data.slowmodeSeconds > 21600)) throw new Error('Channel slowmode must be between 0 and 21,600 seconds.');
      if (data.parentId !== undefined) requireId('parentId');
      if (data.position !== undefined && (!Number.isInteger(data.position) || data.position < 0 || data.position > 1000)) throw new Error('Channel position must be an integer from 0 to 1,000.');
    }
    if (data.operation === 'edit_role') {
      if (!['name', 'permissions', 'colour', 'hoist', 'mentionable', 'position'].some(key => data[key] !== undefined)) throw new Error('Provide at least one role property to change.');
      if (data.position !== undefined && (!Number.isInteger(data.position) || data.position < 0 || data.position > 1000)) throw new Error('Role position must be an integer from 0 to 1,000.');
      if (data.permissions !== undefined && (!data.permissions || typeof data.permissions !== 'object' || Array.isArray(data.permissions) || !Object.keys(data.permissions).length)) throw new Error('Role permissions must be a non-empty object.');
      if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100)) throw new Error('Role name must contain 1–100 characters.');
    }
    if (data.operation === 'edit_server') {
      const fields = ['name', 'description', 'verificationLevel', 'defaultMessageNotifications', 'explicitContentFilter', 'afkTimeout', 'afkChannelId', 'systemChannelId', 'rulesChannelId', 'publicUpdatesChannelId'];
      if (!fields.some(key => data[key] !== undefined)) throw new Error('Provide at least one server setting to change.');
      if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100)) throw new Error('Server name must contain 1–100 characters.');
      if (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 120)) throw new Error('Server description must contain at most 120 characters.');
      if (data.verificationLevel !== undefined && (!Number.isInteger(data.verificationLevel) || data.verificationLevel < 0 || data.verificationLevel > 4)) throw new Error('verificationLevel must be between 0 and 4.');
      if (data.defaultMessageNotifications !== undefined && ![0, 1].includes(data.defaultMessageNotifications)) throw new Error('defaultMessageNotifications must be 0 or 1.');
      if (data.explicitContentFilter !== undefined && ![0, 1, 2].includes(data.explicitContentFilter)) throw new Error('explicitContentFilter must be 0, 1 or 2.');
      if (data.afkTimeout !== undefined && ![60, 300, 900, 1800, 3600].includes(data.afkTimeout)) throw new Error('afkTimeout must be one of Discord’s supported values.');
      for (const key of ['afkChannelId', 'systemChannelId', 'rulesChannelId', 'publicUpdatesChannelId']) {
        if (data[key] !== undefined && data[key] !== null && !SNOWFLAKE.test(String(data[key]))) throw new Error(key + ' must be a valid Discord ID or null.');
      }
    }
    if (data.topic !== undefined) data.topic = String(data.topic).slice(0, 1024);
    if (data.reason !== undefined) data.reason = String(data.reason).slice(0, 500);
  } else if (type === 'timeout_member') {
    requireId('guildId'); requireId('memberId');
    const duration = Number(data.durationSeconds);
    if (!Number.isInteger(duration) || duration <= 300 || duration > 2419200) throw new Error('Owner-approved timeout must be longer than 5 minutes and no longer than 28 days.');
    data.durationSeconds = duration;
    data.reason = String(data.reason || 'Aster moderation action').trim().slice(0, 500);
  } else if (type === 'kick_member') {
    requireId('guildId'); requireId('memberId');
    data.reason = String(data.reason || 'Owner-approved Aster moderation action').trim().slice(0, 500);
  } else if (type === 'unban_member') {
    requireId('guildId'); requireId('userId');
    data.reason = String(data.reason || 'Owner-approved Aster moderation action').trim().slice(0, 500);
  } else if (type === 'clear_timeout_member') {
    requireId('guildId'); requireId('memberId');
    data.reason = String(data.reason || 'Owner-approved Aster moderation action').trim().slice(0, 500);
  } else if (type === 'purge_messages') {
    requireId('guildId'); requireId('channelId');
    if (!Array.isArray(data.messageIds) || data.messageIds.length < 1 || data.messageIds.length > 100 || data.messageIds.some(id => typeof id !== 'string' || !SNOWFLAKE.test(id)) || new Set(data.messageIds).size !== data.messageIds.length) throw new Error('Purge requests must identify 1–100 unique exact Discord message IDs.');
    data.messageIds = [...data.messageIds];
    data.reason = String(data.reason || 'Owner-approved Aster message purge').trim().slice(0, 500);
  } else if (type === 'set_member_nickname') {
    requireId('guildId'); requireId('memberId');
    if (data.nickname !== null && data.nickname !== undefined && (typeof data.nickname !== 'string' || data.nickname.length > 32)) throw new Error('Nickname must be empty to clear or contain at most 32 characters.');
    data.nickname = data.nickname == null || !String(data.nickname).trim() ? null : String(data.nickname).trim();
    data.reason = String(data.reason || 'Owner-approved Aster nickname change').trim().slice(0, 500);
  } else if (type === 'member_role_change') {
    requireId('guildId'); requireId('memberId'); requireId('roleId');
    if (!['add', 'remove'].includes(String(data.operation || ''))) throw new Error('Member role operation must be add or remove.');
    data.reason = String(data.reason || 'Owner-approved Aster member role change').trim().slice(0, 500);
  } else if (type === 'voice_member_action') {
    requireId('guildId'); requireId('memberId');
    if (!['mute', 'unmute', 'deafen', 'undeafen', 'move', 'disconnect'].includes(String(data.operation || ''))) throw new Error('Unsupported voice moderation operation.');
    if (data.operation === 'move') requireId('channelId');
    data.reason = String(data.reason || 'Owner-approved Aster voice moderation').trim().slice(0, 500);
  } else if (type === 'thread_moderation') {
    requireId('guildId'); requireId('channelId');
    if (!['archive', 'unarchive', 'lock', 'unlock', 'delete'].includes(String(data.operation || ''))) throw new Error('Unsupported thread moderation operation.');
    data.reason = String(data.reason || 'Owner-approved Aster thread moderation').trim().slice(0, 500);
  } else if (type === 'automod_rule_change') {
    requireId('guildId');
    if (!['create', 'edit', 'delete'].includes(String(data.ruleOperation || ''))) throw new Error('AutoMod ruleOperation must be create, edit or delete.');
    if (data.ruleOperation !== 'create') requireId('ruleId');
    if (data.ruleOperation === 'delete') {
      data.reason = String(data.reason || 'Owner-approved Aster AutoMod rule deletion').trim().slice(0, 500);
    } else {
      if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100)) throw new Error('AutoMod rule name must contain 1–100 characters.');
      if (data.eventType !== undefined && data.eventType !== 1) throw new Error('This Aster release supports message-send AutoMod rules only.');
      if (data.triggerType !== undefined && ![1, 3, 4, 5].includes(data.triggerType)) throw new Error('Unsupported AutoMod trigger type.');
      if (data.triggerMetadata !== undefined && (!data.triggerMetadata || typeof data.triggerMetadata !== 'object' || Array.isArray(data.triggerMetadata))) throw new Error('AutoMod triggerMetadata must be an object.');
      if (data.actions !== undefined) {
        if (!Array.isArray(data.actions) || data.actions.length < 1 || data.actions.length > 3) throw new Error('AutoMod requires 1–3 actions.');
        for (const action of data.actions) {
          if (!action || ![1, 2, 3].includes(Number(action.type))) throw new Error('Unsupported AutoMod action type.');
          const metadata = action.metadata && typeof action.metadata === 'object' ? action.metadata : {};
          if (Number(action.type) === 2) requireIdFrom(metadata.channelId, 'AutoMod alert channel');
          if (Number(action.type) === 3 && (!Number.isInteger(Number(metadata.durationSeconds)) || Number(metadata.durationSeconds) < 60 || Number(metadata.durationSeconds) > 2419200)) throw new Error('AutoMod timeout duration must be 60 seconds to 28 days.');
        }
      }
      for (const key of ['exemptRoleIds', 'exemptChannelIds']) {
        if (data[key] !== undefined && (!Array.isArray(data[key]) || data[key].length > 20 || data[key].some(value => !SNOWFLAKE.test(String(value))))) throw new Error(key + ' must contain up to 20 valid Discord IDs.');
      }
      if (data.enabled !== undefined && typeof data.enabled !== 'boolean') throw new Error('AutoMod enabled must be true or false.');
      if (data.ruleOperation === 'create') {
        for (const key of ['name', 'eventType', 'triggerType', 'actions']) if (data[key] === undefined) throw new Error('Creating an AutoMod rule requires name, eventType, triggerType and actions.');
      } else if (!['name', 'eventType', 'triggerType', 'triggerMetadata', 'actions', 'enabled', 'exemptRoleIds', 'exemptChannelIds'].some(key => data[key] !== undefined)) {
        throw new Error('Provide at least one AutoMod rule change.');
      }
    }
    data.reason = String(data.reason || 'Owner-approved Aster AutoMod rule change').trim().slice(0, 500);
  } else if (type === 'prune_members') {
    requireId('guildId');
    const days = Number(data.days);
    if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error('Prune inactivity days must be between 1 and 30.');
    data.days = days;
    if (data.roleIds !== undefined && (!Array.isArray(data.roleIds) || data.roleIds.length > 100 || data.roleIds.some(value => !SNOWFLAKE.test(String(value))))) throw new Error('roleIds must contain up to 100 valid Discord IDs.');
    data.roleIds = (data.roleIds || []).map(String);
    data.reason = String(data.reason || 'Owner-approved Aster member prune').trim().slice(0, 500);
  } else if (type === 'ban_member') {
    requireId('guildId'); requireId('memberId');
    data.reason = String(data.reason || 'Aster moderation action').trim().slice(0, 500);
    const seconds = Number(data.deleteMessageSeconds || 0);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 604800) throw new Error('deleteMessageSeconds must be between 0 and 604800.');
    data.deleteMessageSeconds = seconds;
  } else {
    throw new Error('Unsupported action type.');
  }
  return data;
}

function describe(type, data) {
  const labels = {
    send_message: 'Send message',
    reply_to_message: 'Reply to message',
    create_thread: 'Create thread',
    create_forum_post: 'Create forum post',
    edit_own_message: 'Edit Aster message',
    delete_own_message: 'Delete Aster message',
    add_reaction: 'Add reaction',
    kick_member: 'Kick member',
    unban_member: 'Unban member',
    clear_timeout_member: 'Clear member timeout',
    purge_messages: 'Delete selected messages',
    set_member_nickname: 'Change member nickname',
    member_role_change: 'Change member roles',
    voice_member_action: 'Voice moderation',
    thread_moderation: 'Moderate thread',
    automod_rule_change: 'Change AutoMod rule',
    prune_members: 'Prune inactive members'
  };
  return {
    title: labels[type] || (type === 'timeout_member' ? 'Extended member timeout' : type === 'ban_member' ? 'Ban member' : type === 'structure_change' ? 'Structural server change' : type === 'access_control_change' ? 'Change Aster access control' : 'Discord action'),
    targetId: data.ruleId || data.channelId || data.roleId || data.memberId || data.userId || data.guildId || (type === 'access_control_change' ? 'access-control' : null),
    targetName: data.targetName || (type === 'access_control_change' ? 'Aster Allowed Users and Servers' : data.guildId ? (data.guildId + (data.memberId ? ' / member ' + data.memberId : '')) : data.channelId || data.memberId),
    preview: type === 'access_control_change' ? 'Requested Allowed Users and Allowed Servers:\n' + JSON.stringify({ authorisedUserIds: data.authorisedUserIds, allowedGuildIds: data.allowedGuildIds }, null, 2).slice(0, 1600)
      : type === 'structure_change' ? 'Operation: ' + data.operation + '\n' + JSON.stringify(data).slice(0, 1600)
      : type === 'thread_moderation' ? data.operation + ' thread ' + data.channelId + '. ' + data.reason
        : type === 'automod_rule_change' ? data.ruleOperation + ' AutoMod rule ' + (data.ruleId || data.name || '') + '. ' + JSON.stringify(data).slice(0, 1200)
          : type === 'prune_members' ? 'Prune members inactive for ' + data.days + ' days. Roles filter: ' + (data.roleIds.length ? data.roleIds.join(', ') : 'all eligible members') + '. ' + data.reason
      : type === 'delete_own_message' ? 'Delete message ' + data.messageId
      : type === 'add_reaction' ? 'Add reaction ' + data.emoji
        : type === 'timeout_member' ? 'Timeout member for ' + data.durationSeconds + ' seconds. ' + data.reason
          : type === 'ban_member' ? 'Ban member. ' + data.reason
          : type === 'kick_member' ? 'Kick member. ' + data.reason
            : type === 'unban_member' ? 'Unban user ' + data.userId + '. ' + data.reason
              : type === 'clear_timeout_member' ? 'Clear member timeout. ' + data.reason
                : type === 'purge_messages' ? 'Delete exactly ' + data.messageIds.length + ' selected message(s): ' + data.messageIds.join(', ') + '. ' + data.reason
                  : type === 'set_member_nickname' ? 'Set nickname to ' + (data.nickname || '(clear nickname)') + '. ' + data.reason
                    : type === 'member_role_change' ? (data.operation === 'add' ? 'Add' : 'Remove') + ' role ' + data.roleId + ' for member ' + data.memberId + '. ' + data.reason
                      : type === 'voice_member_action' ? data.operation + ' voice state for member ' + data.memberId + '. ' + data.reason
                        : (data.content || '[rich embed]')
  };
}

function createApprovalBroker({ discordService, accessControlStore = null, ttlMs = DEFAULT_TTL_MS, now = () => Date.now(), storagePath = null } = {}) {
  if (!discordService) throw new TypeError('discordService is required.');
  const pending = new Map();
  const idempotency = new Map();
  const destinationLimits = new Map();
  const audit = [];
  const stateFile = storagePath ? path.resolve(storagePath) : null;

  function persist() {
    if (!stateFile) return;
    fs.mkdirSync(path.dirname(stateFile), { recursive: true, mode: 0o700 });
    if (fs.existsSync(stateFile) && fs.lstatSync(stateFile).isSymbolicLink()) throw new Error('Approval state cannot be a symbolic link.');
    const value = {
      schemaVersion: 1,
      pending: [...pending.values()].filter(action => action.status === 'pending' || action.status === 'executing').map(action => ({
        id: action.id, client: action.client, type: action.type, idempotencyKey: action.idempotencyKey,
        fingerprint: action.fingerprint, data: action.data, status: action.status,
        createdAtMs: action.createdAtMs, expiresAtMs: action.expiresAtMs
      })),
      audit: audit.slice(-250)
    };
    const temporary = stateFile + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { fs.renameSync(temporary, stateFile); }
    catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
    if (process.platform !== 'win32') fs.chmodSync(stateFile, 0o600);
  }

  function record(entry) {
    audit.push({ ...entry, at: new Date(now()).toISOString() });
    if (audit.length > 250) audit.shift();
    persist();
  }

  function restore() {
    if (!stateFile || !fs.existsSync(stateFile)) return;
    if (fs.lstatSync(stateFile).isSymbolicLink() || !fs.statSync(stateFile).isFile()) throw new Error('Approval state cannot be a symbolic link or non-regular file.');
    let saved;
    try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
    catch { throw new Error('Approval state file is invalid JSON; it was not overwritten.'); }
    if (!saved || saved.schemaVersion !== 1 || !Array.isArray(saved.pending) || !Array.isArray(saved.audit)) {
      throw new Error('Approval state file has an unsupported format; it was not overwritten.');
    }
    audit.push(...saved.audit.filter(item => item && typeof item === 'object').slice(-250));
    for (const item of saved.pending.slice(0, MAX_PENDING)) {
      if (!item || !/^[a-f0-9-]{36}$/i.test(String(item.id || '')) || !Number.isFinite(item.createdAtMs) || !Number.isFinite(item.expiresAtMs)) continue;
      let data;
      try { data = validateAction(item.type, item.data); } catch { continue; }
      if (item.status === 'executing') {
        audit.push({ id: item.id, client: String(item.client || 'unknown').slice(0, 80), type: item.type, status: 'interrupted-on-restart', at: new Date(now()).toISOString() });
        continue;
      }
      if (item.status !== 'pending' || item.expiresAtMs <= now()) continue;
      const details = describe(item.type, data);
      const action = {
        id: item.id, client: String(item.client || 'unknown').slice(0, 80),
        type: item.type, idempotencyKey: String(item.idempotencyKey || ''),
        fingerprint: crypto.createHash('sha256').update(item.type + ':' + JSON.stringify(data)).digest('hex'), data: Object.freeze(data),
        title: details.title, targetId: details.targetId, targetName: details.targetName,
        preview: details.preview, status: 'pending',
        createdAtMs: item.createdAtMs, expiresAtMs: item.expiresAtMs
      };
      pending.set(action.id, action);
      if (action.idempotencyKey) idempotency.set(action.client + ':' + action.idempotencyKey, action.id);
    }
    if (audit.length > 250) audit.splice(0, audit.length - 250);
    persist();
  }

  function expire() {
    const current = now();
    let changed = false;
    for (const [id, action] of pending) {
      if (action.status === 'pending' && action.expiresAtMs <= current) {
        action.status = 'expired';
        record({ id, client: action.client, type: action.type, status: 'expired' });
        changed = true;
      }
    }
    for (const [id, action] of pending) {
      if (action.status !== 'pending' && current - action.createdAtMs > ttlMs * 2) {
        pending.delete(id);
        if (action.idempotencyKey) idempotency.delete(action.client + ':' + action.idempotencyKey);
        changed = true;
      }
    }
    if (changed) persist();
  }

  function preview({ type, input }) {
    const data = validateAction(type, input);
    const details = describe(type, data);
    return {
      type, title: details.title, targetId: details.targetId,
      targetName: details.targetName, preview: details.preview,
      validated: true, proposalCreated: false, executed: false,
      note: 'Payload validation only. This preview does not fetch Discord state or guarantee current permissions; proposal and approval checks still run separately.'
    };
  }

  function propose({ client = 'unknown', type, input, idempotencyKey = '' }) {
    expire();
    const clientName = String(client).slice(0, 80);
    const key = String(idempotencyKey || '').trim();
    if (key && !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new Error('Idempotency-Key must be 8–128 safe characters.');
    const data = validateAction(type, input);
    const fingerprint = crypto.createHash('sha256').update(type + ':' + JSON.stringify(data)).digest('hex');
    if (key) {
      const previousId = idempotency.get(clientName + ':' + key);
      const previous = previousId ? pending.get(previousId) : null;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error('Idempotency-Key was already used for a different action.');
        return publicAction(previous);
      }
    }
    const current = now();
    for (const [destination, bucket] of destinationLimits) {
      if (current - bucket.start >= 60000) destinationLimits.delete(destination);
    }
    const destinationKey = clientName + ':' + data.channelId;
    const destinationBucket = destinationLimits.get(destinationKey) || { start: current, count: 0 };
    if (current - destinationBucket.start >= 60000) {
      destinationBucket.start = current;
      destinationBucket.count = 0;
    }
    if (destinationBucket.count >= 8) throw new Error('Per-destination write rate limit exceeded. Retry after the current minute.');
    destinationBucket.count++;
    destinationLimits.set(destinationKey, destinationBucket);
    const activeCount = [...pending.values()].filter((item) => item.status === 'pending' || item.status === 'executing').length;
    if (activeCount >= MAX_PENDING) throw new Error('The pending action queue is full. Resolve existing actions first.');
    const details = describe(type, data);
    const createdAtMs = now();
    const action = {
      id: crypto.randomUUID(),
      client: clientName,
      type,
      idempotencyKey: key,
      fingerprint,
      data: Object.freeze(data),
      title: details.title,
      targetId: details.targetId,
      targetName: details.targetName,
      preview: details.preview,
      status: 'pending',
      createdAtMs,
      expiresAtMs: createdAtMs + ttlMs
    };
    pending.set(action.id, action);
    if (key) idempotency.set(clientName + ':' + key, action.id);
    record({ id: action.id, client: action.client, type, status: 'proposed', targetId: action.targetId });
    return publicAction(action);
  }

  function publicAction(action) {
    return {
      id: action.id, client: action.client, type: action.type, title: action.title,
      targetId: action.targetId, targetName: action.targetName, guildId: action.data.guildId || null, memberId: action.data.memberId || null,
      channelId: action.data.channelId || null, roleId: action.data.roleId || null, operation: action.data.operation || action.data.ruleOperation || null,
      ruleId: action.data.ruleId || null, ruleOperation: action.data.ruleOperation || null, days: action.data.days || null,
      messageId: action.data.messageId || null, preview: action.preview, status: action.status,
      createdAt: new Date(action.createdAtMs).toISOString(),
      expiresAt: new Date(action.expiresAtMs).toISOString()
    };
  }

  function listPending() {
    expire();
    return [...pending.values()].filter((item) => item.status === 'pending')
      .sort((a, b) => a.createdAtMs - b.createdAtMs).map(publicAction);
  }

  // policyAuthorized is set only by server-side code that has already
  // verified the caller's authority-class scope (moderation/structure/etc.)
  // for this exact action. It replaces the old pattern of internal code
  // generating the human confirmation string itself: confirmations now only
  // prove intent when a human supplies them through the approve route, and
  // policy executions are audited as such with the real client as actor.
  async function approve(id, { actor = 'companion', confirmation = '', policyAuthorized = false } = {}) {
    expire();
    const action = pending.get(String(id));
    if (!action || action.status !== 'pending') throw new Error('This action is no longer pending or has expired.');
    if (!policyAuthorized && String(actor) === action.client) {
      throw new Error('A client cannot approve its own proposal. Moderation and structure actions require either the matching authority scope (policy execution) or approval by a different owner credential.');
    }
    let requiredConfirmation = '';
    if (action.type === 'delete_own_message') requiredConfirmation = 'DELETE ' + action.data.messageId;
    else if (action.type === 'structure_change' && action.data.operation === 'delete_channel_permission') requiredConfirmation = 'DELETE delete_channel_permission ' + action.data.channelId + ' ' + action.data.targetId;
    else if (action.type === 'structure_change' && ['delete_channel', 'delete_role'].includes(action.data.operation)) requiredConfirmation = 'DELETE ' + action.data.operation + ' ' + (action.data.channelId || action.data.roleId);
    else if (action.type === 'thread_moderation' && action.data.operation === 'delete') requiredConfirmation = 'DELETE THREAD ' + action.data.channelId;
    else if (action.type === 'automod_rule_change' && action.data.ruleOperation === 'delete') requiredConfirmation = 'DELETE AUTOMOD ' + action.data.ruleId;
    else if (action.type === 'prune_members') requiredConfirmation = 'PRUNE ' + action.data.days + ' DAYS';
    if (!policyAuthorized && requiredConfirmation && confirmation !== requiredConfirmation) {
      throw new Error('This destructive action requires the exact secondary confirmation: ' + requiredConfirmation);
    }
    action.status = 'executing';
    record({ id: action.id, client: action.client, actor, type: action.type, status: policyAuthorized ? 'policy-authorized' : 'approved', targetId: action.targetId });
    try {
      let result;
      if (action.type === 'send_message') result = await discordService.sendMessage({ channelId: action.data.channelId, content: action.data.content, payload: { content: action.data.content, embeds: action.data.embeds } });
      else if (action.type === 'reply_to_message') result = await discordService.sendMessage({ channelId: action.data.channelId, content: action.data.content, payload: { content: action.data.content, embeds: action.data.embeds }, replyToMessageId: action.data.messageId });
      else if (action.type === 'create_thread') result = await discordService.createThread({ channelId: action.data.channelId, name: action.data.name, content: action.data.content });
      else if (action.type === 'create_forum_post') result = await discordService.createForumPost({ channelId: action.data.channelId, name: action.data.name, content: action.data.content });
      else if (action.type === 'edit_own_message') result = await discordService.editOwnMessage({ channelId: action.data.channelId, messageId: action.data.messageId, content: action.data.content });
      else if (action.type === 'delete_own_message') result = await discordService.deleteOwnMessage({ channelId: action.data.channelId, messageId: action.data.messageId });
      else if (action.type === 'add_reaction') result = await discordService.addReaction({ channelId: action.data.channelId, messageId: action.data.messageId, emoji: action.data.emoji });
      else if (action.type === 'timeout_member') result = await discordService.timeoutMember(action.data);
      else if (action.type === 'structure_change') result = await discordService.executeStructuralAction(action.data);
      else if (action.type === 'access_control_change') {
        if (!accessControlStore || typeof accessControlStore.update !== 'function') throw new Error('Access-control changes are unavailable.');
        result = accessControlStore.update(action.data);
      }
      else if (action.type === 'ban_member') result = await discordService.banMember(action.data);
      else if (action.type === 'kick_member') result = await discordService.kickMember(action.data);
      else if (action.type === 'unban_member') result = await discordService.unbanMember(action.data);
      else if (action.type === 'clear_timeout_member') result = await discordService.clearMemberTimeout(action.data);
      else if (action.type === 'purge_messages') result = await discordService.purgeMessages(action.data);
      else if (action.type === 'set_member_nickname') result = await discordService.setMemberNickname(action.data);
      else if (action.type === 'member_role_change') result = await discordService.changeMemberRole(action.data);
      else if (action.type === 'voice_member_action') result = await discordService.applyVoiceAction(action.data);
      else if (action.type === 'thread_moderation') result = await discordService.manageThread(action.data);
      else if (action.type === 'automod_rule_change') result = await discordService.manageAutoModerationRule(action.data);
      else if (action.type === 'prune_members') result = await discordService.pruneMembers(action.data);
      action.status = 'completed';
      record({ id: action.id, client: action.client, actor, type: action.type, status: 'completed', targetId: action.targetId });
      return { id: action.id, status: action.status, result: result && { id: result.id || result.messageId || result.threadId || result.memberId || result.channelId || result.roleId || null } };
    } catch (error) {
      action.status = 'failed';
      record({ id: action.id, client: action.client, actor, type: action.type, status: 'failed', targetId: action.targetId });
      throw error;
    }
  }

  function reject(id, { actor = 'companion' } = {}) {
    expire();
    const action = pending.get(String(id));
    if (!action || action.status !== 'pending') throw new Error('This action is no longer pending or has expired.');
    action.status = 'rejected';
    record({ id: action.id, client: action.client, actor, type: action.type, status: 'rejected', targetId: action.targetId });
    return { id: action.id, status: action.status };
  }

  restore();
  return Object.freeze({ preview, propose, listPending, approve, reject, getAudit: () => audit.map((item) => ({ ...item })) });
}

module.exports = { createApprovalBroker, validateAction };
