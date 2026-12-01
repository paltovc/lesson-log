/* A grant is cached separately from student records and JSON backups. */
const Access = (() => {
  let installation = null;
  let dbPromise;
  const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  const message = 'Editing requires an active trial. Your records and exports are still available.';

  function open() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('lesson-log-device-access', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('device');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  async function load(grant, expectedCode) {
    const db = await open();
    installation = await new Promise((resolve, reject) => {
      const t = db.transaction('device', 'readwrite'), store = t.objectStore('device');
      const req = store.get('installation');
      let result;
      req.onsuccess = () => {
        result = req.result;
        if (!result) {
          result = { code: hex(crypto.getRandomValues(new Uint8Array(16))) };
          store.put(result, 'installation');
        }
        if (grant && result.code === expectedCode && (!result.grant || grant.until > result.grant.until)) {
          result = { ...result, grant };
          store.put(result, 'installation');
        }
      };
      t.oncomplete = () => resolve(result);
      t.onabort = () => reject(t.error || new Error('Device access could not be saved.'));
    });
    return installation;
  }

  function active(grant = installation?.grant, now = Date.now()) {
    return Boolean(grant && now >= Date.parse(grant.from) && now < Date.parse(grant.until));
  }

  async function sync() {
    const { code } = await load();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
    const fingerprint = hex(new Uint8Array(digest));
    const response = await fetch('./access-grants.json', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error('Could not check activation. Try again when you are online.');
    const grants = await response.json();
    const grant = grants[fingerprint];
    if (!grant) return false;
    if (!Number.isFinite(Date.parse(grant.from)) || !Number.isFinite(Date.parse(grant.until)) ||
        Date.parse(grant.until) <= Date.parse(grant.from)) throw new Error('Invalid activation. Contact the app owner.');
    await load({ from: new Date(grant.from).toISOString(), until: new Date(grant.until).toISOString() }, code);
    return active();
  }

  function requireEdit() { if (!active()) throw new Error(message); }
  return { load, sync, active, requireEdit, get device() { return installation; } };
})();
