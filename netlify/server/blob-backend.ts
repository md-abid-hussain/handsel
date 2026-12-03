/**
 * The only file that touches `@netlify/blobs`. Everything else talks to the
 * minimal `BlobBackend` interface, so tests can use an in-memory fake.
 */
import { getStore } from "@netlify/blobs";

export interface BlobBackend {
  /** Parsed JSON, or null when the key does not exist. */
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Throws when the Netlify Blobs environment is missing (outside the runtime). */
export function netlifyBlobsBackend(name: string): BlobBackend {
  const store = getStore({ name, consistency: "strong" });
  return {
    get: async (key) => (await store.get(key, { type: "json" })) as unknown,
    set: async (key, value) => {
      await store.setJSON(key, value);
    },
    delete: (key) => store.delete(key),
  };
}
