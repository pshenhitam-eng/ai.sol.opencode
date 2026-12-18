// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

/** Structured JSON logger with secret redaction. No external deps. */

type Level = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

const ORDER: Record<Level, number> = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 };

const SECRET_KEY = /(key|token|secret|password|passwd|authorization|credential|private|apikey|api_key|bearer)/i;

// Never let secrets reach logs, even accidentally.
const SECRET_VALUE = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, // API keys
  /\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi, // bearer headers
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, // PEM keys
  /\b0x[0-9a-fA-F]{64}\b/g, // 32-byte hex (e.g. EVM private keys)
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, // JWTs
];

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth]';
  if (typeof value === 'string') {
    let s = value;
    for (const re of SECRET_VALUE) s = s.replace(re, '[REDACTED]');
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

let currentLevel: Level = 'info';
const base: Record<string, unknown> = {};

export function setLogLevel(level: string): void {
  currentLevel = (ORDER as Record<string, number>)[level] !== undefined ? (level as Level) : 'info';
}

function emit(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[currentLevel]) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...base,
    ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
  });
  const stream = level === 'error' || level === 'fatal' ? process.stderr : process.stdout;
  stream.write(line + '\n');
}

export interface Logger {
  trace(msg: string, fields?: Record<string, unknown>): void;
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  fatal(msg: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  const withBase = (fields?: Record<string, unknown>) => ({ ...bindings, ...fields });
  return {
    trace: (m, f) => emit('trace', m, withBase(f)),
    debug: (m, f) => emit('debug', m, withBase(f)),
    info: (m, f) => emit('info', m, withBase(f)),
    warn: (m, f) => emit('warn', m, withBase(f)),
    error: (m, f) => emit('error', m, withBase(f)),
    fatal: (m, f) => emit('fatal', m, withBase(f)),
    child: (extra) => createLogger({ ...bindings, ...extra }),
  };
}

export const log = createLogger();
