const DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minute

export class SessionStore {
  constructor(ttlMs = DEFAULT_TTL_MS, { onExpire = null, cleanupIntervalMs = CLEANUP_INTERVAL_MS } = {}) {
    this.ttlMs = ttlMs;
    this.onExpire = onExpire;
    this.sessions = new Map();

    // Periodically purge expired sessions and notify on inactivity if configured
    this.cleanupTimer = setInterval(() => this.purgeExpired(), cleanupIntervalMs);
    this.cleanupTimer.unref?.();
  }

  get(key) {
    const entry = this.sessions.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.sessions.delete(key);
      this.onExpire?.(key, entry.data);
      return null;
    }

    entry.expiresAt = Date.now() + this.ttlMs;
    return entry.data;
  }

  set(key, data) {
    this.sessions.set(key, {
      data,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  clear(key) {
    this.sessions.delete(key);
  }

  purgeExpired() {
    const now = Date.now();
    for (const [key, entry] of this.sessions.entries()) {
      if (now > entry.expiresAt) {
        this.sessions.delete(key);
        this.onExpire?.(key, entry.data);
      }
    }
  }

  destroy() {
    clearInterval(this.cleanupTimer);
    this.sessions.clear();
  }
}
