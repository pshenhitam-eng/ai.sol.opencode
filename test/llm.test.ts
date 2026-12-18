// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LlmClient, isRetryableFailure, LlmError, type LlmClientConfig } from '../src/llm/client.js';
import type { LlmChatRequest } from '../src/types.js';

const req: LlmChatRequest = {
  messages: [{ role: 'user', content: 'hello' }],
  maxTokens: 16,
  temperature: 0,
};

function okResponse(): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

function errorResponse(status: number): Response {
  return new Response(JSON.stringify({ error: { message: 'nope' } }), { status });
}

function client(fetchImpl: typeof fetch, overrides: Partial<LlmClientConfig> = {}): LlmClient {
  return new LlmClient({
    baseUrl: 'http://primary.test/v1',
    apiKey: null,
    model: 'test-model',
    timeoutMs: 2000,
    maxRetries: 0,
    maxTokens: 16,
    temperature: 0,
    fallback: { baseUrl: 'http://fallback.test/v1', apiKey: null, model: 'fallback-model' },
    fetchImpl,
    ...overrides,
  });
}

describe('LlmClient fallback', () => {
  it('uses fallback on a transient 503 from the primary', async () => {
    const seen: string[] = [];
    const c = client(async (input) => {
      const url = String(input);
      seen.push(url);
      return url.startsWith('http://primary.test') ? errorResponse(503) : okResponse();
    });
    const res = await c.chat(req);
    assert.equal(res.message.content, 'ok');
    assert.equal(res.model, 'fallback-model');
    assert.deepEqual(seen, ['http://primary.test/v1/chat/completions', 'http://fallback.test/v1/chat/completions']);
  });

  it('does not fall back on an auth error (401)', async () => {
    const seen: string[] = [];
    const c = client(async (input) => { seen.push(String(input)); return errorResponse(401); });
    await assert.rejects(() => c.chat(req), (e: unknown) => e instanceof LlmError && e.status === 401);
    assert.equal(seen.length, 1);
  });

  it('does not issue a fallback request after caller abort', async () => {
    const seen: string[] = [];
    const c = client(async (input) => { seen.push(String(input)); return okResponse(); });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() => c.chat({ ...req, signal: controller.signal }));
    assert.equal(seen.length, 0);
  });

  it('falls back on a network TypeError', async () => {
    const seen: string[] = [];
    const c = client(async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.startsWith('http://primary.test')) throw new TypeError('fetch failed');
      return okResponse();
    });
    assert.equal((await c.chat(req)).message.content, 'ok');
    assert.equal(seen.length, 2);
  });

  it('retries the primary before considering fallback', async () => {
    const seen: string[] = [];
    const c = client(async (input) => {
      const url = String(input);
      seen.push(url);
      return url.startsWith('http://primary.test') ? errorResponse(503) : okResponse();
    }, { maxRetries: 1 });
    assert.equal((await c.chat(req)).message.content, 'ok');
    assert.equal(seen.filter((u) => u.includes('primary.test')).length, 2);
    assert.equal(seen.filter((u) => u.includes('fallback.test')).length, 1);
  });

  it('classifies errors correctly', () => {
    assert.equal(isRetryableFailure(new LlmError('busy', 503, true)), true);
    assert.equal(isRetryableFailure(new LlmError('unauthorized', 401, false)), false);
    assert.equal(isRetryableFailure(new TypeError('network')), true);
    assert.equal(isRetryableFailure(new Error('bug')), false);
    assert.equal(isRetryableFailure(new LlmError('aborted')), false);
  });
});
