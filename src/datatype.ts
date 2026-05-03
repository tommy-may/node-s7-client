import type { BoolDescriptor, CharDescriptor, NumericDescriptor, StringDescriptor } from './types/datatype';

import { WordSize } from './constants';

/**
 * Descriptors for every supported S7 data type.
 *
 * Each entry implements the get/set interface defined in `types/datatype.ts`
 * and satisfies the corresponding descriptor type so that TypeScript enforces
 * correct key, size, wordSize, and get/set signatures.
 *
 * The `_kind` discriminant is used internally to route the `#set` dispatch in
 * DataBlock without losing type safety.
 */
export const Datatype = {
  /**
   * Bool - Single bit inside a byte.

   * `offset` is `[byteOffset, bitIndex]` where bitIndex is 0–7.

   * Reading: masks the target bit and coerces to boolean.
   *
   * Writing: sets or clears the bit with bitwise OR / AND-NOT while
   * preserving all other bits in the same byte.
   */
  Bool: {
    key: 'Bool',

    size: 1,
    wordSize: WordSize.Bit,

    get: (b, [byte, bit]) => Boolean(b.readUInt8(byte) & (1 << bit)),

    set: (b, [byte, bit], value) => {
      const _byte = b.readUInt8(byte);

      // Set bit: byte | (1 << bit)
      // Clear bit: byte & ~(1 << bit)
      b.writeUInt8(value ? _byte | (1 << bit) : _byte & ~(1 << bit), byte);
    },

    _kind: 'bool',
  } satisfies BoolDescriptor,

  /**
   * Byte — Unsigned 8-bit integer.
   *
   * Mask with 0xff on write to discard any value above 255.
   */
  Byte: {
    key: 'Byte',

    size: 1,
    wordSize: WordSize.Byte,

    get: (b, [byte]) => b.readUInt8(byte),

    set: (b, [byte], value) => {
      b.writeUInt8(value & 0xff, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * Word — Unsigned 16-bit big-endian integer.
   *
   * Mask with 0xffff on write to discard any value above 65 535.
   */
  Word: {
    key: 'Word',

    size: 2,
    wordSize: WordSize.Word,

    get: (b, [byte]) => b.readUInt16BE(byte),

    set: (b, [byte], value) => {
      b.writeUInt16BE(value & 0xffff, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * DWord — Unsigned 32-bit big-endian integer.
   *
   * `value >>> 0` converts to an unsigned 32-bit integer (handles negative
   * numbers or values > 0xffffffff passed in from JS).
   */
  DWord: {
    key: 'DWord',

    size: 4,
    wordSize: WordSize.DWord,

    get: (b, [byte]) => b.readUInt32BE(byte),

    set: (b, [byte], value) => {
      b.writeUInt32BE(value >>> 0, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * Int — Signed 16-bit big-endian integer (two's complement).
   *
   * Range: -32768 … 32767.
   */
  Int: {
    key: 'Int',

    size: 2,
    wordSize: WordSize.Word,

    get: (b, [byte]) => b.readInt16BE(byte),

    set: (b, [byte], value) => {
      b.writeInt16BE(value, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * DInt — Signed 32-bit big-endian integer (two's complement).
   *
   * Range: -2 147 483 648 … 2 147 483 647.
   */
  DInt: {
    key: 'DInt',

    size: 4,
    wordSize: WordSize.DWord,

    get: (b, [byte]) => b.readInt32BE(byte),

    set: (b, [byte], value) => {
      b.writeInt32BE(value, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * Real — IEEE 754 single-precision (32-bit) float, big-endian.
   *
   * `toPrecision(7)` limits the output to 7 significant digits, matching the
   * precision of a 32-bit float and avoiding rounding artefacts like
   * 3.1400001049041748 instead of 3.14.
   */
  Real: {
    key: 'Real',

    size: 4,
    wordSize: WordSize.Real,

    get: (b, [byte]) => parseFloat(b.readFloatBE(byte).toPrecision(7)),

    set: (b, [byte], value) => {
      b.writeFloatBE(value, byte);
    },

    _kind: 'numeric',
  } satisfies NumericDescriptor,

  /**
   * Char — Single ASCII character (1 byte).
   */
  Char: {
    key: 'Char',

    size: 1,
    wordSize: WordSize.Byte,

    get: (b, [byte]) => b.toString('ascii', byte, byte + 1),

    set: (b, [byte], value) => {
      b.write(String(value).slice(0, 1), byte, 'ascii');
    },

    _kind: 'char',
  } satisfies CharDescriptor,

  /**
   * String — S7 variable-length ASCII string.
   *
   * S7 STRING memory layout:
   * - byte[0] - Maximum allocated length (dimension).
   * - byte[1] - Number of characters currently stored.
   * - bytes[2 … 2+N] - ASCII character data.
   *
   * `size` is 256 bytes, which covers the maximum S7 STRING (254 chars + 2 header bytes).
   * The actual dimension (max allocated chars) can be overridden per-tag via `dimension`
   * in the TagDefinition and defaults to 254.
   */
  String: {
    key: 'String',

    size: 256,
    wordSize: WordSize.Byte,

    get: (b, [byte]) => {
      const dimension = b.readUInt8(byte);
      const chars = b.readUInt8(byte + 1);

      // Read `dimension` bytes from the data area, then trim to `chars` characters.
      // The slice handles the case where actual-length > max-length (malformed PLC data).
      return b.toString('ascii', byte + 2, byte + 2 + dimension).slice(0, chars);
    },

    set: (b, [byte], value, dimension = 254) => {
      // Truncate the value to the allocated dimension before writing.
      const _value = String(value).slice(0, dimension);

      b.writeUInt8(dimension, byte);
      b.writeUInt8(_value.length, byte + 1);

      b.write(_value, byte + 2, 'ascii');
    },

    _kind: 'string',
  } satisfies StringDescriptor,
} as const;
