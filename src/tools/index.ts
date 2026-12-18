// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { mkdirSync } from 'node:fs';
import type { Config } from '../config.js';
import type { GuardrailPolicy } from '../agent/guardrails.js';
import { DEFAULT_POLICY } from '../agent/guardrails.js';
import { ToolRegistry } from './registry.js';
import { basicTools } from './basic.js';
import { httpTool } from './http.js';
import { fsTools } from './fs.js';
import { sqlTool } from './sql.js';
import { memoryTools } from './memory.js';
import { evmTools, type EvmConfig } from './evm.js';

/** Build a fully-populated tool registry from config. */
export function buildRegistry(cfg: Config, overrides: Partial<GuardrailPolicy> = {}): { registry: ToolRegistry; policy: GuardrailPolicy } {
  const policy: GuardrailPolicy = {
    ...DEFAULT_POLICY,
    requireApprovalFor: (cfg.requireApprovalFor.length ? cfg.requireApprovalFor : DEFAULT_POLICY.requireApprovalFor) as GuardrailPolicy['requireApprovalFor'],
    maxSteps: cfg.agentMaxSteps,
    tokenBudget: cfg.agentTokenBudget,
    allowPrivateNetwork: cfg.allowPrivateNetwork,
    fsRoot: cfg.fsSandbox,
    sqlReadOnly: true,
    ...overrides,
  };
  mkdirSync(policy.fsRoot, { recursive: true });

  const registry = new ToolRegistry();
  for (const t of basicTools) registry.register(t);
  registry.register(httpTool(policy));
  for (const t of fsTools(policy)) registry.register(t);
  registry.register(sqlTool(policy));
  for (const t of memoryTools) registry.register(t);

  const evmCfg: EvmConfig = {
    rpcUrl: cfg.evmRpcUrl,
    chainId: cfg.evmChainId,
    allowedChains: cfg.evmAllowedChains,
    allowWrite: cfg.evmAllowWrite,
  };
  for (const t of evmTools(evmCfg, policy)) registry.register(t);

  return { registry, policy };
}
