'use strict';

const fs = require('node:fs');
const http = require('node:http');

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
  let lastWarningAt = 0;
  function warnLimited(message) {
    const now = Date.now();
    if (now - lastWarningAt < 30000) return;
    lastWarningAt = now;
    logger.warn(message);
  }

  function sendAsync(title, body, eventId = '') {
    let token;
    try {
      token = fileSystem.readFileSync(tokenPath, 'utf8').trim();
    } catch {
      warnLimited('Native notifications are not connected. Open Companion → Connect alerts.');
      return Promise.resolve(false);
    }
    if (!/^[a-f0-9]{64}$/.test(token)) {
      warnLimited('Native notification token is invalid. Reconnect alerts in Companion.');
      return Promise.resolve(false);
    }

    const payload = JSON.stringify({
      title: String(title || 'Aster').slice(0, 120),
      body: String(body || '').slice(0, 1200),
      id: String(eventId || '').slice(0, 128)
    });
    if (!JSON.parse(payload).body.trim()) {
      warnLimited('Native notification skipped because its body was empty.');
      return Promise.resolve(false);
    }

    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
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
      }, response => {
        response.resume();
        response.on('end', () => {
          if (response.statusCode === 200) {
            logger.info?.('Native Aster notification accepted by Companion.');
            finish(true);
          } else {
            warnLimited('Native Aster notification rejected by Companion (HTTP ' + response.statusCode + ').');
            finish(false);
          }
        });
        response.on('error', error => {
          warnLimited('Native Aster notification response failed: ' + error.message);
          finish(false);
        });
      });
      request.on('timeout', () => request.destroy(new Error('Native notification bridge timed out.')));
      request.on('error', error => {
        warnLimited('Native Aster notification unavailable: ' + error.message);
        finish(false);
      });
      request.end(payload);
    });
  }

  function checkHealth() {
    let token;
    try { token = fileSystem.readFileSync(tokenPath, 'utf8').trim(); }
    catch { return Promise.resolve({ connected: false, reason: 'token-missing' }); }
    if (!/^[a-f0-9]{64}$/.test(token)) return Promise.resolve({ connected: false, reason: 'token-invalid' });
    return new Promise(resolve => {
      let settled = false;
      const finish = result => { if (settled) return; settled = true; resolve(result); };
      const request = httpModule.request({
        hostname: host, port, path: '/health', method: 'GET', timeout: timeoutMs,
        headers: { Authorization: 'Bearer ' + token, Connection: 'close' }
      }, response => {
        response.resume();
        response.on('end', () => finish({ connected: response.statusCode === 200, statusCode: response.statusCode, reason: response.statusCode === 200 ? 'ready' : 'companion-rejected' }));
        response.on('error', () => finish({ connected: false, reason: 'response-error' }));
      });
      request.on('timeout', () => request.destroy(new Error('Notification health check timed out.')));
      request.on('error', () => finish({ connected: false, reason: 'companion-unreachable' }));
      request.end();
    });
  }

  function send(title, body, eventId = '') {
    let token;
    try { token = fileSystem.readFileSync(tokenPath, 'utf8').trim(); }
    catch {
      warnLimited('Native notifications are not connected. Open Companion → Connect alerts.');
      return false;
    }
    if (!/^[a-f0-9]{64}$/.test(token)) {
      warnLimited('Native notification token is invalid. Reconnect alerts in Companion.');
      return false;
    }
    if (!String(body || '').trim()) {
      logger.warn('Native notification skipped because its body was empty.');
      return false;
    }
    sendAsync(title, body, eventId).catch(() => {});
    return true;
  }

  return Object.freeze({ send, sendAsync, checkHealth });
}

module.exports = { createNativeNotificationBridge };
