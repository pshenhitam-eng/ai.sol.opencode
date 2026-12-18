// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkFsPath, checkUrl, checkSql, checkRisk, checkToolAllowed,
  redactSecrets, findSecrets, DEFAULT_POLICY, GuardrailError,
  type GuardrailPolicy,
} from '../src/agent/guardrails.js';

const policy: GuardrailPolicy = { ...DEFAULT_POLICY, fsRoot: '/tmp/aisol-root' };

describe('guardrails', () => {
  it('keeps filesystem paths inside the sandbox root', () => {
    assert.equal(checkFsPath('/tmp/aisol-root', 'sub/file.txt'), '/tmp/aisol-root/sub/file.txt');
    assert.throws(() => checkFsPath('/tmp/aisol-root', '../escape'), GuardrailError);
    assert.throws(() => checkFsPath('/tmp/aisol-root', '/etc/passwd'), GuardrailError);
  });

  it('blocks SSRF targets by default', () => {
    for (const u of ['http://127.0.0.1:8080', 'http://localhost', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'http://u:p@example.com']) {
      assert.throws(() => checkUrl(u, policy), GuardrailError, u);
    }
    assert.equal(checkUrl('https://example.com/a', policy).hostname, 'example.com');
    assert.equal(checkUrl('http://127.0.0.1:8080', { ...policy, allowPrivateNetwork: true }).hostname, '127.0.0.1');
  });

  it('enforces the host allowlist', () => {
    const p = { ...policy, allowedHosts: ['example.com'] };
    assert.throws(() => checkUrl('https://other.test', p), GuardrailError);
    assert.equal(checkUrl('https://example.com', p).hostname, 'example.com');
  });

  it('keeps SQL read-only when configured', () => {
    assert.doesNotThrow(() => checkSql('SELECT * FROM tasks', true));
    assert.doesNotThrow(() => checkSql('WITH x AS (SELECT 1) SELECT * FROM x', true));
    assert.throws(() => checkSql('DROP TABLE tasks', true), GuardrailError);
    assert.throws(() => checkSql('SELECT 1; DELETE FROM tasks', true), GuardrailError);
    assert.doesNotThrow(() => checkSql('DELETE FROM tasks', false));
  });

  it('checks tool allow/deny lists and approval risk', () => {
    const p = { ...policy, allowedTools: ['safe_one'], deniedTools: ['bad_one'] };
    assert.doesNotThrow(() => checkToolAllowed('safe_one', p));
    assert.throws(() => checkToolAllowed('bad_one', p), GuardrailError);
    assert.throws(() => checkToolAllowed('other', p), GuardrailError);
    assert.deepEqual(checkRisk('financial', policy), { needsApproval: true });
    assert.deepEqual(checkRisk('read', policy), { needsApproval: false });
  });

  it('redacts secrets and reports their JSON paths', () => {
    assert.equal(redactSecrets('key sk-abcdefghijklmnopqrst'), 'key [REDACTED]');
    assert.equal(redactSecrets('Authorization: Bearer abc.def-123'), 'Authorization: [REDACTED]');
    assert.deepEqual(findSecrets({ a: { b: 'sk-abcdefghijklmnopqrst' } }), ['$.a.b']);
    assert.deepEqual(findSecrets({ ok: 'hello' }), []);
  });
});
