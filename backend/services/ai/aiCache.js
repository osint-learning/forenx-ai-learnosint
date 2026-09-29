const crypto = require("crypto");

/*
|--------------------------------------------------------------------------
| ForenX AI - In-Memory Safe Deterministic Response Cache & Request Deduplicator
|--------------------------------------------------------------------------
|
| - Bounded memory cache with automatic TTL expiration (default 20 minutes)
| - Max 200 entries to prevent memory leaks
| - In-flight Promise deduplication to prevent concurrent duplicate Ollama runs
| - Safe deterministic key hashing
|
*/

class AiCache {
    constructor(maxEntries = 200, defaultTtlMs = 20 * 60 * 1000) {
        this.cache = new Map();
        this.inFlight = new Map();
        this.maxEntries = maxEntries;
        this.defaultTtlMs = defaultTtlMs;
    }

    createKey(namespace, payload) {
        const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
        const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
        return `${namespace}:${hash}`;
    }

    get(key) {
        const entry = this.cache.get(key);
        if (!entry) return null;

        if (Date.now() > entry.expiresAt) {
            this.cache.delete(key);
            return null;
        }

        return entry.data;
    }

    set(key, data, ttlMs = this.defaultTtlMs) {
        // Enforce max entries limit (FIFO eviction)
        if (this.cache.size >= this.maxEntries) {
            const firstKey = this.cache.keys().next().value;
            if (firstKey) this.cache.delete(firstKey);
        }

        this.cache.set(key, {
            data,
            expiresAt: Date.now() + ttlMs,
        });
    }

    delete(key) {
        this.cache.delete(key);
    }

    clear() {
        this.cache.clear();
        this.inFlight.clear();
    }

    // Wrap an async generator with caching + in-flight deduplication
    async wrap(key, fetchFn, ttlMs = this.defaultTtlMs) {
        // 1. Check existing cached response
        const cached = this.get(key);
        if (cached !== null && cached !== undefined) {
            return { fromCache: true, data: cached };
        }

        // 2. Check if identical request is already in-flight (prevents duplicate Ollama execution)
        if (this.inFlight.has(key)) {
            const data = await this.inFlight.get(key);
            return { fromCache: true, data };
        }

        // 3. Execute request
        const promise = (async () => {
            try {
                const data = await fetchFn();
                if (data && data.success !== false) {
                    this.set(key, data, ttlMs);
                }
                return data;
            } finally {
                this.inFlight.delete(key);
            }
        })();

        this.inFlight.set(key, promise);
        const result = await promise;
        return { fromCache: false, data: result };
    }
}

const aiCacheInstance = new AiCache();

module.exports = {
    aiCache: aiCacheInstance,
};
