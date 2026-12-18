// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import type { EnqueueTaskInput, Json, JsonObject, Task, TaskEvent, TaskEventType, TaskStatus } from '../types.js';
import { getDb, tx } from './db.js';
import { appendEvent } from './events.js';

interface TaskRow {
  id: string;
  kind: string;
  payload: string;
  status: string;
  priority: number;
  attempts: number;
  max_attempts: number;
  run_at: number;
  created_at: number;
  updated_at: number;
  lease_owner: string | null;
  lease_expires_at: number | null;
  result: string | null;
  error: string | null;
  idempotency_key: string | null;
  parent_id: string | null;
  tags: string;
}

function rowToTask(r: TaskRow): Task {
  return {
    id: r.id,
    kind: r.kind,
    payload: JSON.parse(r.payload) as JsonObject,
    status: r.status as TaskStatus,
    priority: r.priority,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    runAt: r.run_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    leaseOwner: r.lease_owner,
    leaseExpiresAt: r.lease_expires_at,
    result: r.result === null ? null : (JSON.parse(r.result) as Json),
    error: r.error,
    idempotencyKey: r.idempotency_key,
    parentId: r.parent_id,
    tags: JSON.parse(r.tags) as string[],
  };
}

function db(): Db { return getDb(); }

function logEvent(taskId: string, type: TaskEventType, data: Json = {}, at = Date.now()): void {
  db().prepare('INSERT INTO task_events(task_id, type, at, data) VALUES (?, ?, ?, ?)')
    .run(taskId, type, at, JSON.stringify(data));
}

/** Exponential backoff with full jitter, capped. */
export function backoffMs(attempt: number, baseMs = 500, capMs = 60_000): number {
  const exp = Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.floor(Math.random() * exp);
}

export function enqueueTask(input: EnqueueTaskInput, now = Date.now()): Task {
  const id = randomUUID();
  const runAt = input.runAt ?? now + (input.delayMs ?? 0);
  const kind = input.kind.trim();
  if (!kind) throw new Error('task kind must be non-empty');

  return tx(db(), () => {
    // Idempotency: return existing task with same key.
    if (input.idempotencyKey) {
      const existing = db().prepare('SELECT * FROM tasks WHERE idempotency_key = ?').get(input.idempotencyKey) as TaskRow | undefined;
      if (existing) return rowToTask(existing);
    }
    db().prepare(`
      INSERT INTO tasks(id, kind, payload, status, priority, attempts, max_attempts, run_at, created_at, updated_at,
                        lease_owner, lease_expires_at, result, error, idempotency_key, parent_id, tags)
      VALUES (?, ?, ?, 'pending', ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?)
    `).run(
      id, kind, JSON.stringify(input.payload ?? {}), input.priority ?? 0, input.maxAttempts ?? 5,
      runAt, now, now, input.idempotencyKey ?? null, input.parentId ?? null, JSON.stringify(input.tags ?? []),
    );
    logEvent(id, 'enqueued', { kind, runAt }, now);
    appendEvent('task.enqueued', 'tasks', { taskId: id, kind }, now);
    return getTask(id)!;
  });
}

export function getTask(id: string): Task | null {
  const r = db().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
  return r ? rowToTask(r) : null;
}

export function listTasks(opts: { status?: TaskStatus; kind?: string; limit?: number; offset?: number } = {}): Task[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (opts.status) { clauses.push('status = ?'); params.push(opts.status); }
  if (opts.kind) { clauses.push('kind = ?'); params.push(opts.kind); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000);
  const offset = Math.max(opts.offset ?? 0, 0);
  const rows = db().prepare(`SELECT * FROM tasks ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as unknown as TaskRow[];
  return rows.map(rowToTask);
}

export function countTasks(status?: TaskStatus): number {
  const r = status
    ? db().prepare('SELECT COUNT(*) AS n FROM tasks WHERE status = ?').get(status) as { n: number }
    : db().prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number };
  return r.n;
}

export function taskEvents(taskId: string, limit = 200): TaskEvent[] {
  const rows = db().prepare('SELECT * FROM task_events WHERE task_id = ? ORDER BY id ASC LIMIT ?')
    .all(taskId, Math.min(limit, 1000)) as unknown as Array<{ id: number; task_id: string; type: string; at: number; data: string }>;
  return rows.map((r) => ({ id: r.id, taskId: r.task_id, type: r.type as TaskEventType, at: r.at, data: JSON.parse(r.data) as Json }));
}

/**
 * Atomically claim the next runnable task. Safe under concurrency.
 * Priority DESC, then earliest runAt, then oldest created.
 */
export function claimTask(owner: string, leaseMs: number, now = Date.now()): Task | null {
  const row = db().prepare(`
    UPDATE tasks
    SET status = 'running', lease_owner = ?, lease_expires_at = ?, updated_at = ?
    WHERE id = (
      SELECT id FROM tasks
      WHERE status = 'pending' AND run_at <= ?
      ORDER BY priority DESC, run_at ASC, created_at ASC
      LIMIT 1
    ) AND status = 'pending'
    RETURNING *
  `).get(owner, now + leaseMs, now, now) as TaskRow | undefined;

  if (!row) return null;
  logEvent(row.id, 'claimed', { owner, leaseExpiresAt: now + leaseMs }, now);
  return rowToTask(row);
}

/** Extend the lease on a task you own (heartbeat). */
export function heartbeatTask(id: string, owner: string, leaseMs: number, now = Date.now()): boolean {
  const r = db().prepare(`UPDATE tasks SET lease_expires_at = ?, updated_at = ? WHERE id = ? AND status = 'running' AND lease_owner = ?`)
    .run(now + leaseMs, now, id, owner);
  return Number(r.changes) > 0;
}

export function completeTask(id: string, result: Json, now = Date.now()): Task | null {
  return tx(db(), () => {
    const r = db().prepare(`UPDATE tasks SET status = 'succeeded', result = ?, error = NULL, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(result ?? null), now, id);
    if (Number(r.changes) === 0) return null;
    logEvent(id, 'succeeded', {}, now);
    appendEvent('task.succeeded', 'tasks', { taskId: id }, now);
    return getTask(id);
  });
}

