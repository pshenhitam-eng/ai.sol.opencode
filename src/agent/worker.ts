// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { randomUUID } from 'node:crypto';
import { log } from '../logger.js';
import { metrics } from '../metrics.js';
import { recordAudit } from '../store/audit.js';
import { claimTask, completeTask, failTask, heartbeatTask } from '../store/tasks.js';
import type { Json, JsonObject, Task } from '../types.js';

/**
 * Durable worker pool. Claims tasks atomically, heartbeats leases, executes
 * handlers, retries with backoff, dead-letters, graceful shutdown.
 */

export type TaskHandler = (task: Task, ctx: { signal: AbortSignal; workerId: string }) => Promise<Json> | Json;

export interface WorkerOptions {
  concurrency: number;
  leaseMs: number;
  pollIntervalMs?: number;
  workerId?: string;
}

export class Worker {
  readonly workerId: string;
  private handlers = new Map<string, TaskHandler>();
  private running = false;
  private inflight = new Set<Promise<void>>();
  private abort = new AbortController();
  private loops: Promise<void>[] = [];

  constructor(private readonly opts: WorkerOptions) {
    this.workerId = opts.workerId ?? `worker-${randomUUID()}`;
  }

  /** Register a handler for a task kind. `*` = catch-all. */
  on(kind: string, handler: TaskHandler): this {
    this.handlers.set(kind, handler);
    return this;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.abort = new AbortController();
    const n = Math.max(1, this.opts.concurrency);
    for (let i = 0; i < n; i++) this.loops.push(this.loop(`${this.workerId}#${i}`));
    log.info('worker started', { workerId: this.workerId, concurrency: n });
  }

  private async loop(laneId: string): Promise<void> {
    const poll = this.opts.pollIntervalMs ?? 250;
    while (this.running) {
      let task: Task | null = null;
      try {
        task = claimTask(laneId, this.opts.leaseMs);
      } catch (err) {
        log.error('claim failed', { error: err instanceof Error ? err.message : String(err) });
      }
      if (!task) {
        await sleep(poll, this.abort.signal);
        continue;
      }
      const p = this.run(task, laneId).finally(() => this.inflight.delete(p));
      this.inflight.add(p);
      // Don't await here; loop continues claiming. Bounded by concurrency=n lanes.
      await p; // one task per lane at a time
    }
  }

  private async run(task: Task, laneId: string): Promise<void> {
    const handler = this.handlers.get(task.kind) ?? this.handlers.get('*');
    const start = performance.now();
    const heartbeat = setInterval(() => {
      try { heartbeatTask(task.id, laneId, this.opts.leaseMs); } catch { /* ignore */ }
    }, Math.max(1000, Math.floor(this.opts.leaseMs / 3)));

    try {
      if (!handler) throw new Error(`no handler for task kind: ${task.kind}`);
      const result = await handler(task, { signal: this.abort.signal, workerId: laneId });
      completeTask(task.id, result ?? null);
      metrics.inc('agent_tasks_total', { status: 'succeeded', kind: task.kind });
      metrics.observe('agent_task_duration_seconds', (performance.now() - start) / 1000, { kind: task.kind });
      recordAudit(laneId, 'task.succeeded', task.id, { kind: task.kind });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const cancelled = this.abort.signal.aborted;
      const after = failTask(task.id, cancelled ? `cancelled: ${message}` : message);
      metrics.inc('agent_tasks_total', { status: after?.status ?? 'failed', kind: task.kind });
      recordAudit(laneId, 'task.failed', task.id, { kind: task.kind, error: message, status: after?.status ?? 'unknown' });
      log.warn('task failed', { taskId: task.id, kind: task.kind, error: message, status: after?.status });
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Stop claiming, wait for in-flight, then return. */
  async stop(timeoutMs = 30_000): Promise<void> {
    this.running = false;
    this.abort.abort();
    const deadline = Date.now() + timeoutMs;
    while (this.inflight.size > 0 && Date.now() < deadline) await sleep(50);
    await Promise.allSettled([...this.inflight, ...this.loops]);
    log.info('worker stopped', { workerId: this.workerId });
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

/** Helper: a `agent.run` task handler that runs the LLM agent on task.payload.goal. */
export function agentTaskHandler(run: (input: { goal: string; context?: string; taskId: string }) => Promise<JsonObject>): TaskHandler {
  return async (task) => {
    const goal = typeof task.payload.goal === 'string' ? task.payload.goal : JSON.stringify(task.payload);
    const context = typeof task.payload.context === 'string' ? task.payload.context : undefined;
    return run({ goal, context, taskId: task.id });
  };
}
