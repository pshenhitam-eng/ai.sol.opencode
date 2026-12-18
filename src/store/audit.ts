// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { createHash } from 'node:crypto';
import { getDb } from './db.js';
import type { AuditRecord, Json } from '../types.js';

/**
 * Append-only audit log with a hash chain (tamper evidence).
 * hash = sha256(prevHash || canonical(record)); verify with verifyAuditChain().
 */

const GENESIS = '0'.repeat(64);

function canonical(v: Json): string {
  // Stable JSON: sort object keys recursively.
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k] as Json)).join(',') + '}';
}

function sha256(s: string): string { return createHash('sha256').update(s).digest('hex'); }

interface AuditRow {
  id: number; at: number; actor: string; action: string; resource: string; detail: string; prev_hash: string; hash: string;
}

export function recordAudit(actor: string, action: string, resource: string, detail: Json = {}, at = Date.now()): AuditRecord {
  const db = getDb();
  const last = db.prepare('SELECT hash FROM audit ORDER BY id DESC LIMIT 1').get() as { hash: string } | undefined;
  const prevHash = last?.hash ?? GENESIS;
  const body = { at, actor, action, resource, detail: detail ?? null };
  const hash = sha256(prevHash + canonical(body));
  const r = db.prepare('INSERT INTO audit(at, actor, action, resource, detail, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .get(at, actor, action, resource, JSON.stringify(detail ?? null), prevHash, hash) as { id: number };
  return { id: r.id, at, actor, action, resource, detail: detail ?? null, prevHash, hash };
}

export function listAudit(opts: { limit?: number; offset?: number; actor?: string; action?: string } = {}): AuditRecord[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (opts.actor) { clauses.push('actor = ?'); params.push(opts.actor); }
  if (opts.action) { clauses.push('action = ?'); params.push(opts.action); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000);
  const offset = Math.max(opts.offset ?? 0, 0);
  const rows = getDb().prepare(`SELECT * FROM audit ${where} ORDER BY id ASC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as unknown as AuditRow[];
  return rows.map((r) => ({ id: r.id, at: r.at, actor: r.actor, action: r.action, resource: r.resource, detail: JSON.parse(r.detail) as Json, prevHash: r.prev_hash, hash: r.hash }));
}

/** Re-walk the chain; returns {ok, brokenAt} where brokenAt is the first bad id. */
export function verifyAuditChain(): { ok: boolean; brokenAt: number | null; count: number } {
  const rows = getDb().prepare('SELECT * FROM audit ORDER BY id ASC').all() as unknown as AuditRow[];
  let prev = GENESIS;
  for (const r of rows) {
    const body = { at: r.at, actor: r.actor, action: r.action, resource: r.resource, detail: JSON.parse(r.detail) as Json };
    const expect = sha256(prev + canonical(body));
    if (r.prev_hash !== prev || r.hash !== expect) return { ok: false, brokenAt: r.id, count: rows.length };
    prev = r.hash;
  }
  return { ok: true, brokenAt: null, count: rows.length };
}
