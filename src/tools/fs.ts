// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { checkFsPath, type GuardrailPolicy } from '../agent/guardrails.js';
import type { ToolDefinition } from '../types.js';

/** Sandboxed filesystem tools rooted at policy.fsRoot. No symlink escape. */

const MAX_READ = 1_000_000;
const MAX_WRITE = 1_000_000;
const MAX_LIST = 1000;

async function realpathInside(root: string, target: string): Promise<string> {
  // Lexical check first.
  const lex = checkFsPath(root, target);
  // If target exists, resolve symlinks and re-check.
  try {
    const real = realpathSync(lex);
    const realRoot = realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + '/')) throw new Error(`symlink escapes sandbox: ${target}`);
    return real;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      // For not-yet-existing files, check nearest existing ancestor.
      let cur = dirname(lex);
      for (;;) {
        try {
          const realCur = realpathSync(cur);
          const realRoot = realpathSync(root);
          if (realCur !== realRoot && !realCur.startsWith(realRoot + '/')) throw new Error(`symlink escapes sandbox: ${target}`);
          return lex;
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            const parent = dirname(cur);
            if (parent === cur) return lex;
            cur = parent; continue;
          }
          throw err;
        }
      }
    }
    throw e;
  }
}

export function fsTools(policy: GuardrailPolicy): ToolDefinition[] {
  const root = policy.fsRoot;

  const fsRead: ToolDefinition = {
    name: 'fs_read',
    description: 'Read a UTF-8 text file inside the sandbox. Returns content + size.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, maxBytes: { type: 'integer', minimum: 1, maximum: MAX_READ } }, required: ['path'], additionalProperties: false },
    risk: 'read',
    handler: async (args) => {
      const p = await realpathInside(root, String(args.path));
      const stat = await fs.stat(p);
      if (!stat.isFile()) throw new Error('not a file');
      const max = typeof args.maxBytes === 'number' ? Math.min(args.maxBytes, MAX_READ) : MAX_READ;
      const buf = await fs.readFile(p);
      return { path: String(args.path), size: stat.size, truncated: buf.length > max, content: buf.subarray(0, max).toString('utf8') };
    },
  };

  const fsWrite: ToolDefinition = {
    name: 'fs_write',
    description: 'Write UTF-8 text to a file inside the sandbox (creates parent dirs). Requires approval.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, append: { type: 'boolean' } }, required: ['path', 'content'], additionalProperties: false },
    risk: 'write',
    handler: async (args, ctx) => {
      const content = String(args.content);
      if (content.length > MAX_WRITE) throw new Error('content too large');
      const p = await realpathInside(root, String(args.path));
      const ok = await ctx.requestApproval(`write file ${args.path}`, { bytes: content.length });
      if (!ok) throw new Error('approval denied');
      await fs.mkdir(dirname(p), { recursive: true });
      if (args.append === true) await fs.appendFile(p, content); else await fs.writeFile(p, content);
      return { path: String(args.path), bytes: content.length, appended: args.append === true };
    },
  };

  const fsList: ToolDefinition = {
    name: 'fs_list',
    description: 'List entries in a directory inside the sandbox.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    risk: 'read',
    handler: async (args) => {
      const p = await realpathInside(root, String(args.path));
      const ents = await fs.readdir(p, { withFileTypes: true });
      const out = await Promise.all(ents.slice(0, MAX_LIST).map(async (e) => {
        const full = join(p, e.name);
        let size = 0;
        try { size = (await fs.stat(full)).size; } catch { /* ignore */ }
        return { name: e.name, type: e.isDirectory() ? 'dir' : e.isFile() ? 'file' : e.isSymbolicLink() ? 'symlink' : 'other', size };
      }));
      return { path: String(args.path), entries: out, truncated: ents.length > MAX_LIST };
    },
  };

  const fsStat: ToolDefinition = {
    name: 'fs_stat',
    description: 'Stat a path inside the sandbox.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    risk: 'read',
    handler: async (args) => {
      const p = await realpathInside(root, String(args.path));
      const s = await fs.stat(p);
      return { path: String(args.path), size: s.size, isFile: s.isFile(), isDirectory: s.isDirectory(), mtimeMs: s.mtimeMs, mode: s.mode };
    },
  };

  return [fsRead, fsWrite, fsList, fsStat];
}
