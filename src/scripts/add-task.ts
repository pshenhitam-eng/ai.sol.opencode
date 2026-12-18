// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { dbPath, loadConfig } from '../config.js';
import { initDb, closeDb } from '../store/db.js';
import { enqueueTask } from '../store/tasks.js';
import type { JsonObject } from '../types.js';

/** CLI: enqueue a task into the durable queue.
 *  usage: add-task <kind> [--payload JSON] [--priority N] [--delay-ms N] [--max-attempts N] [--idempotency-key K] [--tag T ...]
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main(): void {
  const kind = process.argv[2];
  if (!kind || kind.startsWith('--')) {
    console.error('usage: add-task <kind> [--payload JSON] [--priority N] [--delay-ms N] [--max-attempts N] [--idempotency-key K]');
    process.exit(2);
  }
  let payload: JsonObject = {};
  const rawPayload = arg('payload');
  if (rawPayload) {
    try { const v = JSON.parse(rawPayload); if (v && typeof v === 'object' && !Array.isArray(v)) payload = v as JsonObject; else throw new Error('payload must be a JSON object'); }
    catch (e) { console.error('invalid --payload JSON:', e instanceof Error ? e.message : String(e)); process.exit(2); }
  }

  const cfg = loadConfig();
  initDb(dbPath(cfg));
  const task = enqueueTask({
    kind,
    payload,
    priority: arg('priority') ? Number(arg('priority')) : undefined,
    delayMs: arg('delay-ms') ? Number(arg('delay-ms')) : undefined,
    maxAttempts: arg('max-attempts') ? Number(arg('max-attempts')) : undefined,
    idempotencyKey: arg('idempotency-key'),
  });
  closeDb();
  console.log(JSON.stringify(task, null, 2));
}

main();
