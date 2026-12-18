package ai.sol.opencode.dexplorer.io;

/**
 * Decoder Modified UTF-8 (MUTF-8) seperti yang dipakai DEX:
 * NUL dikodekan sebagai C0 80, dan karakter di luar BMP dikodekan
 * sebagai pasangan surrogate (gaya CESU-8).
 */
public final class Mutf8 {
    private Mutf8() {
    }

    public static String decode(byte[] bytes, int offset, int length) {
        char[] out = new char[length];
        int outLength = 0;
        int i = offset;
        int end = offset + length;
        while (i < end) {
            int a = bytes[i++] & 0xff;
            if (a < 0x80) {
                out[outLength++] = (char) a;
            } else if ((a & 0xe0) == 0xc0) {
                if (i >= end) {
                    throw malformed(i);
                }
                int b = bytes[i++] & 0xff;
                if ((b & 0xc0) != 0x80) {
                    throw malformed(i);
                }
                out[outLength++] = (char) (((a & 0x1f) << 6) | (b & 0x3f));
            } else if ((a & 0xf0) == 0xe0) {
                if (i + 1 >= end) {
                    throw malformed(i);
                }
                int b = bytes[i++] & 0xff;
                int c = bytes[i++] & 0xff;
                if ((b & 0xc0) != 0x80 || (c & 0xc0) != 0x80) {
                    throw malformed(i);
                }
                out[outLength++] = (char) (((a & 0x0f) << 12) | ((b & 0x3f) << 6) | (c & 0x3f));
            } else {
                throw malformed(i);
            }
        }
        return new String(out, 0, outLength);
    }

    private static IllegalArgumentException malformed(int at) {
        return new IllegalArgumentException("MUTF-8 tidak valid di offset " + at);
    }
}
