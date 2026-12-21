import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";

import { YjsLibraryStores } from "../../../src/links/library/yjs";

interface Peers {
  webrtcPeers: string[];
  bcPeers: string[];
}

// y-webrtc allows one provider for each room in a process, so two real peers cannot meet in one test.
const providers = vi.hoisted(() => {
  class FakeProvider {
    static readonly made: FakeProvider[] = [];
    readonly room: string;
    readonly options: unknown;
    readonly destroy = vi.fn<() => void>();
    peers: (event: Peers) => void = () => {};

    constructor(room: string, _doc: unknown, options: unknown) {
      this.room = room;
      this.options = options;
      FakeProvider.made.push(this);
    }

    on(event: string, handler: (event: Peers) => void): void {
      if (event === "peers") this.peers = handler;
    }
  }
  return FakeProvider;
});

vi.mock("y-webrtc", () => ({ WebrtcProvider: providers }));

const stores = new YjsLibraryStores(["wss://signaling.example"]);

it("shares a library under a room and a key, and counts the peers of both kinds", () => {
  const store = stores.open(crypto.randomUUID());
  const onPeers = vi.fn<(count: number) => void>();

  store.share("room", "key", onPeers);

  const provider = providers.made.at(-1);
  expect(provider?.room).toBe("room");
  expect(provider?.options).toEqual({ signaling: ["wss://signaling.example"], password: "key" });
  provider?.peers({ webrtcPeers: ["a", "b"], bcPeers: ["c"] });
  expect(onPeers).toHaveBeenCalledExactlyOnceWith(3);
  store.close();
});

it("ends a sharing session before it starts the next one, and when the library closes", () => {
  const store = stores.open(crypto.randomUUID());
  store.share("first", "key", () => {});
  const first = providers.made.at(-1);
  store.share("second", "key", () => {});
  const second = providers.made.at(-1);

  expect(first?.destroy).toHaveBeenCalledOnce();
  expect(second?.destroy).not.toHaveBeenCalled();
  store.close();
  expect(second?.destroy).toHaveBeenCalledOnce();
});
