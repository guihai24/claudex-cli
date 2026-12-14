import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

import {
  readLocalVersionInfo,
  writeInstallMeta,
  fetchRemoteVersionInfo,
  compareSemver,
  compareLocalAndRemote,
  formatVersionReport,
  formatVersionTag,
  readInstalledPackageVersion
} from '../../src/shared/version-info.js';

const tmpDirs = [];
process.on('exit', () => {
  for (const dir of tmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

async function mktemp(prefix = 'claudex-ver-test-') {
  const dir = path.join(os.tmpdir(), prefix + crypto.randomBytes(8).toString('hex'));
  await fsp.mkdir(dir, { recursive: true });
  tmpDirs.push(dir);
  return dir;
}

test('compareSemver: handles major/minor/patch comparisons', () => {
  assert.equal(compareSemver('0.2.0', '0.1.0'), 1);
  assert.equal(compareSemver('0.1.0', '0.2.0'), -1);
  assert.equal(compareSemver('v0.2.0', '0.2.0'), 0);
  assert.equal(compareSemver('1.0.0', '0.9.9'), 1);
});

test('compareLocalAndRemote: detects newer version, newer commit, or up-to-date', () => {
  assert.equal(
    compareLocalAndRemote({ version: '0.1.0', commit: 'aaa1111' }, { ok: true, version: '0.2.0', commit: 'bbb2222' }),
    'newer'
  );
  assert.equal(
    compareLocalAndRemote({ version: '0.2.0', commit: 'aaa1111' }, { ok: true, version: '0.2.0', commit: 'bbb2222' }),
    'newer'
  );
  assert.equal(
    compareLocalAndRemote({ version: '0.2.0', commit: 'aaa1111' }, { ok: true, version: '0.2.0', commit: 'aaa1111' }),
    'same'
  );
  assert.equal(
    compareLocalAndRemote({ version: '0.2.0', commit: null }, { ok: false, version: null, commit: null }),
    'unknown'
  );
});

test('readLocalVersionInfo + writeInstallMeta: prefers matching install-meta updated_at and commit', async () => {
  const pkgRoot = await mktemp('pkg-');
  const metaPath = path.join(await mktemp('meta-'), 'install-meta.json');
  await fsp.writeFile(path.join(pkgRoot, 'package.json'), JSON.stringify({ name: 'claudex-cli', version: '0.2.0' }));

  await writeInstallMeta(
    { version: '0.2.0', commit: '87b5185', updatedAt: '2026-12-14T15:30:00.000Z' },
    { metaPath }
  );

  const info = await readLocalVersionInfo({ pkgRoot, metaPath });
  assert.equal(info.version, '0.2.0');
  assert.equal(info.commit, '87b5185');
  assert.equal(info.updatedAt, '2026-12-14T15:30:00.000Z');
  assert.equal(info.updatedAtSource, 'install-meta');
});

test('readLocalVersionInfo: falls back to package.json mtime when no .git and no install-meta', async () => {
  const pkgRoot = await mktemp('pkg-mtime-');
  const metaPath = path.join(pkgRoot, 'missing-meta.json');
  await fsp.writeFile(path.join(pkgRoot, 'package.json'), JSON.stringify({ name: 'claudex-cli', version: '0.2.0' }));

  const info = await readLocalVersionInfo({ pkgRoot, metaPath });
  assert.equal(info.version, '0.2.0');
  assert.equal(info.updatedAtSource, 'mtime');
  assert.ok(info.updatedAt);
});

test('fetchRemoteVersionInfo: combines package.json version and commit sha', async () => {
  const res = await fetchRemoteVersionInfo({
    httpGetJson: async (url) => {
      if (url.includes('package.json')) return { version: '0.2.1' };
      return {
        sha: 'abcdef1234567890',
        commit: { committer: { date: '2026-12-14T16:00:00Z' } }
      };
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.version, '0.2.1');
  assert.equal(res.commit, 'abcdef1');
  assert.equal(res.commitDate, '2026-12-14T16:00:00Z');
});

test('fetchRemoteVersionInfo: degrades gracefully when offline', async () => {
  const res = await fetchRemoteVersionInfo({
    httpGetJson: async () => {
      throw new Error('timeout');
    }
  });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'timeout');
});

test('formatVersionReport: renders zh and en reports with current, updated time, and remote latest', () => {
  const local = { version: '0.1.0', commit: '111aaaa', updatedAt: '2026-12-14T10:00:00.000Z' };
  const remote = { ok: true, version: '0.2.0', commit: '222bbbb' };

  const zh = formatVersionReport({ cliName: 'claudex', local, remote, lang: 'zh' });
  assert.match(zh, /^claudex v0\.1\.0 \(111aaaa\)/);
  assert.match(zh, /更新时间:/);
  assert.match(zh, /远端最新: v0\.2\.0 \(222bbbb\)/);
  assert.match(zh, /claudex update/);

  const en = formatVersionReport({ cliName: 'codexx', local, remote: { ok: true, version: '0.1.0', commit: '111aaaa' }, lang: 'en' });
  assert.match(en, /^codexx v0\.1\.0 \(111aaaa\)/);
  assert.match(en, /Updated at:/);
  assert.match(en, /Remote latest: v0\.1\.0 \(111aaaa\) \(up to date\)/);
});

test('readInstalledPackageVersion: reads global package.json via npm root -g runner', async () => {
  const globalRoot = await mktemp('npm-root-');
  const pkgDir = path.join(globalRoot, 'claudex-cli');
  await fsp.mkdir(pkgDir, { recursive: true });
  await fsp.writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '0.3.0' }));

  const v = await readInstalledPackageVersion({ npmRootRunner: () => globalRoot });
  assert.equal(v, '0.3.0');
});

test('CLI smoke: claudex --version --offline and codexx --version --offline print version and update time', () => {
  const claudexOut = execFileSync(process.execPath, ['bin/claudex.js', '--version', '--offline'], {
    encoding: 'utf8'
  });
  assert.match(claudexOut, /claudex v0\.2\.0/);
  assert.match(claudexOut, /更新时间:|Updated at:/);

  const codexxOut = execFileSync(process.execPath, ['bin/codexx.js', '--version', '--offline'], {
    encoding: 'utf8'
  });
  assert.match(codexxOut, /codexx v0\.2\.0/);
  assert.match(codexxOut, /更新时间:|Updated at:/);
});

test('formatVersionTag: omits parens when commit is absent', () => {
  assert.equal(formatVersionTag('0.2.0', null), 'v0.2.0');
  assert.equal(formatVersionTag('0.2.0', '87b5185'), 'v0.2.0 (87b5185)');
});
