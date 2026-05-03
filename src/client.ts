import snap7 from 'node-snap7';
import EventEmitter from 'node:events';

import type {
  ClientEvents,
  ClientOptions,
  ConnectionPolling,
  PlcStatus,
  Reconnect,
  StatusPolling,
} from './types/client';
import type { DataBlockOptions } from './types/data-block';

import { ConnectionType, Parameter, Status, type StatusValue } from './constants';
import { DataBlock } from './data-block';

/**
 * High-level, event-driven S7 PLC client.
 *
 * Wraps `node-snap7`'s S7Client with:
 * - Automatic reconnection with exponential backoff.
 * - A periodic connection health-check.
 * - Optional PLC status (run/stop) polling.
 * - Lifecycle management for registered {@link DataBlock} instances.
 *
 * @example
 * ```ts
 * const client = new Client({ ip: '192.168.1.10' });
 *
 * client.on('connected', () => {
 *   console.log('connected');
 * });
 *
 * client.on('error', (e) => {
 *   console.error(e);
 * });
 *
 * await client.connect();
 * ```
 */
export class Client extends EventEmitter {
  #client: snap7.S7Client;

  #options: Required<Pick<ClientOptions, 'ip' | 'port' | 'rack' | 'slot'>>;

  #connection: ConnectionPolling;

  #status: StatusPolling;

  #reconnect: Reconnect;

  /**
   * Set to `true` when `disconnect()` is called so that `#onDisconnected`
   * knows not to emit the 'disconnected' event or start reconnection.
   */
  #intentional: boolean = false;

