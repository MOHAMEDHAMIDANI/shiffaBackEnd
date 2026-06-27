/**
 * ============================================================================
 * In-Memory Cache Service — Drop-in replacement for Redis cache operations
 * ============================================================================
 *
 * Replaces Redis CACHE client with a simple in-memory Map + TTL approach.
 * Supports all the Redis-like operations used throughout the codebase:
 *   get, set, setex, del, exists, incr, expire, keys, sadd, smembers, srem
 *
 * TRADEOFF: Data is lost on restart (acceptable for caches, OTP attempts,
 * dedup keys, etc.). For production with multiple instances, consider
 * Redis or a shared cache layer.
 * ============================================================================
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

interface CacheEntry {
  value: string;
  expiresAt: number | null; // ms timestamp, null = no expiry
}

@Injectable()
export class MemoryCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(MemoryCacheService.name);
  private readonly store = new Map<string, CacheEntry>();
  private readonly sets = new Map<string, Set<string>>();
  private readonly setExpiries = new Map<string, number>(); // TTL tracking for sets
  private cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    // Periodic cleanup of expired entries every 60 seconds
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000);
    this.logger.log(
      'MemoryCacheService initialized (in-memory cache, no Redis)',
    );
  }

  onModuleDestroy() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    this.store.clear();
    this.sets.clear();
    this.setExpiries.clear();
  }

  // ── Core KV Operations ──────────────────────────────────────────────

  /**
   * GET key — returns null if key doesn't exist or is expired
   */
  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  /**
   * SET key value [EX seconds] [NX]
   * Supports Redis-style overloaded args:
   *   set(key, value)
   *   set(key, value, 'EX', seconds)
   *   set(key, value, 'EX', seconds, 'NX')
   * Returns 'OK' on success, null if NX and key exists
   */
  async set(
    key: string,
    value: string,
    ...args: any[]
  ): Promise<string | null> {
    let ttlSeconds: number | null = null;
    let nx = false;

    for (let i = 0; i < args.length; i++) {
      const arg = typeof args[i] === 'string' ? args[i].toUpperCase() : args[i];
      if (arg === 'EX' && i + 1 < args.length) {
        ttlSeconds = Number(args[i + 1]);
        i++;
      } else if (arg === 'NX') {
        nx = true;
      }
    }

    if (nx) {
      const existing = await this.get(key);
      if (existing !== null) return null;
    }

    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : null;
    this.store.set(key, { value, expiresAt });
    return 'OK';
  }

  /**
   * SETEX key seconds value
   */
  async setex(key: string, seconds: number, value: string): Promise<string> {
    const expiresAt = Date.now() + seconds * 1000;
    this.store.set(key, { value, expiresAt });
    return 'OK';
  }

  /**
   * DEL key(s) — deletes one or more keys, returns number deleted
   */
  async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const key of keys) {
      if (this.store.delete(key)) count++;
      if (this.sets.delete(key)) count++;
      this.setExpiries.delete(key);
    }
    return count;
  }

  /**
   * EXISTS key — returns 1 if exists, 0 otherwise
   */
  async exists(key: string): Promise<number> {
    const val = await this.get(key);
    return val !== null ? 1 : 0;
  }

  /**
   * INCR key — increment numeric value; initialize to 1 if not present
   */
  async incr(key: string): Promise<number> {
    const current = await this.get(key);
    const newVal = current ? parseInt(current, 10) + 1 : 1;
    // Preserve existing TTL
    const entry = this.store.get(key);
    this.store.set(key, {
      value: String(newVal),
      expiresAt: entry?.expiresAt ?? null,
    });
    return newVal;
  }

  /**
   * EXPIRE key seconds — set TTL on existing key
   */
  async expire(key: string, seconds: number): Promise<number> {
    const entry = this.store.get(key);
    if (!entry) {
      // check sets
      const setEntry = this.sets.get(key);
      if (setEntry) {
        this.setExpiries.set(key, Date.now() + seconds * 1000);
        return 1;
      }
      return 0;
    }
    entry.expiresAt = Date.now() + seconds * 1000;
    return 1;
  }

  /**
   * KEYS pattern — simple glob-style pattern matching
   * Supports basic patterns: prefix*, *suffix, *contains*
   */
  async keys(pattern: string): Promise<string[]> {
    const now = Date.now();
    const results: string[] = [];
    const regex = new RegExp(
      '^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
    );

    for (const [key, entry] of this.store) {
      if (entry.expiresAt && now > entry.expiresAt) {
        this.store.delete(key);
        continue;
      }
      if (regex.test(key)) {
        results.push(key);
      }
    }
    return results;
  }

  // ── Set Operations ──────────────────────────────────────────────────

  /**
   * SADD key member [member ...] — add members to a set
   */
  async sadd(key: string, ...members: string[]): Promise<number> {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set<string>();
      this.sets.set(key, set);
    }
    let added = 0;
    for (const member of members) {
      if (!set.has(member)) {
        set.add(member);
        added++;
      }
    }
    return added;
  }

  /**
   * SMEMBERS key — get all members of a set
   */
  async smembers(key: string): Promise<string[]> {
    // Check expiry
    const expiry = this.setExpiries.get(key);
    if (expiry && Date.now() > expiry) {
      this.sets.delete(key);
      this.setExpiries.delete(key);
      return [];
    }
    const set = this.sets.get(key);
    return set ? Array.from(set) : [];
  }

  /**
   * SREM key member [member ...] — remove members from a set
   */
  async srem(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key);
    if (!set) return 0;
    let removed = 0;
    for (const member of members) {
      if (set.delete(member)) removed++;
    }
    if (set.size === 0) {
      this.sets.delete(key);
      this.setExpiries.delete(key);
    }
    return removed;
  }

  // ── Pub/Sub stubs (for RealtimeBroker compatibility) ─────────────────

  /**
   * PUBLISH channel payload — in single-process, use EventEmitter instead
   */
  async publish(channel: string, payload: string): Promise<number> {
    // No-op in single-process mode; RealtimeBroker will be migrated to EventEmitter
    return 0;
  }

  // ── Internal Helpers ──────────────────────────────────────────────

  private cleanup() {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, entry] of this.store) {
      if (entry.expiresAt && now > entry.expiresAt) {
        this.store.delete(key);
        cleaned++;
      }
    }

    for (const [key, expiry] of this.setExpiries) {
      if (now > expiry) {
        this.sets.delete(key);
        this.setExpiries.delete(key);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger.debug(`Cache cleanup: removed ${cleaned} expired entries`);
    }
  }
}
