import {
  getContext,
  getWebSockets,
  onHealthCheck,
  onShutdown,
  upgradeWebSocket,
  type Config,
} from "@netlify/server";
import { CLOSE_CODES } from "./close-codes.ts";
import { netlifyBlobsBackend } from "./blob-backend.ts";
import { BlobsRoomStore } from "./blobs-room-store.ts";
import { RoomHub } from "./hub.ts";
import { createApp } from "./routes.ts";
import { createGiftsApp, GiftStore, netlifyBlobs, ResilientBlobs } from "./gifts/index.ts";
import { createSendersApp } from "./senders/index.ts";

/** Assumed socket capacity of one instance, for the utilization report. */
const SOCKET_CAPACITY = 200;

// The Blobs client is created on first use, inside a request; if Blobs is
// unavailable the store warns once and keeps rooms in memory.
const store = new BlobsRoomStore({ backend: () => netlifyBlobsBackend("rooms") });
const hub = new RoomHub({ store });

const app = createApp({
  hub,
  // The platform pings every 30 s and drops clients that stop answering.
  upgrade: (request) => upgradeWebSocket(request, { idleTimeout: 30 }),
  region: () => {
    try {
      return getContext().server?.region ?? null;
    } catch {
      return null;
    }
  },
});

// Gifts, and the senders' lists that point at them, share one gifts store.
const giftBlobs = new ResilientBlobs({ primary: () => netlifyBlobs("gifts"), label: "gifts" });

// Making, saving and loading gifts. Redeemed coupons and unlocked tickets are
// also logged in the gift's live room (same id), so the giver sees them; a
// deleted gift takes its room with it.
app.route(
  "/api/gifts",
  createGiftsApp({
    giftBlobs,
    onRoomEvent: (roomId, event) => hub.addServerEvent(roomId, event),
    onGiftDeleted: (giftId) => hub.deleteRoom(giftId),
  }),
);

// Sender codes: bring back the list of gifts a sender has made, on another browser.
app.route("/api/senders", createSendersApp({ gifts: new GiftStore({ backend: giftBlobs }) }));

onShutdown(async ({ drained }) => {
  // Save everything before telling clients to move, so the next instance
  // loads the latest log. 1012 makes them reconnect at once.
  await hub.shutdown();
  for (const socket of getWebSockets()) socket.close(CLOSE_CODES.restarting, "Server restarting");
  await drained;
  await store.flush();
});

onHealthCheck(() => {
  const { rooms, liveRooms, sockets, durable } = hub.stats();
  return {
    utilization: { websockets: Math.min(1, sockets / SOCKET_CAPACITY) },
    namedMetrics: { rooms, live_rooms: liveRooms, sockets, durable: durable ? 1 : 0 },
  };
});

export const config: Config = { path: "/api/*" };

export default app;
