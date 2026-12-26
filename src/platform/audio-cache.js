const WEEK = 7 * 86400000;

export async function clipKey(profile, text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([1, profile, text])));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

// Keep the compressed bytes separate from metadata so pruning never reads all clips.
export function createAudioCache(factory = globalThis.indexedDB) {
  let pending;
  function open() {
    if (!pending) pending = new Promise((resolve, reject) => {
      const req = factory.open("PolySubAudioCacheV1", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("clips");
        req.result.createObjectStore("metadata", { keyPath: "key" });
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); pending = null; };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    }).catch(err => { pending = null; throw err; });
    return pending;
  }

  async function transact(task) {
    if (!factory) return;
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["clips", "metadata"], "readwrite");
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error || new Error("Cache aborted"));
      task(tx.objectStore("clips"), tx.objectStore("metadata"), data => { value = data; });
    });
  }

  function get(key) {
    return transact((clips, meta, done) => {
      const req = meta.get(key);
      req.onsuccess = () => {
        const record = req.result;
        if (!record) return;
        if (Date.now() - record.created >= WEEK) {
          clips.delete(key);
          meta.delete(key);
          return;
        }
        meta.put({ ...record, used: Date.now() });
        const data = clips.get(key);
        data.onsuccess = () => done(data.result);
      };
    });
  }

  function put(key, data, limitMB, signal) {
    return transact((clips, meta) => {
      if (signal.aborted) return;
      const now = Date.now();
      clips.put(data, key);
      meta.put({ key, used: now, created: now, size: data.bytes.byteLength });
      const req = meta.getAll();
      req.onsuccess = () => {
        for (const id of expiredKeys(req.result, limitMB, now)) {
          clips.delete(id);
          meta.delete(id);
        }
      };
    });
  }
  const clear = () => transact((clips, meta) => { clips.clear(); meta.clear(); });
  return { get, put, clear };
}

export function expiredKeys(records, limitMB, now) {
  const remove = [];
  let count = 0, size = 0;
  for (const row of records.sort((a, b) => b.used - a.used)) {
    if (now - row.created >= WEEK || ++count > 1000 || (size += row.size) > limitMB * 1024 ** 2) {
      remove.push(row.key);
    }
  }
  return remove;
}
