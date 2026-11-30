/* Tiny IndexedDB wrapper. All data lives only on this device. */
const DB = (() => {
  const NAME = 'lesson-log';
  const VERSION = 1;
  const STORES = ['students', 'lessons', 'payments', 'meta'];
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then(r => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction aborted'));
    });
  }

  function all(store) {
    return tx(store, 'readonly', s => new Promise((res, rej) => {
      const r = s.getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  }
  const put = (store, obj) => tx(store, 'readwrite', s => { s.put(obj); return obj; });
  const del = (store, id) => tx(store, 'readwrite', s => { s.delete(id); });

  async function putMany(store, objs) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      for (const o of objs) s.put(o);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  }

  /* Several puts/deletes across stores in ONE transaction: all or nothing. */
  async function batch({ put = {}, del: dels = {} }) {
    const db = await open();
    const names = [...new Set([...Object.keys(put), ...Object.keys(dels)])];
    return new Promise((resolve, reject) => {
      const t = db.transaction(names, 'readwrite');
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Not saved'));
      try {
        for (const [n, objs] of Object.entries(put)) for (const o of objs) t.objectStore(n).put(o);
        for (const [n, ids] of Object.entries(dels)) for (const id of ids) t.objectStore(n).delete(id);
      } catch (e) { t.abort(); reject(e); }
    });
  }

  /* Replace everything at once (used when restoring a backup). */
  async function replaceAll(data) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORES, 'readwrite');
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Restore cancelled, nothing changed'));
      try {
        for (const name of STORES) {
          const s = t.objectStore(name);
          s.clear();
          for (const o of (data[name] || [])) s.put(o);
        }
      } catch (e) { t.abort(); reject(e); }
    });
  }

  async function dump() {
    const out = {};
    for (const s of STORES) out[s] = await all(s);
    return out;
  }

  return { all, put, del, putMany, batch, replaceAll, dump };
})();
