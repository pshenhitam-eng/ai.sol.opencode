// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { getDb } from './db.js';
import type { Json } from '../types.js';

export interface DomainEvent {
  id: number;
  type: string;
  at: number;
  source: string;
  data: Json;
}

type Listener = (e: DomainEvent) => void;

const listeners = new Set<Listener>();

/** Append an event to the durable log and notify in-process listeners. */
export function appendEvent(type: string, source: string, data: Json = {}, at = Date.now()): DomainEvent {
  const r = getDb().prepare('INSERT INTO events(type, at, source, data) VALUES (?, ?, ?, ?) RETURNING id')
    .get(type, at, source, JSON.stringify(data ?? null)) as { id: number };
  const evt: DomainEvent = { id: r.id, type, at, source, data: data ?? null };
  for (const l of listeners) {
    try { l(evt); } catch { /* listener errors never break the producer */ }
  }
  return evt;
}

export function listEvents(opts: { type?: string; since?: number; limit?: number } = {}): DomainEvent[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (opts.type) { clauses.push('type = ?'); params.push(opts.type); }
  if (opts.since !== undefined) { clauses.push('id > ?'); params.push(opts.since); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000);
  const rows = getDb().prepare(`SELECT * FROM events ${where} ORDER BY id ASC LIMIT ?`)
    .all(...params, limit) as unknown as Array<{ id: number; type: string; at: number; source: string; data: string }>;
  return rows.map((r) => ({ id: r.id, type: r.type, at: r.at, source: r.source, data: JSON.parse(r.data) as Json }));
}

export function onEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
