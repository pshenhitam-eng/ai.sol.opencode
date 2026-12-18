// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { metrics } from '../metrics.js';
import { recordAudit } from '../store/audit.js';
import { checkRisk, checkToolAllowed, type GuardrailPolicy } from '../agent/guardrails.js';
import type { Json, JsonObject, LlmToolSchema, ToolContext, ToolDefinition, ToolResult } from '../types.js';

/** Tool registry: validation, timeout, audit, metrics, guardrails. */

export class ToolError extends Error {
  constructor(message: string) { super(message); this.name = 'ToolError'; }
}

// ---- minimal JSON-schema (subset) validation ------------------------------

function typeOf(v: Json): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number' && Number.isInteger(v)) return 'integer';
  return typeof v;
}

export function validateSchema(schema: JsonObject, value: Json, path = '$'): string[] {
  const errors: string[] = [];
  const t = schema.type as string | string[] | undefined;
  if (t) {
    const types = Array.isArray(t) ? t : [t];
    const actual = typeOf(value);
    const ok = types.some((want) =>
      want === actual ||
      (want === 'number' && actual === 'integer') ||
      (want === 'integer' && actual === 'integer') ||
      (want === 'string' && actual === 'string'),
    );
    if (!ok) { errors.push(`${path}: expected ${types.join('|')}, got ${actual}`); return errors; }
  }
  if (schema.enum && Array.isArray(schema.enum)) {
    if (!schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) errors.push(`${path}: not in enum`);
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) errors.push(`${path}: too short`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) errors.push(`${path}: too long`);
    if (typeof schema.pattern === 'string' && !(new RegExp(schema.pattern).test(value))) errors.push(`${path}: pattern mismatch`);
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path}: < minimum`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${path}: > maximum`);
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    value.forEach((v, i) => errors.push(...validateSchema(schema.items as JsonObject, v, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as JsonObject;
    const props = (schema.properties ?? {}) as Record<string, JsonObject>;
    const required = (schema.required ?? []) as string[];
    for (const r of required) if (!(r in obj)) errors.push(`${path}.${r}: required`);
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) errors.push(...validateSchema(props[k], v, `${path}.${k}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${k}: additional property not allowed`);
    }
  }
  return errors;
}

// ---- registry -------------------------------------------------------------

export interface ExecuteOptions {
  policy: GuardrailPolicy;
  ctx: ToolContext;
}

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) throw new ToolError(`tool already registered: ${tool.name}`);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name)) throw new ToolError(`invalid tool name: ${tool.name}`);
    this.tools.set(tool.name, tool);
  }

  has(name: string): boolean { return this.tools.has(name); }
  get(name: string): ToolDefinition | undefined { return this.tools.get(name); }
  list(): ToolDefinition[] { return [...this.tools.values()]; }

  schemas(): LlmToolSchema[] {
    return this.list().map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  }

  async execute(name: string, args: JsonObject, opts: ExecuteOptions): Promise<ToolResult> {
    const start = performance.now();
    const tool = this.tools.get(name);
    const fail = (error: string): ToolResult => {
      metrics.inc('agent_tool_calls_total', { tool: name, ok: 'false' });
      return { ok: false, output: null, error, durationMs: performance.now() - start };
    };

    if (!tool) return fail(`unknown tool: ${name}`);
    try { checkToolAllowed(name, opts.policy); } catch (e) { return fail(msg(e)); }

    const validationErrors = validateSchema(tool.parameters, args);
    if (validationErrors.length) return fail(`invalid arguments: ${validationErrors.join('; ')}`);

    const { needsApproval } = checkRisk(tool.risk, opts.policy);
    if (needsApproval) {
      const approved = await opts.ctx.requestApproval(`tool "${name}" has risk "${tool.risk}"`, args);
      if (!approved) return fail(`approval denied for tool: ${name}`);
    }

    const timeoutMs = tool.timeoutMs ?? 30_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const signal = opts.ctx.signal.aborted
      ? AbortSignal.abort()
      : AbortSignal.any([opts.ctx.signal, controller.signal]);

    try {
      const output = await Promise.race([
        Promise.resolve(tool.handler(args, { ...opts.ctx, signal })),
        new Promise<never>((_, rej) => controller.signal.addEventListener('abort', () => rej(new ToolError(`tool timed out after ${timeoutMs}ms`)), { once: true })),
      ]);
      clearTimeout(timer);
      metrics.inc('agent_tool_calls_total', { tool: name, ok: 'true' });
      recordAudit(opts.ctx.actor, 'tool.execute', name, { args, ok: true, taskId: opts.ctx.taskId });
      return { ok: true, output: output ?? null, durationMs: performance.now() - start };
    } catch (err) {
      clearTimeout(timer);
      recordAudit(opts.ctx.actor, 'tool.execute', name, { args, ok: false, error: msg(err), taskId: opts.ctx.taskId });
      return fail(msg(err));
    }
  }
}

function msg(e: unknown): string { return e instanceof Error ? e.message : String(e); }
