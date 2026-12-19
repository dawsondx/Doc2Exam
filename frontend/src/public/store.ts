import { emptyState, type PublicState } from "./model";

const DB_NAME = "ai-quiz-public";
const STORE_NAME = "workspace";
const KEY = "state";

let dbPromise: Promise<IDBDatabase | null> | null = null;
let memoryState: PublicState | null = null;
let writeChain: Promise<void> = Promise.resolve();
let pendingSnapshot: PublicState | null = null;
let flushing = false;

function snapshotOf(state: PublicState): PublicState {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(state);
    } catch {
      // Fallback to JSON clone if non-cloneable fields ever appear.
    }
  }
  return JSON.parse(JSON.stringify(state)) as PublicState;
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return dbPromise;
}

export async function loadState(): Promise<PublicState> {
  if (memoryState) return memoryState;
  const db = await openDb();
  if (!db) {
    memoryState = emptyState();
    return memoryState;
  }
  const state = await new Promise<PublicState | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(KEY);
      request.onsuccess = () => resolve((request.result as PublicState | undefined) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  memoryState = state?.version === 1 ? state : emptyState();
  return memoryState;
}

export async function saveState(state: PublicState): Promise<void> {
  memoryState = state;
  pendingSnapshot = snapshotOf(state);
  if (flushing) {
    return writeChain;
  }
  flushing = true;
  writeChain = writeChain.then(async () => {
    try {
      while (pendingSnapshot) {
        const snapshot = pendingSnapshot;
        pendingSnapshot = null;
        const db = await openDb();
        if (!db) continue;
        await new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).put(snapshot, KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        });
      }
    } finally {
      flushing = false;
    }
  });
  return writeChain;
}

/** 用户动作完成前等待对应的快照落盘，避免紧接着刷新丢失授权或任务。 */
export function pendingWrites() {
  return writeChain;
}

export async function clearState(): Promise<void> {
  memoryState = emptyState();
  pendingSnapshot = null;
  await writeChain;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
