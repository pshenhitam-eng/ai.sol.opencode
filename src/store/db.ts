// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/** SQLite persistence (better-sqlite3, WAL, foreign keys, busy timeout). */

const MIGRATIONS: string[] = [
  // v1: core schema
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    priority INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    run_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    lease_owner TEXT,
    lease_expires_at INTEGER,
    result TEXT,
    error TEXT,
    idempotency_key TEXT UNIQUE,
    parent_id TEXT,
    tags TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_claim ON tasks(status, run_at, priority DESC, created_at);
  CREATE INDEX IF NOT EXISTS idx_tasks_lease ON tasks(status, lease_expires_at);
  CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);

  CREATE TABLE IF NOT EXISTS task_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    type TEXT NOT NULL,
    at INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX IF NOT EXISTS idx_task_events_task ON task_events(task_id, id);

  CREATE TABLE IF NOT EXISTS memory (
    id TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    expires_at INTEGER,
    UNIQUE(namespace, key)
  );
  CREATE INDEX IF NOT EXISTS idx_memory_ns ON memory(namespace, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_memory_exp ON memory(expires_at);

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    at INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'system',
    data TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX IF NOT EXISTS idx_events_type ON events(type, id);
  CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);

  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '{}',
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at);

  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
];

let singleton: Database.Database | null = null;

export function openDb(path: string): Database.Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);');
  const row = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get() as { v: number };
  for (let v = row.v; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v]!;
    const apply = db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(v + 1, Date.now());
    });
    apply();
  }
}

export function initDb(path: string): Database.Database {
  singleton = openDb(path);
  return singleton;
}

export function getDb(): Database.Database {
  if (!singleton) throw new Error('database not initialised: call initDb() first');
  return singleton;
}

/** Run fn inside a transaction; rolls back on throw. */
export type Db = Database.Database;
export function tx<T>(db: Database.Database, fn: () => T): T {
  const run = db.transaction(fn);
  return run() as T;
}

export function closeDb(): void {
  singleton?.close();
  singleton = null;
}
