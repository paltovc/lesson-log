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

  function transaction(db, stores, mode) {
    if (mode === 'readwrite' && stores !== 'meta') Access.requireEdit();
    return db.transaction(stores, mode);
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = transaction(db, store, mode);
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

  // Read and update inside the same transaction, including across open windows.
  async function changeLesson(read, change) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = transaction(db, 'lessons', 'readwrite'), store = t.objectStore('lessons');
      let result;
      const request = read(store);
      request.onsuccess = () => {
        try { result = change(store, request.result); }
        catch (err) { t.abort(); reject(err); }
      };
      t.oncomplete = () => resolve(result);
      t.onabort = () => reject(t.error || new Error('Lesson could not be saved.'));
    });
  }

  function quickLesson(entry) {
    return changeLesson(store => store.getAll(), (store, rows) => {
      const before = rows.find(l => l.studentId === entry.studentId && l.date === entry.date);
      if (before && before.status === entry.status) return null;
      const after = before ? { ...before, status: entry.status, charged: entry.charged, updatedAt: entry.updatedAt } : entry;
      store.put(after);
      return { before, after };
    });
  }

  function undoQuick({ before, after }) {
    return changeLesson(store => store.get(after.id), (store, current) => {
      if (JSON.stringify(current) !== JSON.stringify(after)) return false;
      if (before) store.put(before); else store.delete(after.id);
      return true;
    });
  }

  async function putMany(store, objs) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = transaction(db, store, 'readwrite');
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
      const t = transaction(db, names, 'readwrite');
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Not saved'));
      try {
        for (const [n, objs] of Object.entries(put)) for (const o of objs) t.objectStore(n).put(o);
        for (const [n, ids] of Object.entries(dels)) for (const id of ids) t.objectStore(n).delete(id);
      } catch (e) { t.abort(); reject(e); }
    });
  }

  // Verify the preview against current records before applying an import.
  async function importRecords(studentId, lessons, payments, expectedPayments = []) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = transaction(db, ['students', 'lessons', 'payments'], 'readwrite');
      const ss = t.objectStore('students'), ls = t.objectStore('lessons'), ps = t.objectStore('payments');
      const currentStudent = ss.get(studentId), currentLessons = ls.getAll(), currentPayments = ps.getAll();
      let problem;
      currentPayments.onsuccess = () => {
        try {
          const days = new Set(currentLessons.result.filter(l => l.studentId === studentId).map(l => l.date));
          const mine = currentPayments.result.filter(p => p.studentId === studentId);
          const changed = expectedPayments.some(x => mine.filter(p => p.date === x.date && Number(p.amount) === x.amount).length !== x.existing);
          if (!currentStudent.result || lessons.some(l => days.has(l.date) || Number(l.price) !== Number(currentStudent.result.rate)) || changed)
            throw new Error('Records changed during review. Reopen the import to see the current totals.');
          for (const l of lessons) ls.add(l);
          for (const p of payments) ps.add(p);
        } catch (err) { problem = err; t.abort(); }
      };
      t.oncomplete = () => resolve();
      t.onabort = () => reject(problem || t.error || new Error('Import cancelled. Nothing was added.'));
    });
  }

  /* Replace everything at once (used when restoring a backup). */
  async function replaceAll(data) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = transaction(db, STORES, 'readwrite');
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
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORES, 'readonly'), out = {};
      for (const name of STORES) {
        const read = t.objectStore(name).getAll();
        read.onsuccess = () => { out[name] = read.result; };
      }
      t.oncomplete = () => resolve(out);
      t.onabort = () => reject(t.error || new Error('Could not read backup.'));
    });
  }

  return { all, put, del, putMany, batch, replaceAll, dump, quickLesson, undoQuick, importRecords };
})();
