'use strict';

// Disconnect diagnostics + Tailscale Serve helper for the Muse bridge.
//
// Safety rules: Serve is only ever configured as tailnet-only HTTPS to
// 127.0.0.1:8790. This module never runs Funnel, never exposes the
// dashboard (8787) or REST API (8788), and never prints credentials.

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const SERVE_TARGET = 'http://127.0.0.1:8790';

function defaultExec(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8', timeout: 5000 });
  return {
    status: result.status === null ? 1 : result.status,
    stdout: String(result.stdout || ''),
    stderr: String(result.stderr || (result.error ? result.error.message : ''))
  };
}

function binaryCandidates(name, { env, home, platform }) {
  const exe = platform === 'win32' ? name + '.exe' : name;
  const candidates = [];
  const override = name === 'tailscale' ? env.ASTER_TAILSCALE_BIN : env.ASTER_TAILSCALED_BIN;
  if (override) candidates.push(override);
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    candidates.push(path.join(dir, exe));
  }
  if (home) {
    candidates.push(
      path.join(home, exe),
      path.join(home, 'Aster', exe),
      path.join(home, '.local', 'bin', exe),
      path.join(home, 'tailscale', exe)
    );
  }
  return [...new Set(candidates)];
}

function findBinary(name, options) {
  const exists = options.exists || ((candidate) => fs.existsSync(candidate));
  for (const candidate of binaryCandidates(name, options)) {
    try { if (exists(candidate)) return candidate; } catch { /* keep looking */ }
  }
  return null;
}

function findTailscaleBinaries({ env = process.env, home = process.env.HOME || '', exists = null, platform = process.platform } = {}) {
  const options = { env, home, exists, platform };
  const tailscale = findBinary('tailscale', options);
  let tailscaled = findBinary('tailscaled', options);
  if (!tailscaled && tailscale) {
    const sibling = path.join(path.dirname(tailscale), platform === 'win32' ? 'tailscaled.exe' : 'tailscaled');
    const check = exists || ((candidate) => fs.existsSync(candidate));
    try { if (check(sibling)) tailscaled = sibling; } catch { /* not present */ }
  }
  return { tailscale, tailscaled };
}

function socketArgs({ env = process.env, dataDir = null, exists = null } = {}) {
  const check = exists || ((candidate) => fs.existsSync(candidate));
  if (env.ASTER_TAILSCALE_SOCKET) return ['--socket=' + env.ASTER_TAILSCALE_SOCKET];
  if (dataDir) {
    const managed = path.join(dataDir, 'tailscale', 'tailscaled.sock');
    try { if (check(managed)) return ['--socket=' + managed]; } catch { /* default socket */ }
  }
  return [];
}

function tailscaleStatus({ tailscale, exec = defaultExec, socket = [] } = {}) {
  if (!tailscale) return { reachable: false, backendState: null, dnsName: null, detail: 'Tailscale CLI not found on this device.' };
  const result = exec(tailscale, [...socket, 'status', '--json']);
  if (result.status !== 0) {
    return {
      reachable: false, backendState: null, dnsName: null,
      detail: 'Tailscale daemon is not reachable (' + String(result.stderr || result.stdout).trim().slice(0, 160) + ').'
    };
  }
  let parsed = null;
  try { parsed = JSON.parse(result.stdout); } catch { /* fall through */ }
  const dnsName = parsed?.Self?.DNSName ? String(parsed.Self.DNSName).replace(/\.$/, '') : null;
  return {
    reachable: true,
    backendState: parsed?.BackendState ? String(parsed.BackendState) : null,
    dnsName,
    detail: parsed?.BackendState === 'Running'
      ? 'Tailscale is connected' + (dnsName ? ' as ' + dnsName : '') + '.'
      : 'Tailscale state: ' + String(parsed?.BackendState || 'unknown') + '.'
  };
}

function serveStatus({ tailscale, exec = defaultExec, socket = [] } = {}) {
  if (!tailscale) return { configured: false, funnel: false, detail: 'Tailscale CLI not found, so Serve cannot be checked.' };
  const result = exec(tailscale, [...socket, 'serve', 'status', '--json']);
  const output = String(result.stdout || '') + String(result.stderr || '');
  if (result.status !== 0) {
    return { configured: false, funnel: false, detail: 'Serve status unavailable: ' + output.trim().slice(0, 160) };
  }
  const funnel = /funnel/i.test(output) && !/"AllowFunnel"\s*:\s*\{\s*\}/.test(output);
  const configured = output.includes('127.0.0.1:8790');
  return {
    configured,
    funnel,
    detail: configured
      ? 'Tailscale Serve proxies tailnet HTTPS to 127.0.0.1:8790.'
      : 'Tailscale Serve is not proxying to 127.0.0.1:8790 yet.'
  };
}

