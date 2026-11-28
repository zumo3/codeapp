/* IndexedDB の小さなラッパー */
(function (root) {
  'use strict';
  const DB_NAME = 'receipt-kakeibo';
  const VERSION = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('records')) {
          const s = db.createObjectStore('records', { keyPath: 'id' });
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const t = db.transaction(store, mode);
          const s = t.objectStore(store);
          let result;
          const r = fn(s);
          if (r && 'onsuccess' in r) r.onsuccess = () => (result = r.result);
          t.oncomplete = () => resolve(result);
          t.onerror = () => reject(t.error);
          t.onabort = () => reject(t.error);
        })
    );
  }

  root.DB = {
    allRecords: () => tx('records', 'readonly', (s) => s.getAll()),
    putRecord: (r) => tx('records', 'readwrite', (s) => s.put(r)),
    deleteRecord: (id) => tx('records', 'readwrite', (s) => s.delete(id)),
    getImage: (id) => tx('images', 'readonly', (s) => s.get(id)),
    putImage: (id, blob) => tx('images', 'readwrite', (s) => s.put(blob, id)),
    deleteImage: (id) => tx('images', 'readwrite', (s) => s.delete(id)),
    allImageKeys: () => tx('images', 'readonly', (s) => s.getAllKeys()),
    getSetting: (k) => tx('settings', 'readonly', (s) => s.get(k)),
    setSetting: (k, v) => tx('settings', 'readwrite', (s) => s.put(v, k)),
    clearAll: () =>
      Promise.all(['records', 'images', 'settings'].map((n) => tx(n, 'readwrite', (s) => s.clear()))),
  };
})(self);
