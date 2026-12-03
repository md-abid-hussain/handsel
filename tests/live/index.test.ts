import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as live from "../../src/live/index.ts";
import { useRoom } from "../../src/live/index.ts";

describe("src/live entry", () => {
  it("imports under Node without touching window and exports the contract", () => {
    expect(typeof window).toBe("undefined");
    expect(Object.keys(live).sort()).toEqual(["createRoom", "createRoomConnection", "getClientId", "useRoom"]);
  });

  it("useRoom renders a stable idle state before its effect runs", () => {
    const seen: string[] = [];
    function Probe({ on }: { on: boolean }) {
      const state = useRoom(on ? { roomId: "abcdefghjk", role: "watcher", name: "W" } : null);
      seen.push(`${state.status}:${state.room === null}`);
      return null;
    }
    renderToString(createElement(Probe, { on: true }));
    renderToString(createElement(Probe, { on: false }));
    expect(seen).toEqual(["connecting:true", "closed:true"]);
  });
});