// Plain-language transport chain for `Muse Test` / `Muse Serve Status`.
function diagnoseTransport({
  gateway = {},
  allowedHosts = [],
  env = process.env,
  home = process.env.HOME || '',
  dataDir = null,
  exists = null,
  exec = defaultExec,
  platform = process.platform
} = {}) {
  const binaries = findTailscaleBinaries({ env, home, exists, platform });
  const socket = socketArgs({ env, dataDir, exists });
  const daemon = tailscaleStatus({ tailscale: binaries.tailscale, exec, socket });
  const serve = daemon.reachable
    ? serveStatus({ tailscale: binaries.tailscale, exec, socket })
    : { configured: false, funnel: false, detail: 'Serve cannot be checked until the Tailscale daemon is reachable.' };
  const checks = [
    {
      id: 'gateway-enabled', ok: gateway.enabled === true,
      label: 'Muse gateway enabled',
      detail: gateway.enabled ? 'Gateway is enabled.' : 'Gateway is disabled.',
      next: gateway.enabled ? null : 'Run Muse On (in ~/Aster), then Muse Test again.'
    },
    {
      id: 'gateway-listening', ok: gateway.reachable === true,
      label: 'Gateway listening on 127.0.0.1:' + (gateway.port || 8790),
      detail: gateway.reachable
        ? 'Local health check answered (paired: ' + (gateway.paired ? 'yes' : 'no') + ').'
        : 'Local health check did not answer. Aster may not be running.',
      next: gateway.reachable ? null : 'Start Aster (Run, or Muse On which restarts it), wait a few seconds, then Muse Test.'
    },
    {
      id: 'allowed-hosts', ok: allowedHosts.length > 0,
      label: 'ASTER_MUSE_MCP_ALLOWED_HOSTS set',
      detail: allowedHosts.length
        ? 'Allowed host(s): ' + allowedHosts.join(', ')
        : 'No tailnet hostname is allowlisted, so remote requests get 403 Host not allowed.',
      next: allowedHosts.length ? null
        : 'Set ASTER_MUSE_MCP_ALLOWED_HOSTS in ~/Aster/.env to the exact <device>.<tailnet>.ts.net name from Muse Serve Status, then restart Aster.'
    },
    {
      id: 'tailscale-binary', ok: Boolean(binaries.tailscale),
      label: 'Tailscale CLI found',
      detail: binaries.tailscale ? binaries.tailscale : 'No tailscale binary in PATH, ~/ , ~/Aster or ~/.local/bin.',
      next: binaries.tailscale ? null
        : 'Install Tailscale, or place the official static tailscale/tailscaled binaries in ~/Aster, then Muse Serve Status.'
    },
    {
      id: 'tailscale-daemon', ok: daemon.reachable && daemon.backendState === 'Running',
      label: 'Tailscale daemon connected',
      detail: daemon.detail,
      next: daemon.reachable && daemon.backendState === 'Running' ? null
        : daemon.backendState === 'NeedsLogin'
          ? 'Log in: tailscale up --hostname=aster-phone (approve the printed link), then Muse Serve On.'
          : 'Run Muse Serve On to start the userspace daemon (Termux) or start the Tailscale service/app, then Muse Serve Status.'
    },
    {
      id: 'serve', ok: serve.configured && !serve.funnel,
      label: 'Tailscale Serve to 127.0.0.1:8790 (tailnet only)',
      detail: serve.detail + (serve.funnel ? ' WARNING: Funnel appears configured; Muse must never be public. Run Muse Serve Off and re-enable with Muse Serve On.' : ''),
      next: serve.configured && !serve.funnel ? null : 'Run Muse Serve On. Never use Funnel or expose ports 8787/8788.'
    }
  ];
  return { checks, binaries, daemon, serve, socket };
}

