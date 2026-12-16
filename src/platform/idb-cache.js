export const L1_MAX = 2000;
export const TRANS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LYRICS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createCacheStore(options = {}) {
  const dbName = options.dbName || "PolySubCacheV1";
  const l1Max = options.l1Max || L1_MAX;
  const idbImpl = options.indexedDB !== undefined ? options.indexedDB : (typeof indexedDB !== "undefined" ? indexedDB : null);

  const l1TransCache = new Map();
  const l1LyricsCache = new Map();
  let cacheDbPromise = null;
  let writeOpsSincePrune = 0;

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

  async function pruneIdbStore(storeName, maxRecords) {
    const db = await openCacheDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        const countReq = store.count();
        countReq.onsuccess = () => {
          const excess = (countReq.result || 0) - maxRecords;
          if (excess <= 0) {
            resolve();
            return;
          }
          let removed = 0;
          const idx = store.index("ts");
          const curReq = idx.openCursor();
          curReq.onsuccess = () => {
            const cursor = curReq.result;
            if (cursor && removed < excess) {
              cursor.delete();
              removed++;
              cursor.continue();
            }
          };
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function idbPutMany(storeName, records, maxRecords) {
    const db = await openCacheDb();
    if (!db || records.length === 0) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        records.forEach((rec) => store.put(rec));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
    writeOpsSincePrune += records.length;
    if (writeOpsSincePrune >= 200) {
      writeOpsSincePrune = 0;
      pruneIdbStore(storeName, maxRecords).catch(() => {});
    }
  }

  async function clearAllCaches() {
    l1TransCache.clear();
    l1LyricsCache.clear();
    const db = await openCacheDb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(["translations", "lyrics"], "readwrite");
        tx.objectStore("translations").clear();
        tx.objectStore("lyrics").clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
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
