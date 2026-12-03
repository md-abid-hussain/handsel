/**
 * Storage for gifts and their media. Everything goes through `BlobsBackend`,
 * so tests use the in-memory one and the app survives Blobs being missing.
 *
 * JSON records carry a version tag (the Blobs ETag) so state changes such as
 * a redeemed coupon can be written only if nobody changed the record since it
 * was read; that keeps them correct even with more than one server instance.
 */
import { getStore } from "@netlify/blobs";

export type WriteCondition = { ifMatch: string } | { ifNew: true };

export interface Versioned {
  value: unknown;
  /** Changes on every write; null when the backend cannot tell. */
  etag: string | null;
}

export type BlobMetadata = Record<string, string | number | boolean>;

export interface BlobsBackend {
  getJSON(key: string): Promise<Versioned | null>;
  /** Returns false when a condition was given and not met; nothing was written then. */
  setJSON(key: string, value: unknown, condition?: WriteCondition): Promise<boolean>;
  getBytes(key: string): Promise<Uint8Array | null>;
  setBytes(key: string, bytes: Uint8Array, metadata?: BlobMetadata): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys starting with `prefix`. */
  list(prefix: string): Promise<string[]>;
}

/** Throws when the Netlify Blobs environment is missing (outside the runtime). */
export function netlifyBlobs(name: string): BlobsBackend {
  const store = getStore({ name, consistency: "strong" });
  const options = (condition?: WriteCondition) =>
    condition === undefined ? {} : "ifNew" in condition ? { onlyIfNew: true } : { onlyIfMatch: condition.ifMatch };
  return {
    async getJSON(key) {
      const found = await store.getWithMetadata(key, { type: "json" });
      return found ? { value: found.data as unknown, etag: found.etag ?? null } : null;
    },
    async setJSON(key, value, condition) {
      const result = await store.setJSON(key, value, options(condition));
      return result.modified;
    },
    async getBytes(key) {
      const data = await store.get(key, { type: "arrayBuffer" });
      return data ? new Uint8Array(data) : null;
    },
    async setBytes(key, bytes, metadata) {
      // Copy into a plain ArrayBuffer of exactly the file's length.
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      await store.set(key, buffer, metadata ? { metadata } : {});
    },
    delete: (key) => store.delete(key),
    async list(prefix) {
      const keys: string[] = [];
      for await (const page of store.list({ prefix, paginate: true })) for (const blob of page.blobs) keys.push(blob.key);
      return keys;
    },
  };
}

interface MemoryEntry {
  json?: string;
  bytes?: Uint8Array;
  metadata?: BlobMetadata;
  etag: string;
}

/** Blobs in this process's memory: the fallback, and the fake used by tests. */
export class MemoryBlobs implements BlobsBackend {
  readonly entries = new Map<string, MemoryEntry>();
  private version = 0;
  /** Test switches: make the next operations of a kind fail. */
  failReads = false;
  failWrites = false;
  writes = 0;
  /** Bounds memory when used as a fallback; oldest entries go first. */
  private readonly maxEntries: number;

  constructor(maxEntries = Number.POSITIVE_INFINITY) {
    this.maxEntries = maxEntries;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  async getJSON(key: string): Promise<Versioned | null> {
    this.checkRead();
    const entry = this.entries.get(key);
    if (entry?.json === undefined) return null;
    return { value: JSON.parse(entry.json) as unknown, etag: entry.etag };
  }

  async setJSON(key: string, value: unknown, condition?: WriteCondition): Promise<boolean> {
    this.checkWrite();
    const existing = this.entries.get(key);
    if (condition && "ifNew" in condition && existing) return false;
    if (condition && "ifMatch" in condition && existing?.etag !== condition.ifMatch) return false;
    this.put(key, { json: JSON.stringify(value), etag: this.nextTag() });
    return true;
  }

  async getBytes(key: string): Promise<Uint8Array | null> {
    this.checkRead();
    const bytes = this.entries.get(key)?.bytes;
    return bytes ? bytes.slice() : null;
  }

  async setBytes(key: string, bytes: Uint8Array, metadata?: BlobMetadata): Promise<void> {
    this.checkWrite();
    this.put(key, { bytes: bytes.slice(), metadata, etag: this.nextTag() });
  }

  async delete(key: string): Promise<void> {
    this.checkWrite();
    this.entries.delete(key);
  }

  async list(prefix: string): Promise<string[]> {
    this.checkRead();
    return [...this.entries.keys()].filter((k) => k.startsWith(prefix));
  }

  private put(key: string, entry: MemoryEntry): void {
    this.writes++;
    this.entries.delete(key);
    this.entries.set(key, entry);
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(oldest);
    }
  }