/**
 * Fail a task. Retries with exponential backoff+jitter until maxAttempts,
 * then marks it 'dead' (dead-letter). Returns the updated task.
 */
export function failTask(id: string, error: string, now = Date.now()): Task | null {
  return tx(db(), () => {
    const cur = db().prepare('SELECT attempts, max_attempts FROM tasks WHERE id = ?').get(id) as { attempts: number; max_attempts: number } | undefined;
    if (!cur) return null;
    const willRetry = cur.attempts < cur.max_attempts;
    if (willRetry) {
      const runAt = now + backoffMs(cur.attempts);
      db().prepare(`UPDATE tasks SET status = 'pending', error = ?, run_at = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`)
        .run(error, runAt, now, id);
      logEvent(id, 'retry_scheduled', { error, runAt, attempt: cur.attempts }, now);
      appendEvent('task.retry_scheduled', 'tasks', { taskId: id, error }, now);
    } else {
      db().prepare(`UPDATE tasks SET status = 'dead', error = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`)
        .run(error, now, id);
      logEvent(id, 'dead', { error, attempts: cur.attempts }, now);
      appendEvent('task.dead', 'tasks', { taskId: id, error }, now);
    }
    return getTask(id);
  });
}

export function cancelTask(id: string, now = Date.now()): Task | null {
  return tx(db(), () => {
    const r = db().prepare(`UPDATE tasks SET status = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ? AND status IN ('pending','running')`)
      .run(now, id);
    if (Number(r.changes) === 0) return null;
    logEvent(id, 'cancelled', {}, now);
    appendEvent('task.cancelled', 'tasks', { taskId: id }, now);
    return getTask(id);
  });
}

/** Retry a failed/dead/cancelled task now. */
export function retryTask(id: string, now = Date.now()): Task | null {
  return tx(db(), () => {
    const r = db().prepare(`UPDATE tasks SET status = 'pending', run_at = ?, error = NULL, updated_at = ? WHERE id = ? AND status IN ('failed','dead','cancelled')`)
      .run(now, now, id);
    if (Number(r.changes) === 0) return null;
    logEvent(id, 'enqueued', { retry: true }, now);
    return getTask(id);
  });
}

/**
 * Reaper: requeue tasks whose lease expired while 'running'
 * (crashed workers). Returns number of requeued tasks.
 */
export function reapStalled(now = Date.now()): number {
  return tx(db(), () => {
    const stalled = db().prepare(`SELECT id, attempts, max_attempts FROM tasks WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`)
      .all(now) as unknown as Array<{ id: string; attempts: number; max_attempts: number }>;
    let n = 0;
    for (const t of stalled) {
      const willRetry = t.attempts < t.max_attempts;
      if (willRetry) {
        db().prepare(`UPDATE tasks SET status = 'pending', run_at = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`)
          .run(now, now, t.id);
        logEvent(t.id, 'reaped', { willRetry: true }, now);
      } else {
        db().prepare(`UPDATE tasks SET status = 'dead', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?`)
          .run(now, t.id);
        logEvent(t.id, 'dead', { reason: 'lease expired', attempts: t.attempts }, now);
      }
      appendEvent('task.reaped', 'tasks', { taskId: t.id, willRetry }, now);
      n += 1;
    }
    return n;
  });
}
