import fsp from 'node:fs/promises';
import path from 'node:path';

import { codexAuthJsonPath, codexConfigTomlPath } from './constants.js';
import { exists, writeAtomic } from '../shared/fs-utils.js';
import { listBackups } from './snapshot.js';
import { detectChatGptAuth } from './auth-json.js';
import { appendAuditEvent } from './audit.js';
import {
  resolveReviewCatalogPath,
  restoreBuiltinCatalogVisibility
} from './review-catalog.js';

/**
 * Find the most recent ChatGPT tokens backup written by codexx.
 * Returns { path, tokens } or null.
 */
export async function findLatestChatGptBackup(opts = {}) {
  const backups = await listBackups(opts);
  for (const b of backups) {
    const candidate = path.join(b.dir, 'chatgpt-tokens.json');
    if (await exists(candidate)) {
      try {
        const txt = await fsp.readFile(candidate, 'utf8');
        const parsed = JSON.parse(txt);
        if (detectChatGptAuth(parsed)) {
          return { path: candidate, backupId: b.id, tokens: parsed };
        }
      } catch {
        // skip malformed
      }
    }
  }
  return null;
}

/**
 * Restore ChatGPT OAuth tokens from the most recent backup into auth.json.
 * Overwrites whatever is currently in auth.json.
 */
export async function restoreChatGptTokens(opts = {}) {
  const found = await findLatestChatGptBackup(opts);
  if (!found) {
    throw new Error('No ChatGPT tokens backup found in codex-backups/');
  }
  const authPath = opts.authJsonPath || codexAuthJsonPath();
  const txt = JSON.stringify(found.tokens, null, 2) + '\n';
  await writeAtomic(authPath, txt, { mode: 0o600 });

  // Best-effort: once back on ChatGPT OAuth, restore first-party catalog
  // visibility that provider isolation hid.
  try {
    const configPath = opts.configTomlPath || codexConfigTomlPath();
    if (await exists(configPath)) {
      const configText = await fsp.readFile(configPath, 'utf8');
      const catalogPath = resolveReviewCatalogPath(configText, { configTomlPath: configPath });
      if (catalogPath && (await exists(catalogPath))) {
        await restoreBuiltinCatalogVisibility(configText, {
          configTomlPath: configPath,
          catalogPath
        });
      }
    }
  } catch {
    // Never let catalog restoration block recovering ChatGPT tokens.
  }

  await appendAuditEvent({
    action: 'restore_chatgpt',
    backup_id: found.backupId,
    source: found.path
  });
  return { backupId: found.backupId, source: found.path };
}
