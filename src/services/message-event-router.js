'use strict';

function classifyIncomingMessage({
  ready = true,
  authorIsBot = false,
  isDirectMessage = false,
  authorId = '',
  guildId = '',
  authorisedUserIds = [],
  allowedGuildIds = [],
  isMention = false,
  hasAsterPrefix = false,
  isReplyToAster = false
} = {}) {
  if (!ready) return { accepted: false, alert: false, reason: 'gateway-not-ready' };
  if (authorIsBot) return { accepted: false, alert: false, reason: 'bot-message' };
  if (isDirectMessage) {
    if (!authorisedUserIds.includes(String(authorId))) return { accepted: false, alert: false, reason: 'unauthorised-direct-message' };
    return { accepted: true, alert: true, category: 'direct-message', reason: 'authorised-direct-message' };
  }
  if (!allowedGuildIds.includes(String(guildId))) return { accepted: false, alert: false, reason: 'server-not-allowlisted' };
  if (hasAsterPrefix) return { accepted: true, alert: true, category: 'prefix', reason: 'aster-prefix' };
  if (isMention && isReplyToAster) return { accepted: true, alert: true, category: 'mention', reason: 'mention-and-reply' };
  if (isMention) return { accepted: true, alert: true, category: 'mention', reason: 'mention' };
  if (isReplyToAster) return { accepted: true, alert: true, category: 'reply', reason: 'reply-to-aster' };
  return { accepted: true, alert: false, category: 'message', reason: 'message-not-addressed-to-aster' };
}

module.exports = { classifyIncomingMessage };
