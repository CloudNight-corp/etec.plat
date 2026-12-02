import Redis from 'ioredis';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number | null;
}

const globalForCache = globalThis as unknown as {
  redisClient?: Redis | null;
  memoryCache?: Map<string, MemoryCacheEntry>;
};

const memoryStore = globalForCache.memoryCache ?? new Map<string, MemoryCacheEntry>();
if (!globalForCache.memoryCache) {
  globalForCache.memoryCache = memoryStore;
}

export function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;

  if (globalForCache.redisClient !== undefined) {
    return globalForCache.redisClient;
  }

  try {
    const client = new Redis(url, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
    });
    client.on('error', (err) => {
      console.warn('[Redis] connection warning:', err.message);
    });
    globalForCache.redisClient = client;
    return client;
  } catch {
    globalForCache.redisClient = null;
    return null;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      // Fall back to memory store
    }
  }

  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return JSON.parse(entry.value) as T;
}

export async function cacheSet(
  key: string,
  value: unknown,
  ttlSeconds = 300
): Promise<void> {
  const serialized = JSON.stringify(value);
  const redis = getRedisClient();
  if (redis) {
    try {
      if (ttlSeconds > 0) {
        await redis.set(key, serialized, 'EX', ttlSeconds);
      } else {
        await redis.set(key, serialized);
      }
      return;
    } catch {
      // Fall back to memory store
    }
  }

  memoryStore.set(key, {
    value: serialized,
    expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
}

export async function cacheDel(keyOrPrefix: string, isPrefix = false): Promise<void> {
  const redis = getRedisClient();
  if (redis) {
    try {
      if (!isPrefix) {
        await redis.del(keyOrPrefix);
      } else {
        const keys = await redis.keys(`${keyOrPrefix}*`);
        if (keys.length > 0) await redis.del(...keys);
      }
    } catch {
      // Ignore fallback
    }
  }

  if (!isPrefix) {
    memoryStore.delete(keyOrPrefix);
  } else {
    for (const k of memoryStore.keys()) {
      if (k.startsWith(keyOrPrefix)) memoryStore.delete(k);
    }
  }
}
