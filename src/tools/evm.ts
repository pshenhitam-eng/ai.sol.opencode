// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { checkUrl, type GuardrailPolicy } from '../agent/guardrails.js';
import type { Json, ToolDefinition } from '../types.js';

/**
 * EVM tools. Read-only JSON-RPC by default; sending transactions requires
 * explicit approval + EVM_ALLOW_WRITE + a pre-signed raw transaction.
 * Includes pure-TS Keccak-256 + minimal ABI encoding (no external deps).
 */

// ----------------------------------------------------------- Keccak-256 ----

const MASK64 = (1n << 64n) - 1n;
const RC: bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROTC = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
const PILN = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];

function rotl(x: bigint, n: number): bigint {
  const s = BigInt(n % 64);
  return ((x << s) | (x >> (64n - s))) & MASK64;
}

function keccakF(s: bigint[]): void {
  for (let round = 0; round < 24; round++) {
    // theta
    const C: bigint[] = new Array(5);
    const D: bigint[] = new Array(5);
    for (let x = 0; x < 5; x++) C[x] = s[x]! ^ s[x + 5]! ^ s[x + 10]! ^ s[x + 15]! ^ s[x + 20]!;
    for (let x = 0; x < 5; x++) D[x] = C[(x + 4) % 5]! ^ rotl(C[(x + 1) % 5]!, 1);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = s[x + 5 * y]! ^ D[x]!;

    // rho + pi
    let t = s[1]!;
    for (let i = 0; i < 24; i++) {
      const j = PILN[i]!;
      const tmp = s[j]!;
      s[j] = rotl(t, ROTC[i]!);
      t = tmp;
    }

    // chi
    for (let y = 0; y < 25; y += 5) {
      const bc = [s[y]!, s[y + 1]!, s[y + 2]!, s[y + 3]!, s[y + 4]!];
      for (let x = 0; x < 5; x++) s[y + x] = (bc[x]! ^ (((~bc[(x + 1) % 5]!) & MASK64) & bc[(x + 2) % 5]!)) & MASK64;
    }

    // iota
    s[0] = s[0]! ^ RC[round]!;
  }
}

export function keccak256(data: Uint8Array | string): Uint8Array {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const rate = 136; // 1088-bit rate for 256-bit output
  // pad10*1 with Keccak domain 0x01
  const padded = new Uint8Array((Math.floor(bytes.length / rate) + 1) * rate);
  padded.set(bytes);
  padded[bytes.length] = 0x01;
  padded[padded.length - 1] = padded[padded.length - 1]! | 0x80;

  const s: bigint[] = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 0; b < 8; b++) lane |= BigInt(padded[off + i * 8 + b]!) << BigInt(8 * b);
      s[i] = s[i]! ^ lane;
    }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    let lane = s[i]!;
    for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(lane & 0xffn); lane >>= 8n; }
  }
  return out;
}

export function keccak256Hex(data: Uint8Array | string): string {
  return '0x' + Buffer.from(keccak256(data)).toString('hex');
}

// --------------------------------------------------------- ABI encoding ----

function strip0x(s: string): string { return s.startsWith('0x') ? s.slice(2) : s; }

function pad32(hex: string): string { const h = strip0x(hex); return h.padStart(64, '0'); }

function encodeUint(v: bigint | number | string, bits = 256): string {
  let n = BigInt(v);
  if (n < 0n) n = (1n << BigInt(bits)) + n; // two's complement
  return pad32(n.toString(16));
}

export function encodeAbiValue(type: string, value: Json): string {
  if (type === 'address') {
    const a = strip0x(String(value));
    if (!/^[0-9a-fA-F]{40}$/.test(a)) throw new Error(`invalid address: ${value}`);
    return pad32(a);
  }
  if (type === 'bool') return pad32(value ? '1' : '0');
  if (/^uint(\d+)?$/.test(type)) return encodeUint(BigInt(String(value)));
  if (/^int(\d+)?$/.test(type)) { const bits = Number(type.slice(3) || '256'); return encodeUint(BigInt(String(value)), bits); }
  if (/^bytes(\d+)$/.test(type)) { const hex = strip0x(String(value)); return hex.padEnd(64, '0').slice(0, 64); }
  if (type === 'bytes' || type === 'string') {
    const data = type === 'string' ? Buffer.from(String(value), 'utf8') : Buffer.from(strip0x(String(value)), 'hex');
    const len = pad32(data.length.toString(16));
    const paddedLen = Math.ceil(data.length / 32) * 32;
    const body = Buffer.concat([data, Buffer.alloc(paddedLen - data.length)]).toString('hex');
    return len + body;
  }
  throw new Error(`unsupported ABI type: ${type}`);
}

