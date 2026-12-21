'use strict';

// URL scheme/host allowlists for values rendered into dashboard href/src
// attributes. HTML-escaping alone does not stop javascript:/data: URLs, so
// every Discord-supplied URL is parsed and checked before it is served.

const DISCORD_IMAGE_HOSTS = Object.freeze([
  'cdn.discordapp.com',
  'media.discordcdn.net',
  'images-ext-1.discordapp.net',
  'images-ext-2.discordapp.net',
]);

function parseHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url;
}

// Any https link (embed links, attachments). Returns '' when unsafe.
function safeHttpsUrl(value) {
  const url = parseHttpsUrl(value);
  return url ? url.href : '';
}

// Images must additionally come from an exact Discord image host, matching
// the dashboard Content-Security-Policy img-src allowlist.
function safeDiscordImageUrl(value) {
  const url = parseHttpsUrl(value);
  if (!url || !DISCORD_IMAGE_HOSTS.includes(url.hostname)) return '';
  return url.href;
}

module.exports = { DISCORD_IMAGE_HOSTS, safeHttpsUrl, safeDiscordImageUrl };
