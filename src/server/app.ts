// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import type { LlmClient } from '../llm/client.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { GuardrailPolicy } from '../agent/guardrails.js';
import { runAgent } from '../agent/agent.js';
import { cancelTask, countTasks, enqueueTask, getTask, listTasks, retryTask, taskEvents } from '../store/tasks.js';
import { listEvents } from '../store/events.js';
import { listAudit, verifyAuditChain } from '../store/audit.js';
import { forget, listMemory, recall, remember } from '../store/memory.js';
import { metrics } from '../metrics.js';
import type { Json, JsonObject, TaskStatus } from '../types.js';

/** HTTP API (Fastify). Optional bearer token via AGENTY_API_TOKEN. */

export interface ServerDeps {
  cfg: Config;
  llm: LlmClient;
  registry: ToolRegistry;
  policy: GuardrailPolicy;
}

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 4 * 1024 * 1024 });

  // Auth hook.
  if (deps.cfg.apiToken) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.url === '/health' || req.url === '/ready') return;
      const auth = req.headers.authorization ?? '';
      if (auth !== `Bearer ${deps.cfg.apiToken}`) return reply.code(401).send({ error: 'unauthorized' });
    });
  }

  app.get('/health', async () => ({ ok: true, ts: Date.now() }));
  app.get('/ready', async () => {
    try { countTasks(); return { ready: true }; } catch { return { ready: false }; }
  });

  app.get('/metrics', async (_req, reply) => reply.type('text/plain; version=0.0.4').send(metrics.renderPrometheus()));
  app.get('/metrics.json', async () => metrics.snapshot());

  // ---- tasks ----
  app.post('/tasks', async (req, reply) => {
    const b = (req.body ?? {}) as JsonObject;
    if (typeof b.kind !== 'string' || !b.kind) return reply.code(400).send({ error: 'kind required' });
    const task = enqueueTask({
      kind: b.kind,
      payload: (b.payload && typeof b.payload === 'object' && !Array.isArray(b.payload) ? b.payload : {}) as JsonObject,
      priority: typeof b.priority === 'number' ? b.priority : undefined,
      maxAttempts: typeof b.maxAttempts === 'number' ? b.maxAttempts : undefined,
      runAt: typeof b.runAt === 'number' ? b.runAt : undefined,
      delayMs: typeof b.delayMs === 'number' ? b.delayMs : undefined,
      idempotencyKey: typeof b.idempotencyKey === 'string' ? b.idempotencyKey : undefined,
      parentId: typeof b.parentId === 'string' ? b.parentId : undefined,
      tags: Array.isArray(b.tags) ? (b.tags as string[]) : undefined,
    });
    return reply.code(201).send(task);
  });

  app.get('/tasks', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return listTasks({
      status: q.status as TaskStatus | undefined,
      kind: q.kind,
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    });
  });

  app.get('/tasks/:id', async (req, reply) => {
    const t = getTask((req.params as { id: string }).id);
    return t ?? reply.code(404).send({ error: 'not found' });
  });

  app.get('/tasks/:id/events', async (req) => taskEvents((req.params as { id: string }).id));

  app.post('/tasks/:id/cancel', async (req, reply) => {
    const t = cancelTask((req.params as { id: string }).id);
    return t ?? reply.code(404).send({ error: 'not found or not cancellable' });
  });

  app.post('/tasks/:id/retry', async (req, reply) => {
    const t = retryTask((req.params as { id: string }).id);
    return t ?? reply.code(404).send({ error: 'not found or not retryable' });
  });

  // ---- agent ----
  app.post('/agent/run', async (req, reply) => {
    const b = (req.body ?? {}) as JsonObject;
    if (typeof b.goal !== 'string' || !b.goal) return reply.code(400).send({ error: 'goal required' });
    const result = await runAgent(
      { llm: deps.llm, registry: deps.registry, policy: deps.policy, requestApproval: async () => false },
      { goal: b.goal, context: typeof b.context === 'string' ? b.context : undefined, maxSteps: typeof b.maxSteps === 'number' ? b.maxSteps : undefined, tokenBudget: typeof b.tokenBudget === 'number' ? b.tokenBudget : undefined },
    );
    return result;
  });

  app.post('/agent/tasks', async (req, reply) => {
    const b = (req.body ?? {}) as JsonObject;
    if (typeof b.goal !== 'string' || !b.goal) return reply.code(400).send({ error: 'goal required' });
    const task = enqueueTask({ kind: 'agent.run', payload: { goal: b.goal, context: b.context ?? null }, tags: ['agent'] });
    return reply.code(201).send(task);
  });

  // ---- memory ----
  app.post('/memory', async (req, reply) => {
    const b = (req.body ?? {}) as JsonObject;
    if (typeof b.namespace !== 'string' || typeof b.key !== 'string') return reply.code(400).send({ error: 'namespace+key required' });
    const e = remember(b.namespace, b.key, (b.value ?? null) as Json, { tags: Array.isArray(b.tags) ? (b.tags as string[]) : [], ttlMs: typeof b.ttlMs === 'number' ? b.ttlMs : undefined });
    return reply.code(201).send(e as unknown as Json);
  });
  app.get('/memory/:ns', async (req) => listMemory((req.params as { ns: string }).ns, { limit: 100 }) as unknown as Json);
  app.get('/memory/:ns/:key', async (req, reply) => {
    const { ns, key } = req.params as { ns: string; key: string };
    const e = recall(ns, key);
    return e ? (e as unknown as Json) : reply.code(404).send({ error: 'not found' });
  });
  app.delete('/memory/:ns/:key', async (req) => { const { ns, key } = req.params as { ns: string; key: string }; return { deleted: forget(ns, key) }; });

  // ---- audit / events ----
  app.get('/audit', async (req) => { const q = req.query as Record<string, string | undefined>; return listAudit({ limit: q.limit ? Number(q.limit) : undefined }); });
  app.get('/audit/verify', async () => verifyAuditChain());
  app.get('/events', async (req) => { const q = req.query as Record<string, string | undefined>; return listEvents({ type: q.type, since: q.since ? Number(q.since) : undefined, limit: q.limit ? Number(q.limit) : undefined }); });

  return app;
}
