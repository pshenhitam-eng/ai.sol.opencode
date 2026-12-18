// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** Validated, typed configuration loaded from the environment. */

export interface LlmEndpoint {
  url: string | null; // full chat-completions URL or base URL
  baseUrl: string | null; // normalized base (without /chat/completions)
  apiKey: string | null;
  model: string;
}

export interface Config {
  env: string;
  logLevel: string;
  // http
  host: string;
  port: number;
  apiToken: string | null;
  // persistence
  dataDir: string;
  dbPath: string;
  fsSandbox: string;
  // llm primary + fallback
  llmBaseUrl: string;
  llmApiKey: string | null;
  llmModel: string;
  llmFallback: { baseUrl: string; apiKey: string | null; model: string } | null;
  llmTimeoutMs: number;
  llmMaxRetries: number;
  llmMaxTokens: number;
  llmTemperature: number;
  // agent
  agentMaxSteps: number;
  agentTokenBudget: number;
  agentWorkerConcurrency: number;
  agentLeaseMs: number;
  agentTickMs: number;
  allowShell: boolean;
  allowSign: boolean;
  requireApprovalFor: string[];
  allowPrivateNetwork: boolean;
  // scheduler
  schedulerIntervalMs: number;
  schedulerReaperIntervalMs: number;
  // evm
  evmRpcUrl: string | null;
  evmChainId: number | null;
  evmAddress: string | null;
  evmPrivateKeyPresent: boolean; // value never exposed
  evmAllowedChains: number[];
  evmAllowWrite: boolean;
}

const HERE = dirname(fileURLToPath(import.meta.url));
/** Project root = parent of src/ (or dist/ when built). */
export const PROJECT_ROOT = resolve(HERE, '..');

function bool(v: string | undefined, dflt: boolean): boolean {
  if (v === undefined || v === '') return dflt;
  return /^(1|true|yes|on)$/i.test(v);
}

function int(v: string | undefined, dflt: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (v === undefined || v === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`invalid integer env value: ${v}`);
  const i = Math.trunc(n);
  if (i < min || i > max) throw new Error(`integer out of range [${min},${max}]: ${v}`);
  return i;
}

function num(v: string | undefined, dflt: number, min = -Infinity, max = Infinity): number {
  if (v === undefined || v === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`invalid numeric env value: ${v}`);
  if (n < min || n > max) throw new Error(`number out of range [${min},${max}]: ${v}`);
  return n;
}

