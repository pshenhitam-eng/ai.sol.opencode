// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { initDb, closeDb, getDb } from '../src/store/db.js';
import { recordAudit, verifyAuditChain } from '../src/store/audit.js';
import { remember, recall, forget, listMemory } from '../src/store/memory.js';
import { enqueueTask, getTask, listTasks, taskEvents } from '../src/store/tasks.js';

describe('SQLite store', () => {
  before(() => { initDb(':memory:'); });
  after(() => { closeDb(); });

  it('writes a verifiable audit hash chain', () => {
    const first = recordAudit('tester', 'test.action', 'thing', { a: 1 }, 1000);
    const second = recordAudit('tester', 'test.action', 'thing', { a: 2 }, 1001);
    assert.equal(second.prevHash, first.hash);
    assert.deepEqual(verifyAuditChain(), { ok: true, brokenAt: null, count: 2 });
  });

  it('stores, updates and expires memory entries', () => {
    remember('ns', 'key', { v: 1 }, { tags: ['t'] }, 1000);
    assert.deepEqual(recall('ns', 'key', 1000)?.value, { v: 1 });
    remember('ns', 'key', { v: 2 }, {}, 1001);
    assert.deepEqual(recall('ns', 'key', 1001)?.value, { v: 2 });
    assert.equal(listMemory('ns', { tag: 't' }, 1001).length, 0); // tags replaced on update
    remember('ns', 'ttl', 'x', { ttlMs: 100 }, 1000);
    assert.equal(recall('ns', 'ttl', 1200), null);
    assert.equal(forget('ns', 'key'), true);
    assert.equal(forget('ns', 'key'), false);
  });

  it('enqueues tasks with idempotency and emits events', () => {
    const a = enqueueTask({ kind: 'agent.run', payload: { goal: 'hi' }, idempotencyKey: 'idem-1' }, 1000);
    const b = enqueueTask({ kind: 'agent.run', payload: { goal: 'hi' }, idempotencyKey: 'idem-1' }, 1001);
    assert.equal(a.id, b.id);
    assert.equal(listTasks({ kind: 'agent.run' }).length, 1);
    assert.deepEqual(getTask(a.id)?.payload, { goal: 'hi' });
    assert.ok(taskEvents(a.id).some((e) => e.type === 'enqueued'));
  });

  it('detects a tampered audit record', () => {
    getDb().prepare('UPDATE audit SET detail = ? WHERE id = 1').run('{"a":99}');
    const result = verifyAuditChain();
    assert.equal(result.ok, false);
    assert.equal(result.brokenAt, 1);
  });
});
