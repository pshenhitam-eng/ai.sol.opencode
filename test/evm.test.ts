// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { keccak256Hex, encodeFunctionCall, parseUnits, formatUnits } from '../src/tools/evm.js';

describe('EVM primitives', () => {
  it('matches known Keccak-256 vectors', () => {
    assert.equal(keccak256Hex(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
    assert.equal(keccak256Hex('hello'), '0x1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8');
  });

  it('encodes ERC-20 transfer calldata', () => {
    const address = '0x' + '11'.repeat(20);
    const data = encodeFunctionCall('transfer(address,uint256)', [address, '1000']);
    assert.ok(data.startsWith('0xa9059cbb'), data);
    assert.equal(data.slice(10, 74), '0'.repeat(24) + '11'.repeat(20));
    assert.equal(data.slice(74, 138), '0'.repeat(61) + '3e8'); // 1000 = 0x3e8
    assert.equal(data.length, 138);
  });

  it('encodes dynamic string arguments', () => {
    const data = encodeFunctionCall('set(string)', ['hi']);
    assert.equal(data.length, 2 + 8 + 64 * 3);
    assert.ok(data.slice(10, 74).endsWith('20')); // offset 32
  });

  it('round-trips base units', () => {
    assert.equal(parseUnits('1.5', 18), 1_500_000_000_000_000_000n);
    assert.equal(parseUnits('-0.25', 8), -25_000_000n);
    assert.equal(formatUnits(1_500_000_000_000_000_000n, 18), '1.5');
    assert.equal(formatUnits(parseUnits('123.456', 6), 6), '123.456');
  });
});
