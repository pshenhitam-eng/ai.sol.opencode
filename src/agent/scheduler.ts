// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { log } from '../logger.js';
import { enqueueTask, reapStalled, countTasks } from '../store/tasks.js';
import { metrics } from '../metrics.js';
import type { EnqueueTaskInput, JsonObject } from '../types.js';

/**
 * Scheduler: periodic recurring tasks + delayed enqueue + stalled-lease reaper.
 * Cron subset: "@every <ms>", "@hourly", "@daily", "@weekly", "m h * * *" (5-field, UTC).
 */

export interface RecurringJob {
  name: string;
  schedule: string; // cron subset
  taskKind: string;
  payload?: JsonObject;
  priority?: number;
  maxAttempts?: number;
}

interface CronFields { min: Set<number>; hour: Set<number>; dom: Set<number>; mon: Set<number>; dow: Set<number>; }

function parseField(field: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  if (field === '*') { for (let i = min; i <= max; i++) out.add(i); return out; }
  for (const part of field.split(',')) {
    const m = part.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!m) throw new Error(`invalid cron field: ${field}`);
    const start = m[1] === '*' ? min : Number(m[1]);
    const end = m[2] !== undefined ? Number(m[2]) : (m[1] === '*' ? max : start);
    const step = m[3] ? Number(m[3]) : 1;
    for (let i = start; i <= end; i += step) if (i >= min && i <= max) out.add(i);
  }
  return out;
}

export function parseCron(expr: string): (d: Date) => boolean {
  const e = expr.trim();
  if (e === '@hourly') return cronMatch('0 * * * *');
  if (e === '@daily' || e === '@midnight') return cronMatch('0 0 * * *');
  if (e === '@weekly') return cronMatch('0 0 * * 0');
  if (e === '@monthly') return cronMatch('0 0 1 * *');
  if (e === '@yearly' || e === '@annually') return cronMatch('0 0 1 1 *');
  return cronMatch(e);
}

function cronMatch(expr: string): (d: Date) => boolean {
  const parts = expr.split(/\s+/);
  if (parts.length !== 5) throw new Error(`cron needs 5 fields: ${expr}`);
  const f: CronFields = {
    min: parseField(parts[0]!, 0, 59),
    hour: parseField(parts[1]!, 0, 23),
    dom: parseField(parts[2]!, 1, 31),
    mon: parseField(parts[3]!, 1, 12),
    dow: parseField(parts[4]!, 0, 6),
  };
  return (d) =>
    f.min.has(d.getUTCMinutes()) && f.hour.has(d.getUTCHours()) && f.dom.has(d.getUTCDate()) &&
    f.mon.has(d.getUTCMonth() + 1) && f.dow.has(d.getUTCDay());
}

export class Scheduler {
  private jobs: RecurringJob[] = [];
  private timer: NodeJS.Timeout | null = null;
  private reaper: NodeJS.Timeout | null = null;
  private lastFired = new Map<string, number>(); // minute key to avoid double-fire
  private intervalMatchers = new Map<string, { everyMs: number; last: number }>();

  constructor(private readonly opts: { intervalMs: number; reaperIntervalMs: number }) {}

  addJob(job: RecurringJob): this { this.jobs.push(job); return this; }

  /** Schedule a one-off task. */
  schedule(input: EnqueueTaskInput): void { enqueueTask(input); }

  start(): void {
    this.timer = setInterval(() => this.tick(), this.opts.intervalMs);
    this.reaper = setInterval(() => {
      try { const n = reapStalled(); if (n) log.warn('reaped stalled tasks', { count: n }); } catch (e) { log.error('reaper error', { error: String(e) }); }
    }, this.opts.reaperIntervalMs);
    log.info('scheduler started', { jobs: this.jobs.length });
  }

  private tick(): void {
    const now = Date.now();
    try { metrics.set('agent_queue_depth', countTasks('pending')); } catch { /* ignore */ }
    const minuteKey = Math.floor(now / 60_000);
    for (const job of this.jobs) {
      try { this.maybeFire(job, now, minuteKey); } catch (e) { log.error('job tick error', { job: job.name, error: String(e) }); }
    }
  }

  private maybeFire(job: RecurringJob, now: number, minuteKey: number): void {
    const s = job.schedule.trim();
    // @every <ms>
    const every = s.match(/^@every\s+(\d+)(ms|s|m|h)?$/i);
    if (every) {
      const mult = every[2]?.toLowerCase() === 'h' ? 3_600_000 : every[2]?.toLowerCase() === 'm' ? 60_000 : every[2]?.toLowerCase() === 's' ? 1000 : 1;
      const everyMs = Number(every[1]) * mult;
      const st = this.intervalMatchers.get(job.name) ?? { everyMs, last: 0 };
      if (now - st.last >= everyMs) { this.fire(job, now); st.last = now; this.intervalMatchers.set(job.name, st); }
      return;
    }
    // cron: fire at most once per matching minute
    const matcher = parseCron(s);
    if (matcher(new Date(now))) {
      const key = `${job.name}:${minuteKey}`;
      if (this.lastFired.get(job.name) === minuteKey) return;
      if (this.lastFired.has(key)) return;
      this.lastFired.set(job.name, minuteKey);
      this.lastFired.set(key, minuteKey);
      this.fire(job, now);
    }
  }

  private fire(job: RecurringJob, now: number): void {
    enqueueTask({
      kind: job.taskKind,
      payload: job.payload ?? {},
      priority: job.priority ?? 0,
      maxAttempts: job.maxAttempts ?? 3,
      idempotencyKey: `${job.name}:${Math.floor(now / 60_000)}`, // dedupe within a minute
      tags: ['scheduled', job.name],
    });
    log.debug('job fired', { job: job.name });
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.reaper) clearInterval(this.reaper);
    this.timer = null; this.reaper = null;
  }
}
