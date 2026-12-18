package ai.sol.opencode.dexplorer.io;

import java.util.Arrays;

/**
 * Pembaca biner little-endian untuk format DEX dan AXML.
 * Bagian ini sengaja ditulis di Java karena berurusan langsung dengan byte mentah.
 */
public final class BinaryReader {
    private final byte[] data;
    private final int limit;
    private int pos;

    public BinaryReader(byte[] data) {
        this(data, 0, data.length);
    }

    public BinaryReader(byte[] data, int offset, int length) {
        if (offset < 0 || length < 0 || offset + length > data.length) {
            throw new IllegalArgumentException("Rentang di luar batas data");
        }
        this.data = data;
        this.pos = offset;
        this.limit = offset + length;
    }

    public int position() {
        return pos;
    }

    public BinaryReader position(int position) {
        if (position < 0 || position > limit) {
            throw new IllegalArgumentException("Posisi di luar batas: " + position + " (batas " + limit + ")");
        }
        this.pos = position;
        return this;
    }

    public int remaining() {
        return limit - pos;
    }

    public int u1() {
        require(1);
        return data[pos++] & 0xff;
    }

    public int u2() {
        require(2);
        int value = (data[pos] & 0xff) | ((data[pos + 1] & 0xff) << 8);
        pos += 2;
        return value;
    }

    public long u4() {
        require(4);
        long value = ((long) (data[pos] & 0xff))
                | ((long) (data[pos + 1] & 0xff) << 8)
                | ((long) (data[pos + 2] & 0xff) << 16)
                | ((long) (data[pos + 3] & 0xff) << 24);
        pos += 4;
        return value;
    }

    public int s4() {
        return (int) u4();
    }

    public byte[] bytes(int count) {
        require(count);
        byte[] out = Arrays.copyOfRange(data, pos, pos + count);
        pos += count;
        return out;
    }

    /** Baca LEB128 tanpa tanda (dipakai DEX untuk panjang string dan class_data). */
    public int uleb128() {
        int result = 0;
        int shift = 0;
        while (true) {
            int b = u1();
            result |= (b & 0x7f) << shift;
            if ((b & 0x80) == 0) {
                return result;
            }
            shift += 7;
            if (shift > 35) {
                throw new IllegalStateException("uleb128 terlalu panjang di offset " + pos);
            }
        }
    }

    /** Baca string MUTF-8 yang diakhiri byte NUL (format string_data_item DEX). */
    public String mutf8z() {
        int start = pos;
        while (pos < limit && data[pos] != 0) {
            pos++;
        }
        if (pos >= limit) {
            throw new IllegalStateException("String MUTF-8 tidak diakhiri NUL di offset " + start);
        }
        String value = Mutf8.decode(data, start, pos - start);
        pos++; // lewati NUL
        return value;
    }

    private void require(int count) {
        if (pos + count > limit) {
            throw new IllegalStateException("Data terpotong di offset " + pos + ", butuh " + count + " byte");
        }
    }
}