  private nextTag(): string {
    return `m${++this.version}`;
  }

  private checkRead(): void {
    if (this.failReads) throw new Error("read failed");
  }

  private checkWrite(): void {
    if (this.failWrites) throw new Error("write failed");
  }
}

export interface ResilientOptions {
  /** Creates the real backend on first use; may throw outside the Netlify runtime. */
  primary: () => BlobsBackend;
  /** Shown once per kind of failure. */
  label: string;
  warn?: (message: string, error: unknown) => void;
  memoryLimit?: number;
}

/**
 * Uses the real Blobs store, and keeps working from memory when it cannot:
 * if the store cannot be created at all, everything lives in memory; if one
 * write fails, that key lives in memory (and is read from there) until the
 * process restarts. A failed read counts as "not found".
 */
export class ResilientBlobs implements BlobsBackend {
  private readonly makePrimary: () => BlobsBackend;
  private readonly label: string;
  private readonly warn: (message: string, error: unknown) => void;
  private readonly memory: MemoryBlobs;
  private primary: BlobsBackend | null = null;
  private failed = false;
  private readonly warned = new Set<string>();

  constructor(options: ResilientOptions) {
    this.makePrimary = options.primary;
    this.label = options.label;
    this.memory = new MemoryBlobs(options.memoryLimit ?? 2000);
    this.warn =
      options.warn ??
      ((message, error) => console.warn(message, error instanceof Error ? `${error.name}: ${error.message}` : error));
  }

  /** False when everything is kept in this process's memory. */
  isDurable(): boolean {
    return this.real() !== null;
  }

  async getJSON(key: string): Promise<Versioned | null> {
    if (this.memory.has(key)) return this.memory.getJSON(key);
    return this.read("read", (p) => p.getJSON(key), null);
  }

  async setJSON(key: string, value: unknown, condition?: WriteCondition): Promise<boolean> {
    const primary = this.memory.has(key) ? null : this.real();
    if (primary) {
      try {
        return await primary.setJSON(key, value, condition);
      } catch (error) {
        this.warnOnce("write", error);
      }
    }
    // A conditional write that fell back to memory cannot know the stored tag; write it plainly.
    return this.memory.setJSON(key, value, condition && "ifMatch" in condition && !this.memory.has(key) ? undefined : condition);
  }

  async getBytes(key: string): Promise<Uint8Array | null> {
    if (this.memory.has(key)) return this.memory.getBytes(key);
    return this.read("read", (p) => p.getBytes(key), null);
  }

  async setBytes(key: string, bytes: Uint8Array, metadata?: BlobMetadata): Promise<void> {
    const primary = this.real();
    if (primary) {
      try {
        await primary.setBytes(key, bytes, metadata);
        return;
      } catch (error) {
        this.warnOnce("write", error);
      }
    }
    await this.memory.setBytes(key, bytes, metadata);
  }

  async delete(key: string): Promise<void> {
    await this.memory.delete(key);
    const primary = this.real();
    if (!primary) return;
    try {
      await primary.delete(key);
    } catch (error) {
      this.warnOnce("delete", error);
    }
  }

  async list(prefix: string): Promise<string[]> {
    const local = await this.memory.list(prefix);
    const remote = await this.read("list", (p) => p.list(prefix), [] as string[]);
    return [...new Set([...remote, ...local])];
  }

  private async read<T>(kind: string, op: (primary: BlobsBackend) => Promise<T>, fallback: T): Promise<T> {
    const primary = this.real();
    if (!primary) return fallback;
    try {
      return await op(primary);
    } catch (error) {
      this.warnOnce(kind, error);
      return fallback;
    }
  }

  private real(): BlobsBackend | null {
    if (this.primary || this.failed) return this.primary;
    try {
      this.primary = this.makePrimary();
    } catch (error) {
      this.failed = true;
      this.warnOnce("init", error);
    }
    return this.primary;
  }

  private warnOnce(kind: string, error: unknown): void {
    if (this.warned.has(kind)) return;
    this.warned.add(kind);
    const what = kind === "init" ? "unavailable; keeping data in memory only" : `${kind} failed; falling back to memory`;
    this.warn(`[${this.label}] Netlify Blobs ${what}`, error);
  }
}
