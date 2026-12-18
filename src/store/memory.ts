// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { randomUUID } from 'node:crypto';
import { getDb } from './db.js';
import type { Json, MemoryEntry } from '../types.js';

interface MemoryRow {
  id: string;
  namespace: string;
  key: string;
  value: string;
  tags: string;
  created_at: number;
  updated_at: number;
  expires_at: number | null;
}

function toEntry(r: MemoryRow): MemoryEntry {
  return {
    id: r.id,
    namespace: r.namespace,
    key: r.key,
    value: JSON.parse(r.value) as Json,
    tags: JSON.parse(r.tags) as string[],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    expiresAt: r.expires_at,
  };
}

function purgeExpired(now = Date.now()): void {
  getDb().prepare('DELETE FROM memory WHERE expires_at IS NOT NULL AND expires_at <= ?').run(now);
}

export function remember(
  namespace: string,
  key: string,
  value: Json,
  opts: { tags?: string[]; ttlMs?: number } = {},
  now = Date.now(),
): MemoryEntry {
  purgeExpired(now);
  const id = randomUUID();
  const expiresAt = opts.ttlMs ? now + opts.ttlMs : null;
  getDb().prepare(`
    INSERT INTO memory(id, namespace, key, value, tags, created_at, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(namespace, key) DO UPDATE SET
      value = excluded.value, tags = excluded.tags, updated_at = excluded.updated_at, expires_at = excluded.expires_at
  `).run(id, namespace, key, JSON.stringify(value ?? null), JSON.stringify(opts.tags ?? []), now, now, expiresAt);
  return recall(namespace, key, now)!;
}

export function recall(namespace: string, key: string, now = Date.now()): MemoryEntry | null {
  purgeExpired(now);
  const r = getDb().prepare('SELECT * FROM memory WHERE namespace = ? AND key = ?').get(namespace, key) as MemoryRow | undefined;
  return r ? toEntry(r) : null;
}

export function forget(namespace: string, key: string): boolean {
  const r = getDb().prepare('DELETE FROM memory WHERE namespace = ? AND key = ?').run(namespace, key);
  return Number(r.changes) > 0;
}

export function listMemory(namespace: string, opts: { tag?: string; limit?: number } = {}, now = Date.now()): MemoryEntry[] {
  purgeExpired(now);
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000);
  let rows: MemoryRow[];
  if (opts.tag) {
    rows = getDb().prepare(`SELECT * FROM memory WHERE namespace = ? AND EXISTS (SELECT 1 FROM json_each(memory.tags) WHERE json_each.value = ?) ORDER BY updated_at DESC LIMIT ?`)
      .all(namespace, opts.tag, limit) as unknown as MemoryRow[];
  } else {
    rows = getDb().prepare('SELECT * FROM memory WHERE namespace = ? ORDER BY updated_at DESC LIMIT ?')
      .all(namespace, limit) as unknown as MemoryRow[];
  }
  return rows.map(toEntry);
}

/** Substring search across key + serialized value within a namespace. */
export function searchMemory(namespace: string, query: string, limit = 20, now = Date.now()): MemoryEntry[] {
  purgeExpired(now);
  const like = `%${query.replace(/[%_]/g, (m) => '\\' + m)}%`;
  const rows = getDb().prepare(`
    SELECT * FROM memory
    WHERE namespace = ? AND (key LIKE ? ESCAPE '\\' OR value LIKE ? ESCAPE '\\')
    ORDER BY updated_at DESC LIMIT ?
  `).all(namespace, like, like, Math.min(Math.max(limit, 1), 1000)) as unknown as MemoryRow[];
  return rows.map(toEntry);
}
