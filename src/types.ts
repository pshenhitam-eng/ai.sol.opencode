// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

/** Core domain types shared across the runtime. */

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

// ---------------------------------------------------------------- tasks ----

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'dead';

export interface Task {
  id: string;
  kind: string;
  payload: JsonObject;
  status: TaskStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  runAt: number; // epoch ms
  createdAt: number;
  updatedAt: number;
  leaseOwner: string | null;
  leaseExpiresAt: number | null;
  result: Json | null;
  error: string | null;
  idempotencyKey: string | null;
  parentId: string | null;
  tags: string[];
}

export interface EnqueueTaskInput {
  kind: string;
  payload?: JsonObject;
  priority?: number;
  maxAttempts?: number;
  runAt?: number;
  delayMs?: number;
  idempotencyKey?: string;
  parentId?: string;
  tags?: string[];
}

export type TaskEventType =
  | 'enqueued'
  | 'claimed'
  | 'started'
  | 'succeeded'
  | 'failed'
  | 'retry_scheduled'
  | 'cancelled'
  | 'reaped'
  | 'dead';

export interface TaskEvent {
  id: number;
  taskId: string;
  type: TaskEventType;
  at: number;
  data: Json;
}

// --------------------------------------------------------------- memory ----

export interface MemoryEntry {
  id: string;
  namespace: string;
  key: string;
  value: Json;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
}

// ----------------------------------------------------------------- llm -----

export type LlmRole = 'system' | 'user' | 'assistant' | 'tool';

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface LlmMessage {
  role: LlmRole;
  content: string | null;
  name?: string;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
}

export interface LlmToolSchema {
  name: string;
  description: string;
  parameters: JsonObject;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmChatRequest {
  messages: LlmMessage[];
  tools?: LlmToolSchema[];
  toolChoice?: 'auto' | 'none' | 'required';
  maxTokens?: number;
  temperature?: number;
  model?: string;
  signal?: AbortSignal;
}

export interface LlmChatResponse {
  message: LlmMessage;
  finishReason: string;
  usage: LlmUsage;
  model: string;
  raw: Json;
}

// -------------------------------------------------------------- audit ------

export interface AuditRecord {
  id: number;
  at: number;
  actor: string;
  action: string;
  resource: string;
  detail: Json;
  prevHash: string;
  hash: string;
}

// --------------------------------------------------------------- tools -----

export type RiskLevel =
  | 'safe' // pure computation, no side effects
  | 'read' // reads external state
  | 'write' // mutates state
  | 'destructive' // irreversible mutation
  | 'network' // outbound network
  | 'financial'; // moves value

export interface ToolContext {
  actor: string;
  taskId: string | null;
  signal: AbortSignal;
  /** Approval hook. Destructive/financial tools call this; must resolve true. */
  requestApproval: (reason: string, detail: Json) => Promise<boolean>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema (subset) for arguments. */
  parameters: JsonObject;
  risk: RiskLevel;
  timeoutMs?: number;
  handler: (args: JsonObject, ctx: ToolContext) => Promise<Json> | Json;
}

export interface ToolResult {
  ok: boolean;
  output: Json;
  error?: string;
  durationMs: number;
}

// --------------------------------------------------------------- agent -----

export interface AgentRunInput {
  goal: string;
  context?: string;
  taskId?: string;
  maxSteps?: number;
  tokenBudget?: number;
  actor?: string;
}

export interface AgentRunResult {
  status: 'succeeded' | 'failed' | 'cancelled' | 'max_steps' | 'budget_exceeded';
  answer: string;
  steps: number;
  usage: LlmUsage;
  transcript: LlmMessage[];
  error?: string;
}
