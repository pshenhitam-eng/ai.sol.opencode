// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { forget, listMemory, recall, remember, searchMemory } from '../store/memory.js';
import type { Json, ToolDefinition } from '../types.js';

/** Long-term memory tools backed by the SQLite memory store. */

export const memoryTools: ToolDefinition[] = [
  {
    name: 'memory_remember',
    description: 'Store a value in long-term memory under a namespace+key. Optional tags and TTL. Upserts.',
    parameters: {
      type: 'object',
      properties: {
        namespace: { type: 'string' }, key: { type: 'string' }, value: {},
        tags: { type: 'array', items: { type: 'string' } }, ttlMs: { type: 'integer', minimum: 1 },
      },
      required: ['namespace', 'key', 'value'],
      additionalProperties: false,
    },
    risk: 'write',
    handler: (args) => remember(
      String(args.namespace), String(args.key), (args.value ?? null) as Json,
      { tags: Array.isArray(args.tags) ? (args.tags as string[]) : [], ttlMs: typeof args.ttlMs === 'number' ? args.ttlMs : undefined },
    ) as unknown as Json,
  },
  {
    name: 'memory_recall',
    description: 'Recall a memory entry by namespace+key.',
    parameters: { type: 'object', properties: { namespace: { type: 'string' }, key: { type: 'string' } }, required: ['namespace', 'key'], additionalProperties: false },
    risk: 'read',
    handler: (args) => recall(String(args.namespace), String(args.key)) as unknown as Json,
  },
  {
    name: 'memory_search',
    description: 'Search memory in a namespace by substring across key+value.',
    parameters: { type: 'object', properties: { namespace: { type: 'string' }, query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, required: ['namespace', 'query'], additionalProperties: false },
    risk: 'read',
    handler: (args) => searchMemory(String(args.namespace), String(args.query), typeof args.limit === 'number' ? args.limit : 20) as unknown as Json,
  },
  {
    name: 'memory_list',
    description: 'List recent memory entries in a namespace.',
    parameters: { type: 'object', properties: { namespace: { type: 'string' }, tag: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, required: ['namespace'], additionalProperties: false },
    risk: 'read',
    handler: (args) => listMemory(String(args.namespace), { tag: args.tag ? String(args.tag) : undefined, limit: typeof args.limit === 'number' ? args.limit : 50 }) as unknown as Json,
  },
  {
    name: 'memory_forget',
    description: 'Delete a memory entry.',
    parameters: { type: 'object', properties: { namespace: { type: 'string' }, key: { type: 'string' } }, required: ['namespace', 'key'], additionalProperties: false },
    risk: 'destructive',
    handler: (args) => ({ deleted: forget(String(args.namespace), String(args.key)) }),
  },
];
