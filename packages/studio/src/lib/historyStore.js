const DB_NAME = "hg-image-studio-db";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const HISTORY_KEY = "history";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("indexedDB open failed"));
  });
}

export async function readHistoryFromDb() {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(HISTORY_KEY);
      req.onsuccess = () => {
        const value = req.result;
        resolve(Array.isArray(value) ? value : []);
      };
      req.onerror = () => reject(req.error || new Error("indexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

export async function writeHistoryToDb(history) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("indexedDB write failed"));
      const store = tx.objectStore(STORE_NAME);
      store.put(Array.isArray(history) ? history : [], HISTORY_KEY);
    });
  } finally {
    db.close();
  }
}
