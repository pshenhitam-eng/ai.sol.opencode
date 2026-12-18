// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig, toBaseUrl, dbPath, PROJECT_ROOT } from '../src/config.js';

describe('configuration', () => {
  it('applies safe defaults', () => {
    const cfg = loadConfig({});
    assert.equal(cfg.port, 8080);
    assert.equal(cfg.host, '0.0.0.0');
    assert.equal(cfg.llmBaseUrl, 'http://127.0.0.1:8772/v1');
    assert.equal(cfg.apiToken, null);
    assert.equal(cfg.allowShell, false);
    assert.equal(cfg.allowSign, false);
    assert.equal(cfg.evmAllowWrite, false);
    assert.equal(dbPath(cfg), cfg.dbPath);
    assert.ok(cfg.dbPath.startsWith(PROJECT_ROOT));
  });

  it('prefers AGENTY_PORT and normalizes the LLM endpoint', () => {
    const cfg = loadConfig({
      PORT: '9999',
      AGENTY_PORT: '1234',
      LLM_URL: 'https://api.example.com/v1/chat/completions',
      LLM_KEY: 'k',
      LLM_MODEL: 'm',
    });
    assert.equal(cfg.port, 1234);
    assert.equal(cfg.llmBaseUrl, 'https://api.example.com/v1');
    assert.equal(cfg.llmApiKey, 'k');
    assert.equal(cfg.llmModel, 'm');
    assert.equal(toBaseUrl('https://x/v1///'), 'https://x/v1');
  });

  it('reads fallback, booleans and EVM key presence', () => {
    const cfg = loadConfig({
      LLM_FALLBACK_URL: 'https://fb.test/v1/chat/completions',
      LLM_FALLBACK_MODEL: 'fb-model',
      AGENT_ALLOW_SHELL: 'yes',
      EVM_ALLOW_WRITE: '1',
      EVM_PRIVATE_KEY: 'secret',
      EVM_ALLOWED_CHAINS: '1,137',
    });
    assert.deepEqual(cfg.llmFallback, { baseUrl: 'https://fb.test/v1', apiKey: null, model: 'fb-model' });
    assert.equal(cfg.allowShell, true);
    assert.equal(cfg.evmAllowWrite, true);
    assert.equal(cfg.evmPrivateKeyPresent, true);
    assert.deepEqual(cfg.evmAllowedChains, [1, 137]);
  });

  it('rejects invalid numeric values', () => {
    assert.throws(() => loadConfig({ AGENTY_PORT: 'abc' }));
    assert.throws(() => loadConfig({ AGENTY_PORT: '70000' }));
    assert.throws(() => loadConfig({ LLM_TEMPERATURE: '9' }));
  });
});