async function serveOn({
  env = process.env, home = process.env.HOME || '', dataDir = null,
  exists = null, exec = defaultExec, spawnDaemon = null, platform = process.platform,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  const lines = [];
  const binaries = findTailscaleBinaries({ env, home, exists, platform });
  if (!binaries.tailscale) {
    return { ok: false, lines: ['Tailscale CLI not found. Install Tailscale or place the official static binaries in ~/Aster, then run Muse Serve On again.'] };
  }
  let socket = socketArgs({ env, dataDir, exists });
  let daemon = tailscaleStatus({ tailscale: binaries.tailscale, exec, socket });
  if (!daemon.reachable && binaries.tailscaled && dataDir && platform !== 'win32') {
    // Termux has no system daemon: run userspace tailscaled with Aster-managed
    // state/socket under the data directory.
    const stateDir = path.join(dataDir, 'tailscale');
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const socketPath = path.join(stateDir, 'tailscaled.sock');
    const args = [
      '--tun=userspace-networking',
      '--state=' + path.join(stateDir, 'tailscaled.state'),
      '--socket=' + socketPath
    ];
    lines.push('Starting userspace tailscaled (state in data/tailscale)…');
    if (spawnDaemon) spawnDaemon(binaries.tailscaled, args);
    else {
      const logFd = fs.openSync(path.join(stateDir, 'tailscaled.log'), 'a', 0o600);
      const child = spawn(binaries.tailscaled, args, { detached: true, stdio: ['ignore', logFd, logFd] });
      child.unref();
      fs.closeSync(logFd);
    }
    socket = ['--socket=' + socketPath];
    for (let attempt = 0; attempt < 10 && !daemon.reachable; attempt += 1) {
      await sleep(500);
      daemon = tailscaleStatus({ tailscale: binaries.tailscale, exec, socket });
    }
  }
  if (!daemon.reachable) {
    lines.push('Tailscale daemon is not reachable. ' + daemon.detail);
    lines.push('Next: start Tailscale (app/service, or userspace tailscaled in Termux), then Muse Serve On.');
    return { ok: false, lines };
  }
  if (daemon.backendState === 'NeedsLogin') {
    lines.push('Tailscale needs login on this device.');
    lines.push('Next: run  tailscale ' + [...socket, 'up', '--hostname=aster-phone'].join(' ') + '  and approve the printed link, then Muse Serve On.');
    return { ok: false, lines };
  }
  const result = exec(binaries.tailscale, [...socket, 'serve', '--bg', '--https=443', SERVE_TARGET]);
  if (result.status !== 0) {
    lines.push('Could not configure Serve: ' + String(result.stderr || result.stdout).trim().slice(0, 240));
    lines.push('Serve may need enabling for your tailnet first (the Tailscale admin prompt/link). Then Muse Serve On again.');
    return { ok: false, lines };
  }
  lines.push('Tailscale Serve is on: tailnet HTTPS → ' + SERVE_TARGET + ' (Muse gateway only; never Funnel, never 8787/8788).');
  const after = tailscaleStatus({ tailscale: binaries.tailscale, exec, socket });
  if (after.dnsName) {
    lines.push('Muse endpoint: https://' + after.dnsName + '/mcp');
    lines.push('Make sure ~/Aster/.env has ASTER_MUSE_MCP_ALLOWED_HOSTS=' + after.dnsName + ' and restart Aster if you changed it.');
  }
  return { ok: true, lines };
}

function serveOff({
  env = process.env, home = process.env.HOME || '', dataDir = null,
  exists = null, exec = defaultExec, platform = process.platform
} = {}) {
  const binaries = findTailscaleBinaries({ env, home, exists, platform });
  if (!binaries.tailscale) return { ok: false, lines: ['Tailscale CLI not found; nothing to turn off from here.'] };
  const socket = socketArgs({ env, dataDir, exists });
  const result = exec(binaries.tailscale, [...socket, 'serve', '--https=443', 'off']);
  if (result.status !== 0) {
    return { ok: false, lines: ['Could not turn Serve off: ' + String(result.stderr || result.stdout).trim().slice(0, 240)] };
  }
  return { ok: true, lines: ['Tailscale Serve HTTPS proxy to 127.0.0.1:8790 is off. Muse can no longer reach Aster remotely; local gateway and pairing are unchanged.'] };
}

module.exports = {
  SERVE_TARGET,
  findTailscaleBinaries,
  tailscaleStatus,
  serveStatus,
  diagnoseTransport,
  serveOn,
  serveOff
};
