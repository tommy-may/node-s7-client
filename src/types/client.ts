import type { StatusValue } from '@/constants';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'disconnecting' | 'reconnecting';

export type PlcStatus = 'unknown' | 'stop' | 'run';

export type ClientEvents = {
  /**
   * Emitted when the TCP connection to the PLC is established.
   * Triggered both on the first connection and on every successful reconnect.
   */
  connected: [];

  /**
   * Emitted when the connection is lost unexpectedly (network
   * error, PLC power-off, cable unplugged).
   *
   * NOT emitted when disconnect() is called intentionally.
   */
  disconnected: [];

  /**
   * Emitted before each reconnection attempt.
   *
   * - `interval` — Milliseconds waited **before** each attempt fires.
   * - `attempt` — Attempt counter.
   */
  reconnecting: [{ interval: number; attempt: number }];

  /**
   * Emitted when the PLC operating mode changes
   * (run ↔ stop ↔ unknown).
   *
   * Requires the status poll to be active (enabled by default).
   */
  status: [status: PlcStatus];

  /**
   * Emitted for non-fatal errors (e.g. a single failed ReadArea).
   *
   * Fatal errors that break the connection always also
   * trigger `disconnected`.
   */
  error: [e: Error];
};

export type ClientOptions = {
  /**
   * Friendly name for logging.
   *
   * Defaults to `'local:${ip}'`.
   */
  name?: string;

  /**
   * PLC IP address.
   *
   * Defaults to `'127.0.0.1'`.
   */
  ip?: string;

  /**
   * PLC port.
   *
   * Defaults to `102`.
   */
  port?: number;

  /**
   * PLC rack number.
   *
   * Defaults to `0`.
   */
  rack?: number;

  /**
   * PLC slot number.
   *
   * Defaults to `1`.
   */
  slot?: number;

  /**
   * Automatically attempt to reconnect after an unexpected disconnection.
   *
   * Defaults to `true`.
   */
  reconnect?: boolean;

  /**
   * Base interval in milliseconds between reconnection attempts.
   *
   * Defaults to `3000`.
   */
  reconnectInterval?: number;

  /**
   * Maximum interval in milliseconds between reconnection attempts.
   *
   * Defaults to `60000`.
   */
  reconnectMaxInterval?: number;

  /**
   * How often (in milliseconds) to check whether the connection is still alive.
   *
   * Defaults to `2000`.
   */
  connectionCheckInterval?: number;

  /**
   * How often (in milliseconds) to poll the PLC operating status (run/stop).
   *
   * Set to `0` to disable status polling.
   *
   * Defaults to `5000`.
   */
  statusCheckInterval?: number;
};

export type ConnectionPolling = {
  /**
   * How often (in milliseconds) to check whether the connection is still alive.
   */
  pollInterval: number;

  /**
   * A reference to the active timer.
   */
  timeoutId: NodeJS.Timeout | undefined;

  /**
   * Current connection state.
   */
  state: ConnectionState;
};

export type StatusPolling = {
  /**
   * How often (in milliseconds) to poll the PLC operating status (run/stop).
   */
  pollInterval: number;

  /**
   * A reference to the active timer.
   */
  timeoutId: NodeJS.Timeout | undefined;

  /**
   * Raw S7 status code (0x00 / 0x04 / 0x08).
   */
  status: StatusValue;
};

export type Reconnect = {
  /**
   * Base interval in milliseconds between reconnection attempts.
   */
  interval: number;

  /**
   * Maximum interval in milliseconds between reconnection attempts.
   */
  maxInterval: number;

  /**
   * A reference to the active timer.
   */
  timeoutId: NodeJS.Timeout | undefined;

  /**
   * Automatically attempt to reconnect after an unexpected disconnection.
   */
  reconnect: boolean;
};
