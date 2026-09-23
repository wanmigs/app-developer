/* ========================================
   IndexedDB storage (products, transactions, settings)
   ======================================== */
const DB = (() => {
  const NAME = 'pocket-pos';
  const VERSION = 1;
  const STORES = ['products', 'transactions', 'settings'];
  let dbPromise;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
          reject(new Error('IndexedDB is not supported in this browser'));
          return;
        }
        const req = indexedDB.open(NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('products')) {
            db.createObjectStore('products', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('transactions')) {
            db.createObjectStore('transactions', { keyPath: 'id' }).createIndex(
              'createdAt',
              'createdAt'
            );
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings');
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () =>
          reject(new Error('Close other tabs running this app and reload'));
      });
    }
    return dbPromise;
  }

  const request = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

  const done = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });

  async function write(stores, fn) {
    const db = await open();
    const tx = db.transaction(stores, 'readwrite');
    fn(tx);
    return done(tx);
  }

  function adjustStock(store, items, sign) {
    for (const item of items) {
      if (!item.productId) continue;
      const req = store.get(item.productId);
      req.onsuccess = () => {
        const p = req.result;
        if (p && typeof p.stock === 'number') {
          p.stock = Math.round((p.stock + sign * item.qty) * 1000) / 1000;
          store.put(p);
        }
      };
    }
  }

  return {
    async getAll(store) {
      const db = await open();
      return request(db.transaction(store).objectStore(store).getAll());
    },
    async get(store, key) {
      const db = await open();
      return request(db.transaction(store).objectStore(store).get(key));
    },
    put: (store, value, key) =>
      write(store, (tx) => {
        const s = tx.objectStore(store);
        key === undefined ? s.put(value) : s.put(value, key);
      }),
    bulkPut: (store, values) =>
      write(store, (tx) => {
        const s = tx.objectStore(store);
        values.forEach((v) => s.put(v));
      }),
    del: (store, key) => write(store, (tx) => tx.objectStore(store).delete(key)),

    // Sale, stock decrement and receipt counter are committed atomically.
    commitSale: (txn, general) =>
      write(STORES, (tx) => {
        tx.objectStore('transactions').add(txn);
        tx.objectStore('settings').put(general, 'general');
        adjustStock(tx.objectStore('products'), txn.items, -1);
      }),
    voidSale: (txn) =>
      write(['transactions', 'products'], (tx) => {
        tx.objectStore('transactions').delete(txn.id);
        adjustStock(tx.objectStore('products'), txn.items, 1);
      }),

    replaceAll: ({ products, transactions, settings }) =>
      write(STORES, (tx) => {
        STORES.forEach((s) => tx.objectStore(s).clear());
        products.forEach((p) => tx.objectStore('products').put(p));
        transactions.forEach((t) => tx.objectStore('transactions').put(t));
        Object.entries(settings).forEach(([k, v]) => tx.objectStore('settings').put(v, k));
      }),
    clearAll: () => write(STORES, (tx) => STORES.forEach((s) => tx.objectStore(s).clear())),
  };
})();
