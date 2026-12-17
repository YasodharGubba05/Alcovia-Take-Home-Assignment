import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ACTIONS_LOG_PATH = path.resolve(__dirname, '../../actions_log.jsonl');

let lockQueue = Promise.resolve();

/**
 * Serialize async state mutations and JSONL file writes to prevent
 * concurrent request interleaving or partial log corruption.
 */
export function withActionLock(fn) {
  const run = lockQueue.then(fn, fn);
  lockQueue = run.catch(() => {});
  return run;
}

/**
 * Append a single valid JSON line to actions_log.jsonl.
 * Must be called inside withActionLock or after validation succeeds.
 */
export async function appendActionLog(entry) {
  const line = `${JSON.stringify(entry)}\n`;
  await fs.appendFile(ACTIONS_LOG_PATH, line, 'utf8');
}

/**
 * Read and parse all existing lines from actions_log.jsonl, if present.
 */
export async function readActionLog() {
  try {
    const content = await fs.readFile(ACTIONS_LOG_PATH, 'utf8');
    if (!content.trim()) {
      return [];
    }
    return content
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (err) {
    if (err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

/**
 * Clear actions_log.jsonl completely.
 */
export async function clearActionLog() {
  await fs.writeFile(ACTIONS_LOG_PATH, '', 'utf8');
}