function splitArgs(s: string): string[] {
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Encode a full function call: `transfer(address,uint256)` + args -> calldata. */
export function encodeFunctionCall(signature: string, args: Json[]): string {
  const m = signature.match(/^\s*([a-zA-Z_$][\w$]*)\s*\((.*)\)\s*$/);
  if (!m) throw new Error(`invalid function signature: ${signature}`);
  const name = m[1]!;
  const types = m[2]!.trim() ? splitArgs(m[2]!) : [];
  if (types.length !== args.length) throw new Error(`arg count mismatch: ${types.length} vs ${args.length}`);
  const canonical = `${name}(${types.join(',')})`;
  const selector = Buffer.from(keccak256(canonical)).subarray(0, 4).toString('hex');

  // Static-only encoding here; dynamic types appended with offset handling for one level.
  const heads: string[] = [];
  const tails: string[] = [];
  let dynamicBase = types.length * 32;
  for (let i = 0; i < types.length; i++) {
    const t = types[i]!;
    const enc = encodeAbiValue(t, args[i]!);
    if (t === 'bytes' || t === 'string') {
      heads.push(pad32((dynamicBase + tails.reduce((a, b) => a + b.length / 2, 0)).toString(16)));
      tails.push(enc);
    } else {
      heads.push(enc);
    }
  }
  return '0x' + selector + heads.join('') + tails.join('');
}

// ------------------------------------------------------------ JSON-RPC -----

const READ_METHODS = new Set([
  'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_call', 'eth_estimateGas',
  'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getTransactionCount', 'eth_getTransactionByHash',
  'eth_getTransactionReceipt', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getLogs', 'eth_syncing', 'net_version',
  'web3_clientVersion', 'eth_callMany',
]);
const WRITE_METHODS = new Set(['eth_sendRawTransaction', 'eth_sendTransaction']);

export interface EvmConfig {
  rpcUrl: string | null;
  chainId: number | null;
  allowedChains: number[];
  allowWrite: boolean;
}

let rpcId = 0;

export async function evmRpc(cfg: EvmConfig, method: string, params: Json[], policy: GuardrailPolicy, signal?: AbortSignal): Promise<Json> {
  if (!cfg.rpcUrl) throw new Error('EVM_RPC_URL not configured');
  const isWrite = WRITE_METHODS.has(method);
  if (isWrite && !cfg.allowWrite) throw new Error('EVM writes disabled (EVM_ALLOW_WRITE=0)');
  if (!READ_METHODS.has(method) && !isWrite) throw new Error(`RPC method not allowed: ${method}`);

  const url = checkUrl(cfg.rpcUrl, policy);
  const signal2 = signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    signal: signal2,
  });
  if (!res.ok) throw new Error(`EVM RPC HTTP ${res.status}`);
  const body = (await res.json()) as { result?: Json; error?: { message?: string; code?: number } };
  if (body.error) throw new Error(`EVM RPC error ${body.error.code ?? ''}: ${body.error.message ?? 'unknown'}`);
  return body.result ?? null;
}

// ------------------------------------------------------------ units -------

export function parseUnits(value: string, decimals = 18): bigint {
  const neg = value.startsWith('-');
  const v = neg ? value.slice(1) : value;
  const [intPart, fracPart = ''] = v.split('.');
  const frac = (fracPart + '0'.repeat(decimals)).slice(0, decimals);
  const n = BigInt((intPart || '0') + frac);
  return neg ? -n : n;
}

export function formatUnits(value: bigint | string | number, decimals = 18): string {
  let n = BigInt(value);
  const neg = n < 0n;
  if (neg) n = -n;
  const s = n.toString().padStart(decimals + 1, '0');
  const intPart = s.slice(0, s.length - decimals) || '0';
  const frac = s.slice(s.length - decimals).replace(/0+$/, '');
  return (neg ? '-' : '') + intPart + (frac ? '.' + frac : '');
}

// ------------------------------------------------------------- tools -------

