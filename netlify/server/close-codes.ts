/**
 * WebSocket close codes used by the room server. The browser library imports
 * this file too, so both sides agree on what each one means.
 */
export const CLOSE_CODES = {
  /** Normal close requested by the client. */
  normal: 1000,
  /** Server is restarting or scaling down: reconnect at once. */
  restarting: 1012,
  /** Client stopped hearing from the server; set by the browser only. */
  heartbeatTimeout: 4000,
  /** A newer connection with the same clientId took over: do not reconnect. */
  replaced: 4001,
  /** Room has no free seat right now. */
  roomFull: 4002,
  /** Too many invalid messages. */
  misbehaving: 4003,
  /** Server cannot take the room right now. */
  unavailable: 4004,
  /**
   * The gift was deleted by its sender, and its room with it: do not reconnect.
   * (Browsers built before this code reconnect once and find an empty room.)
   */
  gone: 4005,
} as const;
