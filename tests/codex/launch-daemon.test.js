import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  detectCodexAppServerDaemon,
  restartCodexAppServerDaemon,
  preflight
} from '../../src/codex/launch.js';
import { writeProvider, setCurrentProvider } from '../../src/codex/providers.js';

const tmpDirs = [];
process.on('exit', () => {
  for (const dir of tmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

async function mktemp(prefix = 'codexx-launch-test-') {
  const dir = path.join(os.tmpdir(), prefix + crypto.randomBytes(8).toString('hex'));
  await fsp.mkdir(dir, { recursive: true });
  tmpDirs.push(dir);
  return dir;
}

async function withIsolatedHome(fn) {
  const codexHome = await mktemp('codex-home-');
  const claudexDir = await mktemp('claudex-dir-');
  const saved = {
    CODEX_HOME: process.env.CODEX_HOME,
    CLAUDEX_CONFIG_DIR: process.env.CLAUDEX_CONFIG_DIR
  };
  process.env.CODEX_HOME = codexHome;
  process.env.CLAUDEX_CONFIG_DIR = claudexDir;
  try {
    return await fn({ codexHome, claudexDir });
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test('detectCodexAppServerDaemon: returns not running without spawning when socket is absent', async () => {
  await withIsolatedHome(async () => {
    let called = false;
    const res = await detectCodexAppServerDaemon({
      runner: () => {
        called = true;
        return '{}';
      }
    });
    assert.equal(res.running, false);
    assert.equal(called, false);
  });
});

test('detectCodexAppServerDaemon: probes version when socket exists and reports running', async () => {
  await withIsolatedHome(async ({ codexHome }) => {
    const sockDir = path.join(codexHome, 'app-server-control');
    await fsp.mkdir(sockDir, { recursive: true });
    const sockPath = path.join(sockDir, 'app-server-control.sock');
    await fsp.writeFile(sockPath, '');

    const calls = [];
    const res = await detectCodexAppServerDaemon({
      runner: (args) => {
        calls.push(args);
        return JSON.stringify({ cliVersion: '0.174.0', daemonVersion: '0.174.0' });
      }
    });
    assert.equal(res.running, true);
    assert.deepEqual(calls, [['app-server', 'daemon', 'version']]);
    assert.equal(res.versionInfo.cliVersion, '0.174.0');
  });
});

test('detectCodexAppServerDaemon: treats connection refused as stale socket (not running)', async () => {
  await withIsolatedHome(async ({ codexHome }) => {
    const sockDir = path.join(codexHome, 'app-server-control');
    await fsp.mkdir(sockDir, { recursive: true });
    await fsp.writeFile(path.join(sockDir, 'app-server-control.sock'), '');

    const res = await detectCodexAppServerDaemon({
      runner: () => {
        const err = new Error('Connection refused (os error 61)');
        throw err;
      }
    });
    assert.equal(res.running, false);
    assert.equal(res.staleSocket, true);
  });
});

test('restartCodexAppServerDaemon: no-op when daemon is not running', async () => {
  await withIsolatedHome(async () => {
    const calls = [];
    const res = await restartCodexAppServerDaemon({
      runner: (args) => {
        calls.push(args);
        return '';
      }
    });
    assert.equal(res.attempted, false);
    assert.equal(res.restarted, false);
    assert.equal(res.reason, 'not_running');
    assert.deepEqual(calls, []);
  });
});

test('restartCodexAppServerDaemon: restarts running daemon with active provider OPENAI_API_KEY', async () => {
  await withIsolatedHome(async ({ codexHome }) => {
    const sockDir = path.join(codexHome, 'app-server-control');
    await fsp.mkdir(sockDir, { recursive: true });
    await fsp.writeFile(path.join(sockDir, 'app-server-control.sock'), '');

    await writeProvider({
      name: 'gpt_any_linuxdo',
      base_url: 'https://anyrouter.top/v1',
      api_key: 'sk-fresh-key',
      model: 'gpt-5.4',
      wire_api: 'responses'
    });
    await setCurrentProvider('gpt_any_linuxdo');

    const calls = [];
    const res = await restartCodexAppServerDaemon({
      runner: (args, opts) => {
        calls.push({ args, apiKey: opts?.env?.OPENAI_API_KEY });
        return '{}';
      }
    });
    assert.equal(res.attempted, true);
    assert.equal(res.restarted, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].args, ['app-server', 'daemon', 'version']);
    assert.deepEqual(calls[1].args, ['app-server', 'daemon', 'restart']);
    assert.equal(calls[1].apiKey, 'sk-fresh-key');
  });
});

test('restartCodexAppServerDaemon: never throws when restart command fails', async () => {
  await withIsolatedHome(async ({ codexHome }) => {
    const sockDir = path.join(codexHome, 'app-server-control');
    await fsp.mkdir(sockDir, { recursive: true });
    await fsp.writeFile(path.join(sockDir, 'app-server-control.sock'), '');

    const res = await restartCodexAppServerDaemon({
      runner: (args) => {
        if (args[2] === 'version') return '{}';
        const err = new Error('daemon restart failed');
        err.stderr = 'permission denied';
        throw err;
      }
    });
    assert.equal(res.attempted, true);
    assert.equal(res.restarted, false);
    assert.equal(res.error, 'permission denied');
  });
});

test('preflight: fails on invalid config.toml and warns when active provider is missing from config.toml', async () => {
  await withIsolatedHome(async ({ codexHome }) => {
    const configPath = path.join(codexHome, 'config.toml');
    await fsp.writeFile(configPath, 'model = [broken toml\n');
    const bad = await preflight();
    if (bad.codex?.installed) {
      assert.equal(bad.ok, false);
      assert.match(bad.error, /failed to parse/);
    }

    await fsp.writeFile(configPath, 'model_provider = "openai"\nmodel = "gpt-5.4"\n');
    await writeProvider({
      name: 'gpt_any_linuxdo',
      base_url: 'https://anyrouter.top/v1',
      api_key: 'sk-test',
      model: 'gpt-5.4',
      wire_api: 'responses'
    });
    await setCurrentProvider('gpt_any_linuxdo');

    const mismatch = await preflight();
    if (mismatch.codex?.installed) {
      assert.equal(mismatch.ok, true);
      assert.ok(
        mismatch.warnings.some((w) => w.includes('claudex-gpt_any_linuxdo')),
        `expected mismatch warning, got: ${JSON.stringify(mismatch.warnings)}`
      );
    }
  });
});