export function evmTools(cfg: EvmConfig, policy: GuardrailPolicy): ToolDefinition[] {
  const needRpc = () => { if (!cfg.rpcUrl) throw new Error('EVM_RPC_URL not configured'); };
  const checkChain = async () => {
    if (cfg.allowedChains.length) {
      const idHex = (await evmRpc(cfg, 'eth_chainId', [], policy)) as string;
      const id = Number(BigInt(idHex));
      if (!cfg.allowedChains.includes(id)) throw new Error(`chain ${id} not in EVM_ALLOWED_CHAINS`);
    }
  };

  return [
    {
      name: 'evm_chain_id',
      description: 'Get the connected EVM chain id.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      risk: 'read',
      handler: async (_a, ctx) => { needRpc(); return evmRpc(cfg, 'eth_chainId', [], policy, ctx.signal); },
    },
    {
      name: 'evm_block_number',
      description: 'Get the latest block number.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      risk: 'read',
      handler: async (_a, ctx) => { needRpc(); return evmRpc(cfg, 'eth_blockNumber', [], policy, ctx.signal); },
    },
    {
      name: 'evm_get_balance',
      description: 'Get native token balance (wei + human) for an address at a block tag.',
      parameters: { type: 'object', properties: { address: { type: 'string' }, block: { type: 'string' } }, required: ['address'], additionalProperties: false },
      risk: 'read',
      handler: async (args, ctx) => {
        needRpc();
        const weiHex = (await evmRpc(cfg, 'eth_getBalance', [String(args.address), String(args.block ?? 'latest')], policy, ctx.signal)) as string;
        const wei = BigInt(weiHex);
        return { address: args.address, wei: wei.toString(), balance: formatUnits(wei, 18) };
      },
    },
    {
      name: 'evm_call',
      description: 'eth_call a contract (read-only). Provide to, data (calldata hex), optional from/block.',
      parameters: { type: 'object', properties: { to: { type: 'string' }, data: { type: 'string' }, from: { type: 'string' }, block: { type: 'string' } }, required: ['to', 'data'], additionalProperties: false },
      risk: 'read',
      handler: async (args, ctx) => {
        needRpc();
        const callObj: Json = { to: args.to, data: args.data, ...(args.from ? { from: args.from } : {}) };
        return evmRpc(cfg, 'eth_call', [callObj, String(args.block ?? 'latest')], policy, ctx.signal);
      },
    },
    {
      name: 'evm_encode_call',
      description: 'Encode EVM calldata from a function signature like "transfer(address,uint256)" + args. Returns 0x calldata.',
      parameters: { type: 'object', properties: { signature: { type: 'string' }, args: { type: 'array' } }, required: ['signature', 'args'], additionalProperties: false },
      risk: 'safe',
      handler: (args) => encodeFunctionCall(String(args.signature), (args.args as Json[]) ?? []),
    },
    {
      name: 'evm_keccak256',
      description: 'Compute Keccak-256 of a string or 0x-hex byte string. Returns 0x32-byte hex.',
      parameters: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'], additionalProperties: false },
      risk: 'safe',
      handler: (args) => {
        const s = String(args.input);
        const bytes = s.startsWith('0x') ? Buffer.from(strip0x(s), 'hex') : new TextEncoder().encode(s);
        return keccak256Hex(bytes);
      },
    },
    {
      name: 'evm_format_units',
      description: 'Convert integer base units to a decimal string (e.g. wei -> ether).',
      parameters: { type: 'object', properties: { value: { type: 'string' }, decimals: { type: 'integer', minimum: 0, maximum: 77 } }, required: ['value'], additionalProperties: false },
      risk: 'safe',
      handler: (args) => formatUnits(String(args.value), typeof args.decimals === 'number' ? args.decimals : 18),
    },
    {
      name: 'evm_parse_units',
      description: 'Convert a decimal string to integer base units (e.g. ether -> wei).',
      parameters: { type: 'object', properties: { value: { type: 'string' }, decimals: { type: 'integer', minimum: 0, maximum: 77 } }, required: ['value'], additionalProperties: false },
      risk: 'safe',
      handler: (args) => parseUnits(String(args.value), typeof args.decimals === 'number' ? args.decimals : 18).toString(),
    },
    {
      name: 'evm_send_raw_transaction',
      description: 'Submit a PRE-SIGNED raw transaction. FINANCIAL. Requires approval + EVM_ALLOW_WRITE=1 + chain allowlist check.',
      parameters: { type: 'object', properties: { signedTx: { type: 'string' } }, required: ['signedTx'], additionalProperties: false },
      risk: 'financial',
      handler: async (args, ctx) => {
        needRpc();
        if (!cfg.allowWrite) throw new Error('EVM writes disabled (EVM_ALLOW_WRITE=0)');
        const ok = await ctx.requestApproval('submit EVM transaction', { signedTxPrefix: String(args.signedTx).slice(0, 20) + '…' });
        if (!ok) throw new Error('approval denied');
        await checkChain();
        return evmRpc(cfg, 'eth_sendRawTransaction', [String(args.signedTx)], policy, ctx.signal);
      },
    },
  ];
}
