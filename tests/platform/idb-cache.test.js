const test = require("node:test");
const assert = require("node:assert/strict");

function createFakeIndexedDB() {
  const stores = { translations: new Map(), lyrics: new Map() };
  const makeReq = (value) => {
    const req = { result: value, onsuccess: null, onerror: null };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  };
  const db = {
    objectStoreNames: { contains: (n) => Boolean(stores[n]) },
    createObjectStore: (n) => {
      stores[n] = new Map();
      return { createIndex: () => {} };
    },
    transaction: (names) => {
      const tx = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: (name) => ({
          get: (k) => makeReq(stores[name].get(k)),
          put: (rec) => { stores[name].set(rec.k, rec); },
          clear: () => { stores[name].clear(); },
          count: () => makeReq(stores[name].size),
          index: () => ({
            openCursor: () => {
              const entries = [...stores[name].entries()].sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));
              let i = 0;
              const req = { result: null, onsuccess: null };
              const step = () => {
                if (i >= entries.length) {
                  req.result = null;
                  req.onsuccess && req.onsuccess();
                  return;
                }
                const [k, v] = entries[i++];
                req.result = {
                  value: v,
                  delete: () => stores[name].delete(k),
                  continue: () => queueMicrotask(step)
                };
                req.onsuccess && req.onsuccess();
              };
              queueMicrotask(step);
              return req;
            }
          })
        })
      };
      queueMicrotask(() => tx.oncomplete && tx.oncomplete());
      return tx;
    }
  };
  return {
    stores,
    indexedDB: {
      open: () => makeReq(db)
    }
  };
}

test("PR-3 Platform idb-cache handles L1 LRU eviction, IDB TTL filtering, pruning, and clearAll", async () => {
  const { createCacheStore } = await import("../../src/platform/idb-cache.js");
  const { indexedDB, stores } = createFakeIndexedDB();
  const cache = createCacheStore({ l1Max: 2, indexedDB });

  cache.l1Set(cache.l1TransCache, "a", 1);
  cache.l1Set(cache.l1TransCache, "b", 2);
  cache.l1Set(cache.l1TransCache, "c", 3);
  assert.equal(cache.l1TransCache.has("a"), false);
  assert.equal(cache.l1TransCache.get("c"), 3);

  const now = Date.now();
  await cache.idbPutMany("translations", [
    { k: "fresh", t: "mới", ts: now },
    { k: "stale", t: "cũ", ts: now - 40 * 24 * 60 * 60 * 1000 }
  ], 10);

  const hits = await cache.idbGetMany("translations", ["fresh", "stale"], 30 * 24 * 60 * 60 * 1000);
  assert.equal(hits.has("fresh"), true);
  assert.equal(hits.has("stale"), false);

  await cache.pruneIdbStore("translations", 1);
  assert.equal(stores.translations.size, 1);
  assert.equal(stores.translations.has("fresh"), true);

  await cache.clearAllCaches();
  assert.equal(cache.l1TransCache.size, 0);
  assert.equal(stores.translations.size, 0);
});

test("A25 cache survives alternating writes, respects reads and rejects failed clears", async () => {
  const { createCacheStore } = await import("../../src/platform/idb-cache.js");
  const { indexedDB, stores } = createFakeIndexedDB();
  let cache = createCacheStore({indexedDB, l1Max:2});
  for (const k of ["a","b"]) cache.l1Set(cache.l1TransCache,k,1);
  cache.l1TransCache.get("a");
  cache.l1Set(cache.l1TransCache,"c",1);
  assert.equal(cache.l1TransCache.has("b"),false);
  for (let pass=0;pass<2;pass++) {
    cache = createCacheStore({indexedDB});
    const batch = Array.from({length:199}, (_,i)=>({ k:pass*199+i, ts:Date.now()+i }));
    await cache.idbPutMany("translations",batch,190);
    await cache.idbPutMany("lyrics",[{k:pass,ts:Date.now()}],1);
    await new Promise(r=>setImmediate(r));
    assert.equal(stores.translations.size,190);
    assert.equal(stores.lyrics.size,1);
  }
  const db = await cache.openCacheDb();
  db.transaction = () => {
    const tx={objectStore:()=>({clear(){}})};
    queueMicrotask(()=>tx.onabort());
    return tx;
  };
  await assert.rejects(cache.clearAllCaches(), /transaction failed/);
  await assert.rejects(createCacheStore({indexedDB:null}).clearAllCaches(), /Cannot open/);
});
