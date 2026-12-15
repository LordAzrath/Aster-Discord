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
    // No member allowlist: any non-bot member can message Aster.
    return { accepted: true, alert: true, category: 'direct-message', reason: 'authorised-direct-message' };
  }
  // No server allowlist: any server Aster has joined is in scope.
  if (hasAsterPrefix) return { accepted: true, alert: true, category: 'prefix', reason: 'aster-prefix' };
  if (isMention && isReplyToAster) return { accepted: true, alert: true, category: 'mention', reason: 'mention-and-reply' };
  if (isMention) return { accepted: true, alert: true, category: 'mention', reason: 'mention' };
  if (isReplyToAster) return { accepted: true, alert: true, category: 'reply', reason: 'reply-to-aster' };
  return { accepted: true, alert: false, category: 'message', reason: 'message-not-addressed-to-aster' };
}

module.exports = { classifyIncomingMessage };
