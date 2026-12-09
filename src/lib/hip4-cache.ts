/** Small LRU with a TTL. Oldest insertion is dropped when the cap is hit. */
export function createLru(max: number, ttlMs: number) {
  const map = new Map<string, { at: number; value: unknown }>();
  return {
    get(key: string, now = Date.now()): unknown {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (now - hit.at >= ttlMs) {
        map.delete(key);
        return undefined;
      }
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key: string, value: unknown, now = Date.now()) {
      map.delete(key);
      map.set(key, { at: now, value });
      while (map.size > max) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    size() {
      return map.size;
    },
  };
}

/** Per-key and global windows. A rejected call does not consume a slot. */
export function createRateLimit(maxPerKey: number, globalMax: number, windowMs: number) {
  const keys = new Map<string, number[]>();
  let global: number[] = [];
  function prune(stamps: number[], now: number) {
    return stamps.filter((at) => now - at < windowMs);
  }
  return {
    allow(key: string, now = Date.now()): boolean {
      const recent = prune(keys.get(key) ?? [], now);
      const all = prune(global, now);
      if (recent.length >= maxPerKey || all.length >= globalMax) {
        keys.set(key, recent);
        global = all;
        return false;
      }
      recent.push(now);
      all.push(now);
      keys.set(key, recent);
      global = all;
      if (keys.size > 500) {
        for (const [name, stamps] of keys) {
          if (prune(stamps, now).length === 0) keys.delete(name);
        }
      }
      return true;
    },
  };
}
