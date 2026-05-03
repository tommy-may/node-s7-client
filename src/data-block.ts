import type snap7 from 'node-snap7';

import EventEmitter from 'node:events';

import type { DataBlockEvents, DataBlockOptions, Layout, Polling } from './types/data-block';
import type { TagDefinition } from './types/tag';

import { Area, WordSize } from './constants';
import { Datatype } from './datatype';

type RegistryEntry = {
  def: TagDefinition;
  value: boolean | number | string;
};

/**
 * Represents a single S7 Data-Block (DB).
 *
 * Maintains a local byte buffer that mirrors the PLC's DB memory for the
 * byte range covered by all registered tags. A polling loop keeps the
 * buffer up to date via ReadArea and emits 'changed' whenever a tag value
 * differs from the previous read.
 *
 * @example
 * ```ts
 * const db = new DataBlock(..., {
 *   dbNumber: 10,
 *   pollInterval: 500,
 *   tags: [
 *     { name: 'speed', type: 'Int', offset: [0, 0], initialValue: 0 },
 *     { name: 'alarm', type: 'Bool', offset: [4, 1], initialValue: false },
 *   ],
 * });
 *
 * db.on('changed', (tag, value) => {
 *   console.log(tag.name, '=', value);
 * });
 * ```
 */
export class DataBlock extends EventEmitter {
  static Area = Area.DataBlock;

  #client: snap7.S7Client;

  #dbNumber: number;

  #polling: Polling;

  #layout: Layout;

  #data: Buffer;

  #registry = new Map<string, RegistryEntry>();

  constructor(client: snap7.S7Client, options: DataBlockOptions) {
    super();

    if (options.tags.length === 0) {
      throw new Error(`DB${options.dbNumber} must have at least one tag`);
    }

    this.#client = client;

    this.#dbNumber = options.dbNumber;

    this.#polling = {
      pollInterval: options.pollInterval ?? 1000,
      polling: false,
      timeoutId: undefined,
    };

    this.#layout = DataBlock.computeLayout(options.tags);

    this.#data = Buffer.alloc(this.#layout.size, 0);

