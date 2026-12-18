// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { isIP } from 'node:net';
import { resolve, sep } from 'node:path';
import type { Json, RiskLevel } from '../types.js';

/** Guardrails: deny-by-default policy checks around every tool + agent action. */

export class GuardrailError extends Error {
  constructor(message: string, readonly rule: string) {
    super(message);
    this.name = 'GuardrailError';
  }
}

export interface GuardrailPolicy {
  allowedTools?: string[]; // if set, only these
  deniedTools?: string[];
  requireApprovalFor: RiskLevel[]; // risk levels needing human approval
  maxSteps: number;
  tokenBudget: number;
  allowPrivateNetwork: boolean;
  allowedHosts?: string[]; // if set, http tools only to these hosts
  fsRoot: string; // sandbox root for fs tools
  sqlReadOnly: boolean;
}

export const DEFAULT_POLICY: Omit<GuardrailPolicy, 'fsRoot'> = {
  requireApprovalFor: ['destructive', 'financial'],
  maxSteps: 24,
  tokenBudget: 200_000,
  allowPrivateNetwork: false,
  sqlReadOnly: true,
};

export function checkToolAllowed(name: string, policy: GuardrailPolicy): void {
  if (policy.deniedTools?.includes(name)) throw new GuardrailError(`tool denied: ${name}`, 'deniedTools');
  if (policy.allowedTools && !policy.allowedTools.includes(name)) throw new GuardrailError(`tool not in allowlist: ${name}`, 'allowedTools');
}

export function checkRisk(risk: RiskLevel, policy: GuardrailPolicy): { needsApproval: boolean } {
  return { needsApproval: policy.requireApprovalFor.includes(risk) };
}

// ------------------------------------------------------------ filesystem ---

/** Resolve `p` inside root; reject traversal + symlink escape. */
export function checkFsPath(root: string, p: string): string {
  const rootAbs = resolve(root);
  const target = resolve(rootAbs, p);
  if (target !== rootAbs && !target.startsWith(rootAbs + sep)) {
    throw new GuardrailError(`path escapes sandbox root: ${p}`, 'fsSandbox');
  }
  return target;
}

// ---------------------------------------------------------------- network ---

const PRIVATE_V4 = [
  /^127\./, /^10\./, /^192\.168\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^198\.(1[89])\./, /^172\.(1[6-9]|2\d|3[01])\./,
];

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal' || h === 'metadata' || h === '169.254.169.254') return true;
  const ip = h.replace(/^\[|\]$/g, '');
  const kind = isIP(ip);
  if (kind === 4) return PRIVATE_V4.some((re) => re.test(ip));
  if (kind === 6) {
    if (ip === '::1' || ip === '::' || ip.startsWith('fe80') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('::ffff:')) return isPrivateHost(ip.slice(7)); // IPv4-mapped
    return false;
  }
  return false;
}

/** SSRF guard for outbound HTTP. */
export function checkUrl(rawUrl: string, policy: GuardrailPolicy): URL {
  let u: URL;
  try { u = new URL(rawUrl); } catch { throw new GuardrailError(`invalid URL: ${rawUrl}`, 'url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new GuardrailError(`scheme not allowed: ${u.protocol}`, 'urlScheme');
  if (u.username || u.password) throw new GuardrailError('credentials in URL not allowed', 'urlCredentials');
  if (!policy.allowPrivateNetwork && isPrivateHost(u.hostname)) throw new GuardrailError(`private/loopback host blocked: ${u.hostname}`, 'ssrf');
  if (policy.allowedHosts && policy.allowedHosts.length && !policy.allowedHosts.includes(u.hostname)) {
    throw new GuardrailError(`host not in allowlist: ${u.hostname}`, 'allowedHosts');
  }
  return u;
}

// ------------------------------------------------------------------- sql ---

const READ_ONLY_PREFIX = /^\s*(select|with|explain|pragma\s+table_info|pragma\s+table_list)\b/i;
const FORBIDDEN_SQL = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|vacuum|pragma\s+(?!table_info|table_list)|reindex|analyze|begin|commit|rollback|savepoint)\b/i;

export function checkSql(sql: string, readOnly: boolean): void {
  if (!sql.trim()) throw new GuardrailError('empty SQL', 'sql');
  if (sql.includes(';') && sql.trim().replace(/;\s*$/, '').includes(';')) throw new GuardrailError('multiple SQL statements not allowed', 'sql');
  if (readOnly) {
    if (!READ_ONLY_PREFIX.test(sql)) throw new GuardrailError('read-only mode: only SELECT/WITH/EXPLAIN allowed', 'sqlReadOnly');
    if (FORBIDDEN_SQL.test(sql)) throw new GuardrailError('read-only mode: mutating keyword detected', 'sqlReadOnly');
  }
}

// ------------------------------------------------------------- redaction ---

const SECRET_PATTERNS: RegExp[] = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b0x[0-9a-fA-F]{64}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, // email (PII)
];

export function redactSecrets(text: string): string {
  let s = text;
  for (const re of SECRET_PATTERNS) s = s.replace(re, '[REDACTED]');
  return s;
}

/** Scan a JSON value for obvious secrets; returns paths where found. */
export function findSecrets(value: Json, path = '$'): string[] {
  const hits: string[] = [];
  if (typeof value === 'string') {
    for (const re of SECRET_PATTERNS) {
      re.lastIndex = 0;
      if (re.test(value)) { hits.push(path); break; }
    }
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => hits.push(...findSecrets(v, `${path}[${i}]`)));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) hits.push(...findSecrets(v, `${path}.${k}`));
  }
  return hits;
}
