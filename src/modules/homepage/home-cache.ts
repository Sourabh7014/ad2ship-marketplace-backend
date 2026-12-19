import { Injectable, Logger } from '@nestjs/common';

interface Entry {
  value?: unknown;
  /** Fresh until then. */
  expiresAt: number;
  loadedAt: number;
  loading?: Promise<unknown>;
}

/** Entries kept; the least recently used go first. */
const MAX_ENTRIES = 300;
/** When a reload fails, an old value may still be served this long after it was loaded. */
const STALE_MS = 5 * 60_000;

/**
 * A small in-process cache for public homepage content. Every instance has its own, which is safe
 * because the keys carry the live version and the last change of the shared content (read from the
 * database on every request): after a publish or an edit the old key is simply not asked for again.
 *
 * Callers asking for the same key at once share one load. Nothing about a shopper may go in here.
 */
@Injectable()
export class HomeCache {
  private readonly logger = new Logger(HomeCache.name);
  private readonly entries = new Map<string, Entry>();

  async get<T>(
    key: string,
    load: () => Promise<{ value: T; ttlMs: number }>,
    now: () => number = Date.now,
  ): Promise<T> {
    const entry = this.entries.get(key);
    if (entry?.loading) return entry.loading as Promise<T>;
    if (entry && entry.expiresAt > now()) {
      // Map keeps insertion order: putting it back last makes the first one the oldest.
      this.entries.delete(key);
      this.entries.set(key, entry);
      return entry.value as T;
    }

    const loading = load().then(
      ({ value, ttlMs }) => {
        const loadedAt = now();
        this.entries.delete(key);
        this.entries.set(key, { value, loadedAt, expiresAt: loadedAt + ttlMs });
        this.trim();
        return value;
      },
      (err: unknown) => {
        this.entries.delete(key);
        if (entry && now() - entry.loadedAt < STALE_MS) {
          this.logger.warn(
            `Serving the previous homepage content, reload failed: ${err instanceof Error ? err.message : String(err)}`,
          );
          this.entries.set(key, { ...entry, loading: undefined });
          return entry.value as T;
        }
        throw err;
      },
    );
    this.entries.set(key, {
      ...(entry ?? { expiresAt: 0, loadedAt: 0 }),
      loading,
    });
    return loading;
  }

  private trim(): void {
    for (const key of this.entries.keys()) {
      if (this.entries.size <= MAX_ENTRIES) return;
      this.entries.delete(key);
    }
  }
}
