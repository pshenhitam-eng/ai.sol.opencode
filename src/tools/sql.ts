// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { getDb } from '../store/db.js';
import { checkSql, type GuardrailPolicy } from '../agent/guardrails.js';
import type { Json, ToolDefinition } from '../types.js';

/** Read-only SQL tool over the internal store. Read-only enforced. */

const MAX_ROWS = 1000;

export function sqlTool(policy: GuardrailPolicy): ToolDefinition {
  return {
    name: 'sql_query',
    description:
      'Run a read-only SQL query (SELECT/WITH/EXPLAIN) against the internal SQLite store. Returns up to 1000 rows. ' +
      'Multiple statements and mutating keywords are rejected.',
    parameters: { type: 'object', properties: { sql: { type: 'string' }, params: { type: 'array' } }, required: ['sql'], additionalProperties: false },
    risk: 'read',
    handler: (args) => {
      const sql = String(args.sql);
      checkSql(sql, policy.sqlReadOnly);
      const params = Array.isArray(args.params) ? (args.params as unknown[]).map((p) => (p === null || typeof p === 'number' || typeof p === 'string' || typeof p === 'bigint' ? p : JSON.stringify(p))) : [];
      const stmt = getDb().prepare(sql);
      const rows = stmt.all(...(params as never[])) as unknown[];
      const truncated = rows.length > MAX_ROWS;
      return { rows: (truncated ? rows.slice(0, MAX_ROWS) : rows) as Json, rowCount: rows.length, truncated };
    },
  };
}
