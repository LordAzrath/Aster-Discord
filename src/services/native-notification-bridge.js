'use strict';

const fs = require('node:fs');
const http = require('node:http');

/**
 * Sends Aster alerts through the authenticated, device-local Companion bridge.
 * Kept independent of Discord so a future API/MCP service can reuse the same
 * notification contract without importing the Discord client or bot runtime.
 */
function createNativeNotificationBridge({
  tokenPath,
  host = '127.0.0.1',
  port = 8789,
  timeoutMs = 1800,
  httpModule = http,
  fileSystem = fs,
  logger = console
} = {}) {
  if (!tokenPath) throw new TypeError('tokenPath is required.');

  function send(title, body, eventId = '') {
    let token;
    try {
      token = fileSystem.readFileSync(tokenPath, 'utf8').trim();
    } catch {
      logger.warn('Native notifications are not connected. Open Companion → Connect alerts.');
      return false;
    }
    if (!/^[a-f0-9]{64}$/.test(token)) {
      logger.warn('Native notification token is invalid. Reconnect alerts in Companion.');
      return false;
    }

    const payload = JSON.stringify({
      title: String(title || 'Aster').slice(0, 120),
      body: String(body || '').slice(0, 1200),
      id: String(eventId || '').slice(0, 128)
    });
    if (!JSON.parse(payload).body.trim()) {
      logger.warn('Native notification skipped because its body was empty.');
      return false;
    }

    const request = httpModule.request({
      hostname: host,
      port,
      path: '/notify',
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Connection: 'close'
      }
    }, (response) => {
      response.resume();
      if (response.statusCode === 200) {
        logger.info?.('Native Aster notification accepted by Companion.');
      } else {
        logger.warn('Native Aster notification rejected by Companion (HTTP ' + response.statusCode + ').');
      }
      response.on('error', (error) => logger.warn('Native Aster notification response failed: ' + error.message));
    });
    request.on('timeout', () => request.destroy(new Error('Native notification bridge timed out.')));
    request.on('error', (error) => logger.warn('Native Aster notification unavailable: ' + error.message));
    request.end(payload);
    return true;
  }

  return Object.freeze({ send });
}

module.exports = { createNativeNotificationBridge };
