/**
 * A small insertion-ordered LRU on top of Map: `get` refreshes recency, `set` evicts the oldest
 * entry past `capacity`. Holds each thread's minted tokens so a user who comes back within the
 * window is not re-signed, while the bound keeps five million identities from becoming five
 * million strings in memory.
 * @template K, V
 */
export class LruCache {
  /** @param {number} capacity */
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('LruCache: capacity must be a positive integer');
    this.capacity = capacity;
    /** @type {Map<K, V>} */
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get size() {
    return this.map.size;
  }

  /**
   * @param {K} key
   * @returns {V | undefined}
   */
  get(key) {
    const value = this.map.get(key);
    if (value === undefined) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  /**
   * @param {K} key
   * @param {V} value
   */
  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.capacity) {
      const oldest = this.map.keys().next();
      if (!oldest.done) this.map.delete(oldest.value);
    }
  }

  /** @param {K} key */
  has(key) {
    return this.map.has(key);
  }
}
