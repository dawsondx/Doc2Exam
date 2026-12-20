import { emptyState, nowIso, type ExportFileRecord, type PublicState } from "./model";

const DB_NAME = "ai-quiz-public";
const DB_VERSION = 2;
const STORE_NAME = "workspace";
const BLOB_STORE_NAME = "export_blobs";
const KEY = "state";

export interface PersistErrorInfo {
  code: string;
  message: string;
  at: string;
}

type PersistErrorListener = (error: PersistErrorInfo | null) => void;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let memoryState: PublicState | null = null;
let writeChain: Promise<void> = Promise.resolve();
let pendingSnapshot: PublicState | null = null;
let flushing = false;
let lastPersistError: PersistErrorInfo | null = null;
const persistErrorListeners = new Set<PersistErrorListener>();
const memoryBlobs = new Map<string, Blob>();
const pendingBlobs = new Map<string, Blob>();

function notifyPersistError(error: PersistErrorInfo | null) {
  lastPersistError = error;
  for (const listener of persistErrorListeners) {
    try {
      listener(error);
    } catch {
      // 忽略单个订阅者异常，避免阻塞其余通知
    }
  }
}

function formatPersistError(error: unknown): PersistErrorInfo {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";
  if (name === "QuotaExceededError") {
    return {
      code: "STORAGE_QUOTA_EXCEEDED",
      message: "浏览器本地存储空间不足，最新修改未能保存，刷新页面将丢失数据。",
      at: nowIso(),
    };
  }
  return {
    code: name === "AbortError" ? "STORAGE_ABORTED" : "STORAGE_WRITE_FAILED",
    message: "浏览器本地存储保存失败，最新修改未能落盘，刷新页面将丢失数据。",
    at: nowIso(),
  };
}

export function getPersistError(): PersistErrorInfo | null {
  return lastPersistError;
}

export function subscribePersistError(listener: PersistErrorListener): () => void {
  persistErrorListeners.add(listener);
  return () => {
    persistErrorListeners.delete(listener);
  };
}

function stripExportBlobs(state: PublicState): PublicState {
  const exportsWithoutBlobs: Record<string, ExportFileRecord[]> = {};
  for (const [quizId, files] of Object.entries(state.exports)) {
    exportsWithoutBlobs[quizId] = files.map(({ blob: _blob, ...meta }) => meta);
  }
  return {
    ...state,
    exports: exportsWithoutBlobs,
  };
}

function snapshotOf(state: PublicState): PublicState {
  const stripped = stripExportBlobs(state);
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(stripped);
    } catch {
      // Fallback to JSON clone if non-cloneable fields ever appear.
    }
  }
  return JSON.parse(JSON.stringify(stripped)) as PublicState;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) db.createObjectStore(BLOB_STORE_NAME);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function putBlobToDb(id: string, blob: Blob): Promise<boolean> {
  if (typeof indexedDB === "undefined") return true;
  const db = await openDb();
  if (!db) {
    notifyPersistError(formatPersistError(new Error("IDBOpenFailed")));
    return false;
  }
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(BLOB_STORE_NAME, "readwrite");
      tx.objectStore(BLOB_STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => {
        notifyPersistError(formatPersistError(tx.error));
        resolve(false);
      };
      tx.onabort = () => {
        notifyPersistError(formatPersistError(tx.error));
        resolve(false);
      };
    } catch (error) {
      notifyPersistError(formatPersistError(error));
      resolve(false);
    }
  });
}

export async function saveExportBlob(id: string, blob: Blob): Promise<void> {
  memoryBlobs.set(id, blob);
  pendingBlobs.set(id, blob);
  writeChain = writeChain.then(async () => {
    const ok = await putBlobToDb(id, blob);
    if (ok) {
      pendingBlobs.delete(id);
      if (pendingBlobs.size === 0 && !pendingSnapshot) {
        // 仅当本次写入成功且无待重试 Blob 时保留/清除错误由下一次状态保存统一收敛
      }
    }
  });
  return writeChain;
}

export async function loadExportBlob(id: string): Promise<Blob | null> {
  const cached = memoryBlobs.get(id);
  if (cached) return cached;
  const db = await openDb();
  if (!db || !db.objectStoreNames.contains(BLOB_STORE_NAME)) return null;
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(BLOB_STORE_NAME, "readonly");
      const request = tx.objectStore(BLOB_STORE_NAME).get(id);
      request.onsuccess = () => {
        const result = request.result;
        resolve(result instanceof Blob ? result : null);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (blob) memoryBlobs.set(id, blob);
  return blob;
}

export async function deleteExportBlobs(ids: string[]): Promise<void> {
  if (!ids.length) return;
  for (const id of ids) {
    memoryBlobs.delete(id);
    pendingBlobs.delete(id);
  }
  const db = await openDb();
  if (!db || !db.objectStoreNames.contains(BLOB_STORE_NAME)) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BLOB_STORE_NAME, "readwrite");
      const store = tx.objectStore(BLOB_STORE_NAME);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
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
        if (typeof indexedDB === "undefined") continue;
        const db = await openDb();
        if (!db) {
          notifyPersistError(formatPersistError(new Error("IDBOpenFailed")));
          continue;
        }
        const ok = await new Promise<boolean>((resolve) => {
          try {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).put(snapshot, KEY);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => {
              notifyPersistError(formatPersistError(tx.error));
              resolve(false);
            };
            tx.onabort = () => {
              notifyPersistError(formatPersistError(tx.error));
              resolve(false);
            };
          } catch (error) {
            notifyPersistError(formatPersistError(error));
            resolve(false);
          }
        });
        if (ok && pendingBlobs.size === 0) {
          notifyPersistError(null);
        }
      }
    } finally {
      flushing = false;
    }
  });
  return writeChain;
}

/** 主动重试持久化：重新落盘所有未成功写入的导出 Blob 与当前工作区状态。 */
export async function retryPersist(): Promise<boolean> {
  for (const [id, blob] of [...pendingBlobs.entries()]) {
    const ok = await putBlobToDb(id, blob);
    if (ok) pendingBlobs.delete(id);
  }
  if (memoryState) {
    await saveState(memoryState);
  }
  return lastPersistError === null;
}

/** 用户动作完成前等待对应的快照落盘，避免紧接着刷新丢失授权或任务。 */
export function pendingWrites() {
  return writeChain;
}

export async function clearState(): Promise<void> {
  memoryState = emptyState();
  pendingSnapshot = null;
  memoryBlobs.clear();
  pendingBlobs.clear();
  notifyPersistError(null);
  await writeChain;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const storeNames = db.objectStoreNames.contains(BLOB_STORE_NAME)
        ? [STORE_NAME, BLOB_STORE_NAME]
        : [STORE_NAME];
      const tx = db.transaction(storeNames, "readwrite");
      tx.objectStore(STORE_NAME).delete(KEY);
      if (db.objectStoreNames.contains(BLOB_STORE_NAME)) {
        tx.objectStore(BLOB_STORE_NAME).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 供自动化测试重置 IndexedDB 连接与订阅状态。 */
export function resetStoreForTests() {
  dbPromise = null;
  memoryState = null;
  pendingSnapshot = null;
  flushing = false;
  writeChain = Promise.resolve();
  memoryBlobs.clear();
  pendingBlobs.clear();
  lastPersistError = null;
  persistErrorListeners.clear();
}
