import type { TagDefinition } from './tag';

export type DataBlockEvents = {
  /**
   * Emitted for each tag whose value has changed.
   */
  changed: [tag: TagDefinition, value: boolean | number | string];

  /**
   * Emitted for non-fatal errors (connection lost, PLC error, etc.).
   */
  error: [e: Error];
};

export type DataBlockOptions = {
  /**
   * The S7 DB number identifier.
   */
  dbNumber: number;

  /**
   * DataBlock tags.
   *
   * @example
   * ```ts
   * const tags = [
   *   {
   *     name: 'alarm',
   *     type: 'Bool',
   *     offset: [6, 1],
   *     initialValue: false,
   *   },
   * ];
   * ```
   */
  tags: TagDefinition[];

  /**
   * Polling interval in milliseconds.
   *
   * Defaults to `1000`.
   */
  pollInterval?: number;
};

export type Polling = {
  /**
   * Base interval in milliseconds.
   */
  pollInterval: number;

  /**
   * Whether the polling loop is currently active.
   */
  polling: boolean;

  /**
   * A reference to the active timer.
   */
  timeoutId: NodeJS.Timeout | undefined;
};

export type Layout = {
  /**
   * Byte offset of the first (lowest-addressed) tag.
   */
  start: number;

  /**
   * Buffer length (highest tag byte + its size - start).
   */
  size: number;
};
