// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { randomUUID, randomInt } from 'node:crypto';
import type { ToolDefinition } from '../types.js';

/** Basic safe tools. `math_evaluate` is a real parser, never eval(). */

// ---- safe arithmetic expression parser (recursive descent) ----------------

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([a-zA-Z_][a-zA-Z0-9_]*)|(.))/y;

const FUNCS: Record<string, (...a: number[]) => number> = {
  abs: Math.abs, sqrt: Math.sqrt, cbrt: Math.cbrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, exp: Math.exp, log: Math.log,
  log2: Math.log2, log10: Math.log10, pow: Math.pow, min: Math.min, max: Math.max, floor: Math.floor,
  ceil: Math.ceil, round: Math.round, trunc: Math.trunc, sign: Math.sign, hypot: Math.hypot,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

class Parser {
  private pos = 0;
  constructor(private readonly src: string) {}

  parse(): number {
    const v = this.expr();
    this.ws();
    if (this.pos < this.src.length) throw new Error(`unexpected token at ${this.pos}`);
    return v;
  }

  private ws(): void { while (this.pos < this.src.length && /\s/.test(this.src[this.pos]!)) this.pos++; }

  private peek(re: RegExp): boolean { this.ws(); return re.test(this.src.slice(this.pos)); }

  private eat(s: string): boolean { this.ws(); if (this.src.startsWith(s, this.pos)) { this.pos += s.length; return true; } return false; }

  // expr := term (('+'|'-') term)*
  private expr(): number {
    let v = this.term();
    for (;;) {
      if (this.eat('+')) v += this.term();
      else if (this.eat('-')) v -= this.term();
      else return v;
    }
  }

  // term := factor (('*'|'/'|'%') factor)*
  private term(): number {
    let v = this.factor();
    for (;;) {
      if (this.eat('*')) v *= this.factor();
      else if (this.eat('/')) v /= this.factor();
      else if (this.eat('%')) v %= this.factor();
      else return v;
    }
  }

  // factor := base ('^' factor)?   (right assoc)
  private factor(): number {
    const base = this.unary();
    if (this.eat('^') || this.eat('**')) return base ** this.factor();
    return base;
  }

  private unary(): number {
    if (this.eat('-')) return -this.unary();
    if (this.eat('+')) return this.unary();
    return this.atom();
  }

  private atom(): number {
    this.ws();
    if (this.eat('(')) { const v = this.expr(); if (!this.eat(')')) throw new Error('missing )'); return v; }
    TOKEN.lastIndex = this.pos;
    const m = TOKEN.exec(this.src);
    if (!m) throw new Error(`unexpected character at ${this.pos}`);
    if (m[1] !== undefined) { this.pos = TOKEN.lastIndex; return Number(m[1]); }
    if (m[2] !== undefined) {
      this.pos = TOKEN.lastIndex;
      const name = m[2];
      if (this.eat('(')) {
        const args: number[] = [];
        if (!this.peek(/^\)/)) {
          args.push(this.expr());
          while (this.eat(',')) args.push(this.expr());
        }
        if (!this.eat(')')) throw new Error('missing )');
        const fn = FUNCS[name];
        if (!fn) throw new Error(`unknown function: ${name}`);
        return fn(...args);
      }
      const c = CONSTS[name];
      if (c === undefined) throw new Error(`unknown identifier: ${name}`);
      return c;
    }
    throw new Error(`unexpected token: ${m[3]}`);
  }
}

export function evaluateMath(expr: string): number {
  const v = new Parser(expr).parse();
  if (!Number.isFinite(v)) throw new Error('result is not finite');
  return v;
}

// ---- tools ----------------------------------------------------------------

export const basicTools: ToolDefinition[] = [
  {
    name: 'echo',
    description: 'Return the provided text unchanged. Useful for testing.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    risk: 'safe',
    handler: (args) => String(args.text ?? ''),
  },
  {
    name: 'now',
    description: 'Current time. Returns ISO-8601 UTC string and epoch milliseconds.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    risk: 'safe',
    handler: () => { const d = new Date(); return { iso: d.toISOString(), epochMs: d.getTime() }; },
  },
  {
    name: 'uuid',
    description: 'Generate a random UUID v4.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    risk: 'safe',
    handler: () => randomUUID(),
  },
  {
    name: 'random_int',
    description: 'Cryptographically secure random integer in [min, max].',
    parameters: { type: 'object', properties: { min: { type: 'integer' }, max: { type: 'integer' } }, required: ['min', 'max'], additionalProperties: false },
    risk: 'safe',
    handler: (args) => {
      const min = Number(args.min); const max = Number(args.max);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) throw new Error('invalid range');
      return randomInt(min, max + 1);
    },
  },
  {
    name: 'sleep',
    description: 'Wait N milliseconds (max 30000). Useful for pacing.',
    parameters: { type: 'object', properties: { ms: { type: 'integer', minimum: 0, maximum: 30000 } }, required: ['ms'], additionalProperties: false },
    risk: 'safe',
    timeoutMs: 35_000,
    handler: async (args) => { await new Promise((r) => setTimeout(r, Number(args.ms))); return { sleptMs: Number(args.ms) }; },
  },
  {
    name: 'math_evaluate',
    description: 'Evaluate an arithmetic expression safely. Operators + - * / % ^, parens, functions (sqrt, sin, cos, tan, abs, min, max, pow, log, exp, floor, ceil, round, ...), constants pi, e, tau. No eval().',
    parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'], additionalProperties: false },
    risk: 'safe',
    handler: (args) => evaluateMath(String(args.expression)),
  },
  {
    name: 'json_parse',
    description: 'Parse a JSON string and return the value.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    risk: 'safe',
    handler: (args) => JSON.parse(String(args.text)) as never,
  },
];
