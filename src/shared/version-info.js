import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { request as httpsRequest } from 'node:https';
import { URL } from 'node:url';

import { exists, ensureDir, writeJson, readJson } from './fs-utils.js';
import { resolveCommand } from './resolve-launcher.js';

export const REPO_OWNER = 'guihai24';
export const REPO_NAME = 'claudex-cli';
export const REPO_BRANCH = 'main';
export const REPO_GIT_URL = `git+https://github.com/${REPO_OWNER}/${REPO_NAME}.git#${REPO_BRANCH}`;
export const REMOTE_PACKAGE_JSON_URL =
  `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${REPO_BRANCH}/package.json`;
export const REMOTE_COMMIT_API_URL =
  `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits/${REPO_BRANCH}`;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PKG_ROOT = path.resolve(MODULE_DIR, '..', '..');

export function installMetaPath(opts = {}) {
  if (opts.metaPath) return opts.metaPath;
  const baseDir = process.env.CLAUDEX_CONFIG_DIR || path.join(os.homedir(), '.config', 'claudex-cli');
  return path.join(baseDir, 'install-meta.json');
}

/**
 * Synchronously read the package version from package.json.
 * Falls back to '0.0.0' if unreadable.
 */
export function getPackageVersionSync(pkgRoot = DEFAULT_PKG_ROOT) {
  try {
    const raw = fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed.version === 'string' ? parsed.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function readGitInfo(pkgRoot, gitRunner) {
  const dotGit = path.join(pkgRoot, '.git');
  if (!fs.existsSync(dotGit)) return null;
  try {
    const out = gitRunner
      ? gitRunner(pkgRoot)
      : execFileSync('git', ['log', '-1', '--format=%h%n%cI'], {
          cwd: pkgRoot,
          stdio: ['ignore', 'pipe', 'ignore'],
          encoding: 'utf8',
          timeout: 2000
        });
    const [commit, commitDate] = String(out || '').trim().split('\n');
    if (!commit) return null;
    return { commit: commit.trim(), commitDate: (commitDate || '').trim() || null };
  } catch {
    return null;
  }
}

/**
 * Collect local version, optional short commit hash, and last updated timestamp.
 */
export async function readLocalVersionInfo(opts = {}) {
  const pkgRoot = opts.pkgRoot || DEFAULT_PKG_ROOT;
  const pkgPath = path.join(pkgRoot, 'package.json');
  let version = '0.0.0';
  let pkgMtime = null;
  try {
    const [raw, stat] = await Promise.all([
      fsp.readFile(pkgPath, 'utf8'),
      fsp.stat(pkgPath)
    ]);
    const parsed = JSON.parse(raw);
    if (typeof parsed.version === 'string') version = parsed.version;
    pkgMtime = stat.mtime.toISOString();
  } catch {
    // keep defaults
  }

  let meta = null;
  const metaFile = installMetaPath(opts);
  if (await exists(metaFile)) {
    try {
      meta = await readJson(metaFile);
    } catch {
      meta = null;
    }
  }

  const gitInfo = readGitInfo(pkgRoot, opts.gitRunner);
  const metaMatches = Boolean(meta && meta.version === version);
  const commit = gitInfo?.commit || (metaMatches ? meta.commit || null : null);

  let updatedAt = null;
  let updatedAtSource = 'unknown';
  if (metaMatches && meta.updated_at) {
    updatedAt = meta.updated_at;
    updatedAtSource = 'install-meta';
  } else if (gitInfo?.commitDate) {
    updatedAt = gitInfo.commitDate;
    updatedAtSource = 'git';
  } else if (pkgMtime) {
    updatedAt = pkgMtime;
    updatedAtSource = 'mtime';
  }

  return {
    version,
    commit,
    updatedAt,
    updatedAtSource,
    pkgRoot
  };
}

/**
 * Persist install/update metadata so `--version` can display exact update time
 * and commit SHA even when installed via `npm i -g` (where `.git/` is absent).
 */
export async function writeInstallMeta(info, opts = {}) {
  const file = installMetaPath(opts);
  await ensureDir(path.dirname(file));
  const payload = {
    version: info.version || '0.0.0',
    commit: info.commit || null,
    updated_at: info.updatedAt || new Date().toISOString(),
    source: info.source || REPO_GIT_URL
  };
  await writeJson(file, payload);
  return payload;
}

function defaultHttpGetJson(urlStr, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = httpsRequest(
      {
        method: 'GET',
        hostname: u.hostname,
        port: u.port || undefined,
        path: u.pathname + (u.search || ''),
        headers: {
          'User-Agent': 'claudex-cli',
          Accept: 'application/json'
        },
        timeout: timeoutMs
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          defaultHttpGetJson(res.headers.location, timeoutMs).then(resolve, reject);
          return;
        }
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`HTTP ${res.statusCode || 0}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`invalid JSON: ${err.message}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.end();
  });
}

/**
 * Fetch remote latest version (package.json) and latest commit metadata from GitHub.
 * Never throws; returns `{ ok: false, error }` when offline or timed out.
 */
export async function fetchRemoteVersionInfo(opts = {}) {
  const getJson = opts.httpGetJson || defaultHttpGetJson;
  const timeoutMs = opts.timeoutMs ?? 4000;
  const pkgUrl = opts.packageUrl || REMOTE_PACKAGE_JSON_URL;
  const commitUrl = opts.commitUrl || REMOTE_COMMIT_API_URL;

  const [pkgRes, commitRes] = await Promise.allSettled([
    getJson(pkgUrl, timeoutMs),
    getJson(commitUrl, timeoutMs)
  ]);

  const version =
    pkgRes.status === 'fulfilled' && typeof pkgRes.value?.version === 'string'
      ? pkgRes.value.version
      : null;

  let commit = null;
  let commitDate = null;
  if (commitRes.status === 'fulfilled' && commitRes.value) {
    const sha = typeof commitRes.value.sha === 'string' ? commitRes.value.sha : null;
    commit = sha ? sha.slice(0, 7) : null;
    commitDate = commitRes.value?.commit?.committer?.date || commitRes.value?.commit?.author?.date || null;
  }

  if (!version && !commit) {
    const reason =
      pkgRes.status === 'rejected'
        ? pkgRes.reason?.message || String(pkgRes.reason)
        : 'unavailable';
    return { ok: false, version: null, commit: null, commitDate: null, error: reason };
  }

  return { ok: true, version, commit, commitDate, error: null };
}

/**
 * Compare two semver strings (x.y.z). Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

/**
 * Determine whether remote is newer than local.
 * Returns 'newer' | 'same' | 'ahead' | 'unknown'.
 */
export function compareLocalAndRemote(local, remote) {
  if (!remote || !remote.ok || !remote.version) return 'unknown';
  const cmp = compareSemver(remote.version, local.version);
  if (cmp > 0) return 'newer';
  if (cmp < 0) return 'ahead';
  if (local.commit && remote.commit && local.commit !== remote.commit) {
    return 'newer';
  }
  return 'same';
}

export function formatVersionTag(version, commit) {
  if (!version) return commit ? `(${commit})` : 'unknown';
  return commit ? `v${version} (${commit})` : `v${version}`;
}

export function formatTimestamp(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/**
 * Format multi-line `--version` output for `claudex` or `codexx`.
 */
export function formatVersionReport({ cliName, local, remote, lang = 'zh' }) {
  const isZh = lang === 'zh';
  const lines = [];
  const localTag = formatVersionTag(local.version, local.commit);
  const updatedStr = formatTimestamp(local.updatedAt) || (isZh ? '未知' : 'unknown');

  lines.push(`${cliName} ${localTag}`);
  lines.push(isZh ? `更新时间: ${updatedStr}` : `Updated at: ${updatedStr}`);

  if (remote && remote.ok) {
    const remoteTag = formatVersionTag(remote.version, remote.commit);
    const cmp = compareLocalAndRemote(local, remote);
    const suffix =
      cmp === 'same'
        ? (isZh ? ' (已是最新)' : ' (up to date)')
        : cmp === 'newer'
          ? (isZh ? ` (可更新，执行 ${cliName} update)` : ` (update available: run ${cliName} update)`)
          : '';
    lines.push(
      isZh ? `远端最新: ${remoteTag}${suffix}` : `Remote latest: ${remoteTag}${suffix}`
    );
  } else if (remote) {
    const reason = remote.error ? ` (${remote.error})` : '';
    lines.push(
      isZh
        ? `远端最新: 获取失败${reason}`
        : `Remote latest: unavailable${reason}`
    );
  }

  return lines.join('\n') + '\n';
}

/**
 * After `npm i -g`, read the freshly installed global package.json on disk
 * (since the currently running Node process still has the old code in memory).
 */
export async function readInstalledPackageVersion(opts = {}) {
  const runner = opts.npmRootRunner || (() => {
    const { file, prefixArgs, shell } = resolveCommand('npm');
    const baseOpts = { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', timeout: 5000 };
    return execFileSync(
      file,
      [...prefixArgs, 'root', '-g'],
      shell ? { ...baseOpts, shell: true } : baseOpts
    );
  });
  try {
    const rootDir = String(runner() || '').trim();
    if (!rootDir) return null;
    const pkgPath = path.join(rootDir, 'claudex-cli', 'package.json');
    if (!(await exists(pkgPath))) return null;
    const raw = await fsp.readFile(pkgPath, 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed.version === 'string' ? parsed.version : null;
  } catch {
    return null;
  }
}
