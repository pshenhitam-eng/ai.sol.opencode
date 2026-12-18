// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { checkUrl, type GuardrailPolicy } from '../agent/guardrails.js';
import type { Json, ToolDefinition } from '../types.js';

/** Outbound HTTP with SSRF guard, method allowlist, size caps, timeout. */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALL_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']);
const BLOCKED_HEADERS = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'authorization', 'cookie', 'set-cookie']);
const MAX_BYTES = 2_000_000;

export function httpTool(policy: GuardrailPolicy): ToolDefinition {
  return {
    name: 'http_request',
    description:
      'Make an outbound HTTP request. SSRF-protected (no private/loopback hosts unless explicitly allowed). Returns status, headers, body (truncated). ' +
      'Write methods require approval. Authorization/cookie headers are not forwarded.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        method: { type: 'string', enum: [...ALL_METHODS] },
        headers: { type: 'object', additionalProperties: { type: 'string' } },
        body: { type: 'string' },
        timeoutMs: { type: 'integer', minimum: 100, maximum: 120000 },
      },
      required: ['url'],
      additionalProperties: false,
    },
    risk: 'network',
    timeoutMs: 125_000,
    handler: async (args, ctx) => {
      const method = String(args.method ?? 'GET').toUpperCase();
      if (!ALL_METHODS.has(method)) throw new Error(`method not allowed: ${method}`);
      const url = checkUrl(String(args.url), policy);

      const isWrite = !SAFE_METHODS.has(method);
      if (isWrite) {
        const ok = await ctx.requestApproval(`http ${method} ${url.origin}${url.pathname}`, { method, url: url.href });
        if (!ok) throw new Error('approval denied for write request');
      }

      const headers: Record<string, string> = {};
      const inHeaders = (args.headers ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(inHeaders)) {
        if (BLOCKED_HEADERS.has(k.toLowerCase())) continue; // never forward secrets/hop-by-hop
        headers[k] = String(v);
      }

      const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : 30_000;
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)]);

      const res = await fetch(url, {
        method,
        headers,
        body: isWrite && args.body !== undefined ? String(args.body) : undefined,
        signal,
        redirect: 'manual', // don't follow redirects into private networks
      });

      // Re-check redirect target for SSRF.
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        const target = new URL(location, url);
        checkUrl(target.href, policy);
      }

      const buf = Buffer.from(await res.arrayBuffer());
      const truncated = buf.length > MAX_BYTES;
      const text = buf.subarray(0, MAX_BYTES).toString('utf8');

      const outHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => { if (!/set-cookie/i.test(k)) outHeaders[k] = v; });

      return {
        status: res.status,
        statusText: res.statusText,
        headers: outHeaders,
        body: text,
        bytes: buf.length,
        truncated,
        redirectLocation: location ?? null,
      } satisfies Record<string, Json>;
    },
  };
}
