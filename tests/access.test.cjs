const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');
const { approveMonth } = require('../tools/activate-month.cjs');

process.env.TZ = 'Pacific/Auckland';
const code = '0123456789abcdef0123456789abcdef';
const fingerprint = createHash('sha256').update(code).digest('hex');

test('one NZ calendar month handles leap years, short months and daylight saving', () => {
  for (const [from, until] of [
    ['2026-12-01T10:30:00+13:00', '2027-01-01T10:30:00+13:00'],
    ['2027-01-31T10:30:00+13:00', '2027-02-28T10:30:00+13:00'],
    ['2028-01-31T10:30:00+13:00', '2028-02-29T10:30:00+13:00'],
    ['2026-09-01T10:30:00+12:00', '2026-10-01T10:30:00+13:00']
  ]) {
    const grants = {};
    const grant = approveMonth(grants, code, new Date(from));
    assert.equal(grant.until, new Date(until).toISOString());
    assert.equal(grants[fingerprint], grant);
    assert.equal(approveMonth(grants, code, new Date(Date.parse(from) + 3600000)), grant);
    assert.equal(approveMonth(grants, code, new Date(until)).from, new Date(until).toISOString());
  }
});

function runtime(stores, fetch) {
  const indexedDB = { open(name) {
    stores[name] ||= new Map();
    const values = stores[name];
    const db = { transaction() {
      const work = [];
      const tx = { objectStore: () => ({
        get(key) { return request(() => structuredClone(values.get(key))); },
        getAll() { return request(() => [...values.values()]); },
        put(value, key) { values.set(key, structuredClone(value)); }
      }) };
      function request(read) {
        const req = {};
        work.push(() => { req.result = read(); if (req.onsuccess) req.onsuccess(); });
        return req;
      }
      queueMicrotask(() => { work.forEach(fn => fn()); tx.oncomplete?.(); });
      return tx;
    } };
    const req = {};
    queueMicrotask(() => { req.result = db; req.onsuccess(); });
    return req;
  } };
  const ctx = { indexedDB, fetch, crypto: webcrypto, TextEncoder, now: 0 };
  vm.createContext(ctx);
  vm.runInContext('Date.now = () => now', ctx);
  for (const name of ['access.js', 'db.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), ctx);
  vm.runInContext('globalThis.access = Access; globalThis.db = DB;', ctx);
  return ctx;
}

test('only the approved installation can edit, including offline and at the exact expiry', async () => {
  const stores = {}, grants = {}, sent = [];
  const first = runtime(stores, async (url, opts) => { sent.push([url, opts]); return { ok: true, json: async () => grants }; });
  const start = new Date('2026-12-01T10:00:00+13:00');
  first.now = +start;
  const device = await first.access.load();
  assert.match(device.code, /^[a-f0-9]{32}$/);
  assert.equal(await first.access.sync(), false);
  await assert.rejects(first.db.put('lessons', { id: 'l' }), /Editing requires/);
  const grant = approveMonth(grants, device.code, start);
  assert.equal(await first.access.sync(), true);
  assert.ok(sent.every(([url, opts]) => url === './access-grants.json' && opts.credentials === 'omit'));
  const another = runtime({}, async () => ({ ok: true, json: async () => grants }));
  another.now = +start;
  assert.equal(await another.access.sync(), false);
  const offline = runtime(stores, () => { throw Error('offline'); });
  await offline.access.load();
  offline.now = Date.parse(grant.until) - 1;
  assert.doesNotThrow(() => offline.access.requireEdit());
  offline.now++;
  assert.equal(offline.access.active(), false);
  for (const write of [
    () => offline.db.put('payments', {}), () => offline.db.del('students', 's'),
    () => offline.db.batch({ del: { lessons: ['l'] } }), () => offline.db.quickLesson({}),
    () => offline.db.undoQuick({ after: { id: 'l' } }), () => offline.db.putMany('payments', []),
    () => offline.db.replaceAll({}), () => offline.db.importRecords('s', [], [])
  ]) await assert.rejects(write(), /Editing requires/);
  assert.doesNotThrow(() => offline.access.active());
  const dump = await offline.db.dump();
  assert.deepEqual(Object.keys(dump).sort(), ['lessons', 'meta', 'payments', 'students']);
  assert.equal(JSON.stringify(dump).includes(device.code), false);
  await offline.db.put('meta', { id: 'lastBackup', value: new Date().toISOString() });
  first.now = offline.now;
  approveMonth(grants, device.code, new Date(first.now));
  assert.equal(await first.access.sync(), true);
});
