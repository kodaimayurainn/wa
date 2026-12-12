const DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

export class SessionStore {
  constructor(ttlMs = DEFAULT_TTL_MS) {
    this.ttlMs = ttlMs;
    this.sessions = new Map();

    // Periodically purge expired sessions so memory stays bounded in production
    this.cleanupTimer = setInterval(() => this.purgeExpired(), CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref?.();
  }

  get(key) {
    const entry = this.sessions.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.sessions.delete(key);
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
      }
    }
  }

  destroy() {
    clearInterval(this.cleanupTimer);
    this.sessions.clear();
  }
}
