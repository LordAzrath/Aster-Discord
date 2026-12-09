'use strict';

const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;

function validateLocalApiUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('ASTER_API_URL must be a valid local API URL.'); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash || (url.port && (!/^\\d+$/.test(url.port) || Number(url.port) < 1 || Number(url.port) > 65535))) {
    throw new Error('ASTER_API_URL must use only the local http://127.0.0.1 address and an optional valid port.');
  }
  return url.origin;
}

function createMcpApiClient({
  baseUrl = 'http://127.0.0.1:8788',
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  const origin = validateLocalApiUrl(baseUrl);
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('A valid local MCP credential is required.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) throw new RangeError('timeoutMs must be from 100 to 120000.');
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes < 1024 || maxResponseBytes > 16 * 1024 * 1024) throw new RangeError('maxResponseBytes must be from 1024 to 16777216.');

  return async function api(method, route, body) {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) throw new Error('Unsupported local API method.');
    if (typeof route !== 'string' || !route.startsWith('/api/v1/') || route.startsWith('//') || /[\\r\\n]/.test(route)) {
      throw new Error('MCP may call only Aster API v1 routes.');
    }
    const target = new URL(route, origin);
    if (target.origin !== origin || !target.pathname.startsWith('/api/v1/')) throw new Error('MCP route escaped the local Aster API.');
    let response;
    try {
      response = await fetchImpl(target.href, {
        method,
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new Error('Aster API request timed out after ' + timeoutMs + ' ms.');
      }
      throw new Error('Aster API connection failed. Check that Aster is running on this device.');
    }

    const declaredLength = Number(response.headers?.get?.('content-length') || 0);
    if (declaredLength > maxResponseBytes) {
      if (response.body?.cancel) await response.body.cancel().catch(() => {});
      throw new Error('Aster API response exceeded the MCP size limit.');
    }
    let bytes;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxResponseBytes) {
            await reader.cancel();
            throw new Error('Aster API response exceeded the MCP size limit.');
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock?.();
      }
      bytes = Buffer.concat(chunks, total);
    } else {
      const value = await response.arrayBuffer();
      if (value.byteLength > maxResponseBytes) throw new Error('Aster API response exceeded the MCP size limit.');
      bytes = Buffer.from(value);
    }

    let value;
    try { value = JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error('Aster API returned an invalid JSON response.'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Aster API returned an invalid response shape.');
    if (!response.ok) {
      const message = typeof value.error === 'string' ? value.error.slice(0, 240) : 'Aster API request failed with HTTP ' + response.status + '.';
      throw new Error(message);
    }
    return value;
  };
}

module.exports = { createMcpApiClient, validateLocalApiUrl, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_RESPONSE_BYTES };
