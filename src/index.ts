// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { mkdirSync } from 'node:fs';
import 'dotenv/config';
import { dbPath, loadConfig } from './config.js';
import { log, setLogLevel } from './logger.js';
import { initDb, closeDb } from './store/db.js';
import { LlmClient } from './llm/client.js';
import { buildRegistry } from './tools/index.js';
import { Worker, agentTaskHandler } from './agent/worker.js';
import { Scheduler } from './agent/scheduler.js';
import { runAgent } from './agent/agent.js';
import { buildServer } from './server/app.js';

/** Bootstrap: config -> db -> registry -> llm -> worker + scheduler + server. */

async function main(): Promise<void> {
  const cfg = loadConfig();
  setLogLevel(cfg.logLevel);
  mkdirSync(cfg.dataDir, { recursive: true });

  initDb(dbPath(cfg));
  log.info('database ready', { db: dbPath(cfg) });

  const { registry, policy } = buildRegistry(cfg);
  const llm = new LlmClient({
    baseUrl: cfg.llmBaseUrl,
    apiKey: cfg.llmApiKey,
    model: cfg.llmModel,
    timeoutMs: cfg.llmTimeoutMs,
    maxRetries: cfg.llmMaxRetries,
    maxTokens: cfg.llmMaxTokens,
    temperature: cfg.llmTemperature,
    fallback: cfg.llmFallback,
  });

  // Worker: built-in `agent.run` kind + catch-all passthrough.
  const worker = new Worker({ concurrency: cfg.agentWorkerConcurrency, leaseMs: cfg.agentLeaseMs });
  worker.on('agent.run', agentTaskHandler(async ({ goal, context, taskId }) => {
    const r = await runAgent({ llm, registry, policy, requestApproval: async () => false }, { goal, context, taskId });
    return r as unknown as import('./types.js').JsonObject;
  }));
  worker.start();

  const scheduler = new Scheduler({ intervalMs: cfg.agentTickMs, reaperIntervalMs: cfg.schedulerReaperIntervalMs });
  scheduler.start();

  const app = await buildServer({ cfg, llm, registry, policy });
  await app.listen({ host: cfg.host, port: cfg.port });
  log.info('server listening', { host: cfg.host, port: cfg.port });

  // Graceful shutdown.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('shutting down', { signal });
    try { scheduler.stop(); } catch { /* ignore */ }
    try { await app.close(); } catch { /* ignore */ }
    try { await worker.stop(15_000); } catch { /* ignore */ }
    try { closeDb(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  log.fatal('startup failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
