export const L1_MAX = 2000;
export const TRANS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LYRICS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createCacheStore(options = {}) {
  const dbName = options.dbName || "PolySubCacheV1";
  const l1Max = options.l1Max || L1_MAX;
  const idbImpl = options.indexedDB !== undefined ? options.indexedDB : (typeof indexedDB !== "undefined" ? indexedDB : null);

  class RecentMap extends Map {
    get(key) {
      const value = super.get(key);
      if (value !== undefined) {
        this.delete(key);
        this.set(key, value);
      }
      return value;
    }
  }
  const l1TransCache = new RecentMap();
  const l1LyricsCache = new RecentMap();
  let cacheDbPromise = null;
  let generation = 0;

  function openCacheDb() {
    if (cacheDbPromise) return cacheDbPromise;
    if (!idbImpl) {
      cacheDbPromise = Promise.resolve(null);
      return cacheDbPromise;
    }
    cacheDbPromise = new Promise((resolve) => {
      try {
        const req = idbImpl.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("translations")) {
            const st = db.createObjectStore("translations", { keyPath: "k" });
            st.createIndex("ts", "ts", { unique: false });
          }
          if (!db.objectStoreNames.contains("lyrics")) {
            const st2 = db.createObjectStore("lyrics", { keyPath: "k" });
            st2.createIndex("ts", "ts", { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return cacheDbPromise;
  }

  function l1Set(map, key, val) {
    map.delete(key);
    if (map.size >= l1Max) {
      map.delete(map.keys().next().value);
    }
    map.set(key, val);
  }

  async function idbGetMany(storeName, keys, ttlMs) {
    const out = new Map();
    const db = await openCacheDb();
    if (!db || keys.length === 0) return out;
    const now = Date.now();
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const store = tx.objectStore(storeName);
        tx.onabort = () => resolve(new Map());
        let pending = keys.length;
        keys.forEach((k) => {
          const req = store.get(k);
          req.onsuccess = () => {
            const rec = req.result;
            if (rec && now - (rec.ts || 0) <= ttlMs) {
              out.set(k, rec);
            }
            if (--pending === 0) resolve(out);
          };
          req.onerror = () => {
            if (--pending === 0) resolve(out);
          };
        });
      } catch {
        resolve(out);
      }
    });
  }

  // Count and trim inside the write transaction. A worker restart or a write
  // to a different store cannot postpone the cleanup.
  function trim(store, maxRecords, ttlMs) {
    const cutoff = Date.now() - ttlMs;
    const count = store.count();
    count.onsuccess = () => {
      let excess = count.result - maxRecords;
      const oldest = store.index("ts").openCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (!cursor || (excess <= 0 && cursor.value.ts >= cutoff)) return;
        cursor.delete();
        excess--;
        cursor.continue();
      };
    };
  }

  function write(db, names, update) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || new Error("Cache transaction failed"));
      try {
        update(tx);
      } catch (err) {
        tx.abort?.();
        reject(err);
      }
    });
  }

  async function pruneIdbStore(storeName, maxRecords) {
    const db = await openCacheDb();
    if (!db) return;
    const ttl = storeName === "lyrics" ? LYRICS_CACHE_TTL_MS : TRANS_CACHE_TTL_MS;
    await write(db, storeName, tx => trim(tx.objectStore(storeName), maxRecords, ttl));
  }

  async function idbPutMany(storeName, records, maxRecords) {
    const revision = generation;
    const db = await openCacheDb();
    if (!db || !records.length || revision !== generation) return;
    await write(db, storeName, tx => {
      const store = tx.objectStore(storeName);
      records.forEach(rec => store.put(rec));
      trim(store, maxRecords, storeName === "lyrics" ? LYRICS_CACHE_TTL_MS : TRANS_CACHE_TTL_MS);
    });
  }

  async function clearAllCaches() {
    generation++;
    l1TransCache.clear();
    l1LyricsCache.clear();
    const db = await openCacheDb();
    if (!db) {
      cacheDbPromise = null;
      throw new Error("Cannot open cache database");
    }
    await write(db, ["translations", "lyrics"], tx => {
      tx.objectStore("translations").clear();
      tx.objectStore("lyrics").clear();
    });
  }

  return {
    l1TransCache,
    l1LyricsCache,
    l1Set,
    openCacheDb,
    idbGetMany,
    idbPutMany,
    pruneIdbStore,
    clearAllCaches
  };
}
