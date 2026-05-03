/**
 * S7 connection type passed to SetConnectionType().

 * - Pg (0x01) — Programming device connection (full read/write access).
 * - Op (0x02) — Operator panel connection.
 * - Basic (0x03) — Basic/S7-200 connection.
 *
 * Most read/write use-cases should use `Pg`.
 */
export const ConnectionType = {
  Pg: 0x01,
  Op: 0x02,
  Basic: 0x03,
} as const;

/**
 * Numeric identifiers for S7 client parameters (SetParam / GetParam).
 *
 * These map directly to the constants defined in the snap7 C++ library.
 */
export const Parameter = {
  /**
   * Remote TCP port (default 102).
   */
  RemotePort: 2,

  /**
   * ICMP ping timeout in milliseconds.
   */
  PingTimeout: 3,

  /**
   * Send timeout in milliseconds.
   */
  SendTimeout: 4,

  /**
   * Receive timeout in milliseconds.
   */
  ReceiveTimeout: 5,

  /**
   * Source reference (TSAP).
   */
  SourceRef: 7,

  /**
   * Destination reference (TSAP).
   */
  DestinationRef: 8,

  /**
   * Source TSAP identifier.
   */
  SourceTSap: 9,

  /**
   * PDU (Protocol Data Unit) size requested during negotiation.
   */
  PDURequest: 10,
} as const;

/**
 * S7 memory area identifiers used in ReadArea / WriteArea.
 *
 * - Pe (0x81) — Process inputs  (I / E in IEC notation).
 * - Pa (0x82) — Process outputs (Q / A in IEC notation).
 * - Merker (0x83) — Bit memory (M).
 * - DataBlock (0x84) — Data blocks (DB).
 * - Counter (0x1c) — S7 counters (C).
 * - Timer (0x1d) — S7 timers (T).
 */
export const Area = {
  Pe: 0x81,
  Pa: 0x82,
  Merker: 0x83,
  DataBlock: 0x84,
  Counter: 0x1c,
  Timer: 0x1d,
} as const;

/**
 * S7 word-size (element size) constants used in ReadArea / WriteArea.
 *
 * These control the unit of the `amount` parameter:
 * - Bit → amount is in bits.
 * - Byte → amount is in bytes.
 * - Word → amount is in 2-byte words.
 * - DWord → amount is in 4-byte words.
 * - Real → amount is in 4-byte IEEE 754 floats.
 */
export const WordSize = {
  Bit: 0x01,
  Byte: 0x02,
  Word: 0x04,
  DWord: 0x06,
  Real: 0x08,
  Counter: 0x1c,
  Timer: 0x1d,
} as const;

/**
 * Raw PLC operating-mode codes returned by PlcStatus().
 *
 * - Unknown (0x00) — Status could not be determined.
 * - Stop (0x04) — PLC is in STOP mode.
 * - Run (0x08) — PLC is in RUN mode.
 */
export const Status = {
  Unknown: 0x00,
  Stop: 0x04,
  Run: 0x08,
} as const;

export type StatusValue = (typeof Status)[keyof typeof Status];