  #data = {
    db: new Set<DataBlock>(),
  };

  name: string;

  constructor(options: ClientOptions = {}) {
    super();

    this.#client = new snap7.S7Client();

    this.#options = {
      ip: options.ip ?? '127.0.0.1',
      port: options.port ?? 102,
      rack: options.rack ?? 0,
      slot: options.slot ?? 1,
    };

    this.#connection = {
      pollInterval: options.connectionCheckInterval ?? 2000,
      timeoutId: undefined,
      state: 'disconnected',
    };

    this.#status = {
      pollInterval: options.statusCheckInterval ?? 5000,
      timeoutId: undefined,
      status: 0,
    };

    this.#reconnect = {
      interval: options.reconnectInterval ?? 3000,
      maxInterval: options.reconnectMaxInterval ?? 60_000,
      timeoutId: undefined,
      reconnect: options.reconnect ?? true,
    };

    this.name = options.name ?? `local:${this.#options.ip}`;

    // Configure the remote port before the first connection attempt.
    // snap7 uses SetParam rather than passing the port directly to Connect/ConnectTo.
    this.#client.SetParam(Parameter.RemotePort, this.#options.port);

    // PG connection gives full read/write access — the typical choice for
    // SCADA / monitoring clients.
    this.#client.SetConnectionType(ConnectionType.Pg);
  }

  /**
   * Converts a raw snap7 PLC status code to a human-readable string.
   *
   * @param value - Raw status code returned by PlcStatus().
   * @returns `'run'`, `'stop'`, or `'unknown'`.
   */
  static status(value: number): PlcStatus {
    switch (value) {
      case Status.Run:
        return 'run';
      case Status.Stop:
        return 'stop';
      default:
        return 'unknown';
    }
  }

  #stop() {
    for (const db of this.#data.db) {
      db.unsubscribe();
    }

    clearTimeout(this.#connection.timeoutId);
    clearTimeout(this.#status.timeoutId);
    clearTimeout(this.#reconnect.timeoutId);
  }

  /**
   * Called after a successful TCP/S7 connection.
   *
   * Transitions the state machine to 'connected', starts all DataBlock
   * polling loops, starts the health-check and status-poll timers, and
   * emits 'connected'.
   */
  #onConnected() {
    this.#connection.state = 'connected';

    for (const db of this.#data.db) {
      db.subscribe();
    }

    this.#connectionPoll();

    if (this.#status.pollInterval > 0) {
      this.#statusPoll();
    }

    this.emit('connected');
  }

  /**
   * Called when the connection drops — either unexpectedly or after an
   * initial `connect()` failure.
   *
   * Stops all timers, transitions state to `'disconnected'`, and — unless
   * the drop was intentional — emits `'disconnected'` and kicks off the
   * reconnect loop.
   *
   * @param emitEvent - Pass `false` on the initial `connect()` failure path
   * so the caller can reject the returned promise instead of emitting.
   */
  #onDisconnected(emitEvent = true) {
    this.#stop();

    this.#connection.state = 'disconnected';

    // Only emit 'disconnected' and attempt reconnect for unexpected drops.
    // Intentional disconnects (disconnect() call) skip this entirely.
    if (!this.#intentional) {
      if (emitEvent) {
        this.emit('disconnected');
      }

      if (this.#reconnect.reconnect) {
        this.#reconnectLoop();
      }
    }
  }

  #connectionPoll() {
    const cb = () => {
      if (this.#connection.state !== 'connected') return;

      if (!this.#client.Connected()) {
        this.#onDisconnected();

        return;
      }

      this.#connection.timeoutId = setTimeout(cb, this.#connection.pollInterval);

      // Prevent the timer from keeping the Node.js event loop alive when
      // the rest of the application has finished.
      this.#connection.timeoutId.unref();
    };

    cb();
  }

  #statusPoll() {
    const fn = () =>
      new Promise<void>((t, c) => {
        this.#client.PlcStatus((e: number, data: StatusValue) => {
          if (e) {
            c(new Error(this.#client.ErrorText(e)));

            return;
          }

          if (data !== this.#status.status) {
            this.#status.status = data;

            this.emit('status', Client.status(data));
          }

          t();
        });
      });

    const cb = async () => {
      try {
        await fn();
      } catch (e) {
        this.emit('error', e instanceof Error ? e : new Error(String(e)));
      } finally {
        if (this.#connection.state === 'connected') {
          this.#status.timeoutId = setTimeout(() => void cb(), this.#status.pollInterval);

          // Prevent the timer from keeping the Node.js event loop alive when
          // the rest of the application has finished.
          this.#status.timeoutId.unref();
        }
      }
    };

    void cb();
  }

  #reconnectLoop() {
    this.#connection.state = 'reconnecting';

    const fn = () =>
      new Promise<void>((t, c) => {
        this.#client.Connect((e: number) => {
          if (e) {
            c(new Error(this.#client.ErrorText(e)));
          } else {
            t();
          }
        });
      });

    const cb = async (attempt: number, interval: number) => {
      this.emit('reconnecting', { attempt, interval });

      await new Promise((t) => {
        this.#reconnect.timeoutId = setTimeout(t, interval);

        // Prevent the timer from keeping the Node.js event loop alive when
        // the rest of the application has finished.
        this.#reconnect.timeoutId.unref();
      });

      if (this.#intentional) return;

      try {
        await fn();

        // Guard against a disconnect() call that arrived while fn() was
        // in-flight: if the user disconnected during the TCP handshake we
        // must not transition back to 'connected'.
        if (!this.#intentional) {
          this.#onConnected();
        }
      } catch {
        if (!this.#intentional) {
          // Capture the wait for this failure, then double for the next one.
          void cb(attempt + 1, Math.min(interval * 2, this.#reconnect.maxInterval));
        }
      }
    };

    void cb(1, this.#reconnect.interval);
  }

  /**
   * The underlying S7Client.
   * Exposed for advanced use-cases (e.g. constructing a DataBlock directly).
   */
  get client() {
    return this.#client;
  }

  /**
   * Current connection state.
   */
  get state() {
    return this.#connection.state;
  }

  /**
   * `true` when the client is in the 'connected' state.
   */
  get connected() {
    return this.#connection.state === 'connected';
  }

  /**
   * Last known PLC operating mode as a human-readable string.
   *
   * Returns `'unknown'` until the first status poll completes.
   */
  get plcStatus() {
    return Client.status(this.#status.status);
  }

  override emit<E extends keyof ClientEvents>(event: E, ...args: ClientEvents[E]): boolean {
    return super.emit(event, ...args);
  }

  override on<E extends keyof ClientEvents>(event: E, listener: (...args: ClientEvents[E]) => void): this {
    return super.on(event, listener);
  }

  override once<E extends keyof ClientEvents>(event: E, listener: (...args: ClientEvents[E]) => void): this {
    return super.once(event, listener);
  }

  /**
   * Establishes the TCP/S7 connection to the PLC.
   *
   * - If already connected, resolves immediately.
   * - On success, starts DataBlock polling, the health-check timer, and the
   * status-poll timer, then emits 'connected'.
   * - On failure, rejects with the snap7 error and also emits 'error'.
   */
  connect() {
    if (this.#connection.state !== 'disconnected') {
      return Promise.resolve();
    }

    this.#connection.state = 'connecting';

    this.#intentional = false;

    return new Promise<void>((t, c) => {
      this.#client.ConnectTo(this.#options.ip, this.#options.rack, this.#options.slot, (e: number) => {
        if (e) {
          this.#onDisconnected(false);

          const error = new Error(this.#client.ErrorText(e));

          this.emit('error', error);
          c(error);

          return;
        }

        if (!this.#intentional) {
          this.#onConnected();
        }

        t();
      });
    });
  }

  /**
   * Closes the TCP/S7 connection intentionally.
   *
   * - Immediately cancels any pending reconnect timer.
   * - Stops all DataBlock polling loops and health-check timers.
   * - Does **not** emit `'disconnected'` or start the reconnect loop.
   * - Safe to call in any state, including while a reconnect loop is active.
   */
  disconnect() {
    this.#intentional = true;

    this.#connection.state = 'disconnecting';

    this.#stop();

    this.#client.Disconnect();

    this.#connection.state = 'disconnected';
  }

  /**
   * Registers a {@link DataBlock} with this client.
   *
   * - If the client is already connected, the DataBlock's polling loop starts
   * immediately.
   * - On an unexpected disconnect, all registered DataBlocks are automatically
   * unsubscribed.
   * - On a successful reconnect, they are automatically re-subscribed.
   *
   * @param options - DataBlock configuration (DB number, tags, poll interval).
   * @returns The newly created {@link DataBlock} instance.
   *
   * @example
   * ```ts
   * const db = client.register({ dbNumber: 1, tags: [...] });
   * ```
   */
  register(options: DataBlockOptions) {
    const db = new DataBlock(this.#client, options);

    this.#data.db.add(db);

    if (this.#connection.state === 'connected') {
      db.subscribe();
    }

    return db;
  }

  /**
   * Unregisters a {@link DataBlock}, stopping its polling loop and removing
   * it from the auto-subscribe/unsubscribe lifecycle.
   */
  unregister(db: DataBlock) {
    db.unsubscribe();

    this.#data.db.delete(db);
  }
}