    for (const def of options.tags) {
      this.#registry.set(def.name, {
        def,
        value: def.initialValue,
      });

      this.#set(this.#data, def, def.initialValue);
    }
  }

  /**
   * Returns the byte size occupied by a tag in the PLC DB.
   */
  static tagSize(tag: TagDefinition) {
    if (tag.type === 'String') {
      return 2 + (tag.dimension ?? 254);
    }

    return Datatype[tag.type].size;
  }

  /**
   * Computes the minimal byte range that covers all supplied tags.
   */
  static computeLayout(tags: TagDefinition[]): Layout {
    let start = Infinity;
    let size = 0;

    for (const tag of tags) {
      const [byte] = tag.offset;
      const length = byte + DataBlock.tagSize(tag);

      if (byte < start) {
        start = byte;
      }

      if (length > size) {
        size = length;
      }
    }

    return { start, size: size - start };
  }

  /**
   * Reads the decoded value of `tag` from buffer.
   *
   * The byte component of the tag offset is adjusted by subtracting
   * `start` so that it indexes into the compact local buffer
   * rather than the absolute DB byte address.
   */
  #get(b: Buffer, tag: TagDefinition) {
    const [byte, bit] = tag.offset;

    return Datatype[tag.type].get(b, [byte - this.#layout.start, bit]);
  }

  /**
   * Writes `value` for `tag` into buffer.
   *
   * The byte component of the tag offset is adjusted by subtracting
   * `start` so that it indexes into the compact local buffer
   * rather than the absolute DB byte address.
   */
  #set(b: Buffer, tag: TagDefinition, value: boolean | number | string, fixed?: boolean) {
    const [_byte, bit] = tag.offset;
    const byte = fixed ? _byte : _byte - this.#layout.start;

    if (tag.type === 'Bool') {
      Datatype['Bool'].set(b, [byte, bit], Boolean(value));

      return;
    }

    if (tag.type === 'Char') {
      Datatype['Char'].set(b, [byte, bit], String(value));

      return;
    }

    if (tag.type === 'String') {
      Datatype['String'].set(b, [byte, bit], String(value), tag.dimension);

      return;
    }

    Datatype[tag.type].set(b, [byte, bit], Number(value));
  }

  /**
   * Recomputes the layout from `tags` and, when the covered byte range has
   * changed, reallocates `this.#data` while preserving overlapping content.
   *
   * Three distinct scenarios are handled:
   *
   * - **Only `start` moves** (size unchanged): the existing data is shifted
   *   left or right by `|old_start − new_start|` bytes inside a fresh buffer.
   * - **Buffer shrinks** (`size` decreases): bytes that are no longer within
   *   the covered range are trimmed from the left, right, or both ends.
   * - **Buffer grows** (`size` increases): a zero-filled buffer is allocated
   *   and the old content is copied into the correct relative position.
   *
   * If neither `start` nor `size` changes, the method is a no-op.
   */
  #computeLayout(tags: TagDefinition[]) {
    const { start, size } = DataBlock.computeLayout(tags);

    if (start === this.#layout.start && size === this.#layout.size) return;

    const b = Buffer.alloc(size, 0);

    if (start !== this.#layout.start && size === this.#layout.size) {
      const shift = this.#layout.start - start;

      this.#data.copy(b, shift > 0 ? shift : 0, shift < 0 ? -shift : 0);
    } else if (size < this.#layout.size) {
      this.#data.copy(b, 0, start > this.#layout.start ? start - this.#layout.start : 0);
    } else if (size > this.#layout.size) {
      this.#data.copy(b, start < this.#layout.start ? this.#layout.start - start : 0);
    }

    this.#data = b;

    this.#layout = { start, size };
  }

  #poll() {
    const store = {
      catch: false,
    };

    const fn = () =>
      new Promise<boolean>((t, c) => {
        this.#client.ReadArea(
          DataBlock.Area,
          this.#dbNumber,
          this.#layout.start,
          this.#layout.size,
          WordSize.Byte,
          (e: number, data: Buffer) => {
            if (e) {
              c(new Error(this.#client.ErrorText(e)));

              return;
            }

            if (data.equals(this.#data)) {
              t(false);

              return;
            }

            data.copy(this.#data);

            for (const entry of this.#registry.values()) {
              const prev = entry.value;
              const next = this.#get(this.#data, entry.def);

              if (next !== prev) {
                entry.value = next;
                this.emit('changed', entry.def, next);
              }
            }

            t(true);
          },
        );
      });

    const cb = async (interval: number) => {
      try {
        const changed = await fn();

        if (store.catch) {
          store.catch = false;

          interval = this.#polling.pollInterval;
        } else {
          // Reset to base interval when values are changing; slow down when idle (max 30 seconds).
          interval = changed ? this.#polling.pollInterval : Math.min(interval * 1.5, 30_000);
        }
      } catch (e) {
        // Backoff aggressively on errors to avoid flooding a faulted connection.
        interval = Math.min(interval * 2, 60_000);

        store.catch = true;

        this.emit('error', e instanceof Error ? e : new Error(String(e)));
      } finally {
        if (this.#polling.polling) {
          this.#polling.timeoutId = setTimeout(() => void cb(interval), interval);

          // Prevent the timer from keeping the Node.js event loop alive when
          // the rest of the application has finished.
          this.#polling.timeoutId.unref();
        }
      }
    };

    void cb(this.#polling.pollInterval);
  }

  /**
   * The S7 DB number identifier.
   */
  get dbNumber() {
    return this.#dbNumber;
  }

  /**
   * Byte offset of the first (lowest-addressed) tag.
   */
  get offset() {
    return this.#layout.start;
  }

  /**
   * Total allocated byte size of the internal buffer.
   */
  get size() {
    return this.#layout.size;
  }

  /**
   * Immutable copy of the internal buffer.
   */
  get buffer() {
    const b = Buffer.alloc(this.#layout.size, 0);
    this.#data.copy(b);

    return b;
  }

  override emit<E extends keyof DataBlockEvents>(event: E, ...args: DataBlockEvents[E]): boolean {
    return super.emit(event, ...args);
  }

  override on<E extends keyof DataBlockEvents>(event: E, listener: (...args: DataBlockEvents[E]) => void): this {
    return super.on(event, listener);
  }

  override once<E extends keyof DataBlockEvents>(event: E, listener: (...args: DataBlockEvents[E]) => void): this {
    return super.once(event, listener);
  }

  /**
   * Starts the polling loop.
   */
  subscribe() {
    if (this.#polling.polling) return;

    this.#polling.polling = true;

    this.#poll();
  }

  /**
   * Stops the polling loop.
   */
  unsubscribe() {
    this.#polling.polling = false;

    clearTimeout(this.#polling.timeoutId);
  }

  /**
   * Dynamically adds a new tag to this DataBlock.
   *
   * If the tag's address extends beyond the current buffer, the buffer is
   * grown and all existing data is preserved. The tag is immediately
   * initialised in the buffer with its `initialValue`.
   *
   * If a tag with the same name already exists it is silently overwritten.
   *
   * @param tag - The tag definition to add.
   */
  add(tag: TagDefinition) {
    this.#computeLayout([...this.#registry.values()].map((e) => e.def).concat(tag));

    this.#registry.set(tag.name, {
      def: tag,
      value: tag.initialValue,
    });

    this.#set(this.#data, tag, tag.initialValue);
  }

  /**
   * Dynamically adds multiple tags to this DataBlock in a single operation.
   *
   * Equivalent to calling {@link add} for each tag individually, but the
   * buffer layout is recomputed only once, making bulk additions more
   * efficient. Tags are processed in order; if two entries share the same
   * name the later one wins.
   *
   * @param tags - The tag definitions to add. An empty array is a no-op.
   */
  addMany(tags: TagDefinition[]) {
    this.#computeLayout([...this.#registry.values()].map((e) => e.def).concat(tags));

    for (const tag of tags) {
      this.#registry.set(tag.name, {
        def: tag,
        value: tag.initialValue,
      });

      this.#set(this.#data, tag, tag.initialValue);
    }
  }

  /**
   * Removes a tag from this DataBlock.
   *
   * After removal, the layout is fully recomputed from the remaining tags.
   * If the removed tag was at the boundary of the covered range, the internal
   * buffer is shrunk accordingly and only the bytes still needed are retained.
   *
   * If the last tag is removed, the polling loop is stopped and the layout
   * is reset.
   *
   * Does nothing if `name` is not found.
   *
   * @param name - The tag name to remove.
   */
  delete(name: string) {
    if (!this.#registry.delete(name)) return;

    if (this.#registry.size === 0) {
      this.#layout = {
        start: Infinity,
        size: 0,
      };

      this.unsubscribe();

      return;
    }

    this.#computeLayout([...this.#registry.values()].map((e) => e.def));
  }

  /**
   * Removes multiple tags from this DataBlock in a single operation.
   *
   * Equivalent to calling {@link delete} for each name individually, but the
   * layout re-computation (and potential buffer shrink) happens only once,
   * making bulk deletions more efficient.
   *
   * If the last tag is removed, the polling loop is stopped and the layout
   * is reset.
   *
   * Names that are not registered are silently ignored.
   *
   * @param names - The tag names to remove. An empty array or an array of
   * unknown names is a no-op.
   */
  deleteMany(names: string[]) {
    let deleted = 0;

    for (const name of names) {
      if (this.#registry.delete(name)) deleted++;
    }

    if (deleted === 0) return;

    if (this.#registry.size === 0) {
      this.#layout = {
        start: Infinity,
        size: 0,
      };

      this.unsubscribe();

      return;
    }

    this.#computeLayout([...this.#registry.values()].map((e) => e.def));
  }

  /**
   * Reads the current value of a tag from the local buffer.
   *
   * Returns the live decoded value (not the cached registry value), so it
   * reflects any write performed since the last poll.
   *
   * @throws {Error} If `name` is not registered.
   */
  get(name: string) {
    const entry = this.#registry.get(name);
    if (!entry) throw new Error(`Tag "${name}" not found in DB${this.#dbNumber}`);

    return {
      tag: entry.def,
      value: this.#get(this.#data, entry.def),
    };
  }

  /**
   * Writes a value to the PLC via WriteArea and updates the local buffer.
   *
   * For Bool tags, the `start` address is converted to a bit address
   * (`byte * 8 + bit`) because snap7 WriteArea with WordSize.Bit expects
   * a bit-addressed start offset.
   *
   * @throws {Error} If `name` is not registered, or the
   * WriteArea call fails.
   */
  set(name: string, value: boolean | number | string) {
    const entry = this.#registry.get(name);
    if (!entry) return Promise.reject(new Error(`Tag "${name}" not found in DB${this.#dbNumber}`));

    const { def: tag } = entry;

    let start = tag.offset[0];

    if (tag.type === 'Bool') {
      const [byte, bit] = tag.offset;

      // snap7 WriteArea with WordSize.Bit expects a bit-addressed start offset
      // (byte * 8 + bit) and an amount of 1 (= 1 bit to write).
      start = byte * 8 + bit;
    }

    const size = DataBlock.tagSize(tag);

    const wordSize = Datatype[tag.type].wordSize;

    // Serialise the value into a temporary buffer at offset [0, 0] before sending it.
    const tmp = Buffer.alloc(size, 0);
    this.#set(tmp, { ...tag, offset: [0, 0] }, value, true);

    return new Promise<void>((t, c) => {
      this.#client.WriteArea(DataBlock.Area, this.#dbNumber, start, size, wordSize, tmp, (e: number) => {
        if (e) {
          const error = new Error(this.#client.ErrorText(e));

          this.emit('error', error);
          c(error);

          return;
        }

        this.#set(this.#data, tag, value);

        entry.value = value;
        this.emit('changed', tag, value);

        t();
      });
    });
  }

  /**
   * Returns a plain-object snapshot of all current tag values, decoded
   * directly from the local buffer (not from the cached registry values).
   *
   * This is useful for logging, serialisation, or debugging.
   *
   * @example
   * ```ts
   * console.log(db.dump());
   * // { speed: 1200, alarm: true, label: 'RUN' }
   * ```
   */
  dump(): Record<string, boolean | number | string> {
    return Object.fromEntries([...this.#registry.entries()].map(([name, e]) => [name, this.#get(this.#data, e.def)]));
  }
}
