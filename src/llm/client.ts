// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { metrics } from '../metrics.js';
import { log } from '../logger.js';
import type { Json, JsonObject, LlmChatRequest, LlmChatResponse, LlmMessage, LlmToolCall, LlmUsage } from '../types.js';

/** OpenAI-compatible chat-completions client. Zero deps. Retries + timeout + usage. */

export interface LlmClientConfig {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  maxTokens: number;
  temperature: number;
  /** Fallback endpoint used if the primary exhausts retries / errors. */
  fallback?: { baseUrl: string; apiKey: string | null; model: string } | null;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export class LlmError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) {
    super(message);
    this.name = 'LlmError';
  }
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new LlmError('aborted', undefined, false)); return; }
    const onAbort = () => { clearTimeout(t); reject(new LlmError('aborted', undefined, false)); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Only transient failures qualify for the fallback endpoint. */
export function isRetryableFailure(err: unknown): boolean {
  if (err instanceof LlmError) return err.retryable;
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError' || err.name === 'TypeError');
}

interface RawChoice {
  message?: { role?: string; content?: string | null; tool_calls?: Array<{ id?: string; type?: string; function?: { name?: string; arguments?: string } }> };
  finish_reason?: string;
}
interface RawResponse {
  choices?: RawChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  model?: string;
  error?: { message?: string; type?: string };
}

function parseToolCalls(raw: RawChoice['message']): LlmToolCall[] | undefined {
  const tcs = raw?.tool_calls;
  if (!tcs || tcs.length === 0) return undefined;
  return tcs.map((t, i) => ({
    id: t.id ?? `call_${i}`,
    type: 'function' as const,
    function: { name: t.function?.name ?? '', arguments: t.function?.arguments ?? '{}' },
  }));
}

function toWireMessage(m: LlmMessage): JsonObject {
  const out: JsonObject = { role: m.role, content: m.content ?? '' };
  if (m.name) out.name = m.name;
  if (m.toolCallId) out.tool_call_id = m.toolCallId;
  if (m.toolCalls && m.toolCalls.length) {
    out.tool_calls = m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.function.name, arguments: t.function.arguments } }));
  }
  return out;
}

export class LlmClient {
  constructor(private readonly cfg: LlmClientConfig) {}

  get model(): string { return this.cfg.model; }

  async chat(req: LlmChatRequest): Promise<LlmChatResponse> {
    try {
      return await this.chatOnce(this.cfg, req);
    } catch (err) {
      // Fallback is for transient outages only: never hide auth/config errors,
      // and never issue a new request after the caller aborted.
      const fb = this.cfg.fallback;
      if (!fb || req.signal?.aborted || !isRetryableFailure(err)) throw err;
      metrics.inc('agent_llm_fallback_total', { model: fb.model });
      return await this.chatOnce({ ...this.cfg, baseUrl: fb.baseUrl, apiKey: fb.apiKey, model: fb.model }, req);
    }
  }

  private async chatOnce(cfg: LlmClientConfig, req: LlmChatRequest): Promise<LlmChatResponse> {
    if (!cfg.model && !req.model) throw new LlmError('no LLM model configured (set LLM_MODEL)');
    const url = `${cfg.baseUrl}/chat/completions`;
    const body: JsonObject = {
      model: req.model ?? cfg.model,
      messages: req.messages.map(toWireMessage),
      max_tokens: req.maxTokens ?? cfg.maxTokens,
      temperature: req.temperature ?? cfg.temperature,
      stream: false,
    };
    if (req.tools && req.tools.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      body.tool_choice = req.toolChoice ?? 'auto';
    }

    const fetchImpl = cfg.fetchImpl ?? fetch;
    const maxRetries = cfg.maxRetries;
    let lastErr: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (req.signal?.aborted) throw new LlmError('aborted');
      const timeout = AbortSignal.timeout(cfg.timeoutMs);
      const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
      try {
        metrics.inc('agent_llm_requests_total', { model: String(body.model) });
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal,
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const retryable = RETRYABLE_STATUS.has(res.status);
          const err = new LlmError(`LLM HTTP ${res.status}: ${text.slice(0, 500)}`, res.status, retryable);
          if (retryable && attempt < maxRetries) { lastErr = err; await sleep(backoff(attempt), req.signal); continue; }
          throw err;
        }

        const raw = (await res.json()) as RawResponse;
        if (raw.error) throw new LlmError(`LLM error: ${raw.error.message ?? raw.error.type ?? 'unknown'}`);
        const choice = raw.choices?.[0];
        const usage: LlmUsage = {
          promptTokens: raw.usage?.prompt_tokens ?? 0,
          completionTokens: raw.usage?.completion_tokens ?? 0,
          totalTokens: raw.usage?.total_tokens ?? 0,
        };
        metrics.inc('agent_llm_tokens_total', { kind: 'prompt' }, usage.promptTokens);
        metrics.inc('agent_llm_tokens_total', { kind: 'completion' }, usage.completionTokens);

        const message: LlmMessage = {
          role: 'assistant',
          content: choice?.message?.content ?? null,
        };
        const toolCalls = parseToolCalls(choice?.message);
        if (toolCalls) message.toolCalls = toolCalls;

        return {
          message,
          finishReason: choice?.finish_reason ?? 'stop',
          usage,
          model: raw.model ?? String(body.model),
          raw: raw as unknown as Json,
        };
      } catch (err) {
        lastErr = err;
        const retryable = isRetryableFailure(err);
        if (req.signal?.aborted) throw new LlmError('aborted');
        if (retryable && attempt < maxRetries) { await sleep(backoff(attempt), req.signal); continue; }
        // Preserve transience when wrapping so chat() can still use the fallback.
        throw err instanceof LlmError
          ? err
          : new LlmError(`LLM request failed: ${err instanceof Error ? err.message : String(err)}`, undefined, retryable);
      }
    }
    throw lastErr instanceof Error ? lastErr : new LlmError('LLM request failed');
  }
}

function backoff(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

export function parseToolArguments(argsJson: string): JsonObject {
  try {
    const v = JSON.parse(argsJson || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonObject) : {};
  } catch {
    log.warn('failed to parse tool arguments JSON', { argsJson });
    return {};
  }
}