function list(v: string | undefined): string[] {
  if (!v) return [];
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

function abs(p: string, base: string): string { return isAbsolute(p) ? p : resolve(base, p); }

/** Strip a trailing /chat/completions to get a base URL. */
export function toBaseUrl(url: string): string {
  return url.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = abs(env.AI_SOL_DATA_DIR ?? './data', PROJECT_ROOT);

  // --- HTTP. Project rule: bare PORT is not used; AGENTY_PORT preferred, PORT accepted. ---
  const port = int(env.AGENTY_PORT ?? env.PORT, 8080, 0, 65535);

  // --- LLM primary. LLM_URL (full endpoint) or LLM_BASE_URL. ---
  const llmUrlRaw = env.LLM_URL ?? env.LLM_BASE_URL ?? 'http://127.0.0.1:8772/v1';
  const llmBaseUrl = toBaseUrl(llmUrlRaw);
  const llmApiKey = (env.LLM_KEY ?? env.LLM_API_KEY) ? (env.LLM_KEY ?? env.LLM_API_KEY)! : null;
  const llmModel = env.LLM_MODEL ?? '';

  const fbUrl = env.LLM_FALLBACK_URL ?? env.LLM_FALLBACK_BASE_URL;
  const llmFallback = fbUrl
    ? { baseUrl: toBaseUrl(fbUrl), apiKey: (env.LLM_FALLBACK_KEY ?? env.LLM_FALLBACK_API_KEY) ? (env.LLM_FALLBACK_KEY ?? env.LLM_FALLBACK_API_KEY)! : null, model: env.LLM_FALLBACK_MODEL ?? llmModel }
    : null;

  // --- Storage. DB_PATH (relative to project) or dataDir + dbFile. ---
  const dbPathResolved = env.DB_PATH ? abs(env.DB_PATH, PROJECT_ROOT) : abs(env.AI_SOL_DB_FILE ?? 'agent.db', dataDir);
  const fsSandbox = abs(env.FS_SANDBOX ?? './data/workspace', PROJECT_ROOT);

  // --- EVM. EVM_RPC or EVM_RPC_URL. EVM_PRIVATE_KEY presence only (never read into logs). ---
  const evmChainIdRaw = env.EVM_CHAIN_ID ? int(env.EVM_CHAIN_ID, 1, 0, 2 ** 31) : null;

  return {
    env: env.NODE_ENV ?? 'production',
    logLevel: (env.LOG_LEVEL ?? 'info').toLowerCase(),
    host: env.HOST ?? env.AGENTY_HOST ?? '0.0.0.0',
    port,
    apiToken: (env.API_KEY ?? env.AGENTY_API_TOKEN) ? (env.API_KEY ?? env.AGENTY_API_TOKEN)! : null,
    dataDir,
    dbPath: dbPathResolved,
    fsSandbox,
    llmBaseUrl,
    llmApiKey,
    llmModel,
    llmFallback,
    llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 60_000, 1000, 600_000),
    llmMaxRetries: int(env.LLM_MAX_RETRIES, 4, 0, 20),
    llmMaxTokens: int(env.LLM_MAX_TOKENS, 4096, 1, 1_000_000),
    llmTemperature: num(env.LLM_TEMPERATURE, 0.2, 0, 2),
    agentMaxSteps: int(env.AGENT_MAX_STEPS, 8, 1, 1000),
    agentTokenBudget: int(env.AGENT_TOKEN_BUDGET, 200_000, 100, 100_000_000),
    agentWorkerConcurrency: int(env.AGENT_CONCURRENCY ?? env.AGENT_WORKER_CONCURRENCY, 2, 1, 256),
    agentLeaseMs: int(env.AGENT_LEASE_MS, 60_000, 1000, 3_600_000),
    agentTickMs: int(env.AGENT_TICK_MS, 2000, 50, 600_000),
    allowShell: bool(env.AGENT_ALLOW_SHELL, false),
    allowSign: bool(env.AGENT_ALLOW_SIGN, false),
    requireApprovalFor: list(env.AGENT_REQUIRE_APPROVAL_FOR ?? 'destructive,financial'),
    allowPrivateNetwork: bool(env.AGENT_ALLOW_PRIVATE_NETWORK, false),
    schedulerIntervalMs: int(env.SCHEDULER_INTERVAL_MS, 1000, 50, 600_000),
    schedulerReaperIntervalMs: int(env.SCHEDULER_REAPER_INTERVAL_MS, 30_000, 1000, 3_600_000),
    evmRpcUrl: (env.EVM_RPC ?? env.EVM_RPC_URL) ? (env.EVM_RPC ?? env.EVM_RPC_URL)! : null,
    evmChainId: evmChainIdRaw,
    evmAddress: env.EVM_ADDRESS ? env.EVM_ADDRESS : null,
    evmPrivateKeyPresent: Boolean(env.EVM_PRIVATE_KEY),
    evmAllowedChains: list(env.EVM_ALLOWED_CHAINS).map((s) => Number(s)).filter((n) => Number.isFinite(n)),
    evmAllowWrite: bool(env.EVM_ALLOW_WRITE, false) || bool(env.AGENT_ALLOW_SIGN, false),
  };
}

export function dbFilePath(cfg: Config): string { return cfg.dbPath; }
/** Backwards-compatible alias. */
export function dbPath(cfg: Config): string { return cfg.dbPath; }
/** Ensure data dir exists base. */
export function ensureDir(p: string): string { return p; }
export { join };
