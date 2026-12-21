import { emptyState, nowIso, type ExportFileRecord, type PublicState } from "./model";
import { getPublicStorageKeys } from "./storageKeys";

const DB_VERSION = 2;
const STORE_NAME = "workspace";
const BLOB_STORE_NAME = "export_blobs";
const KEY = "state";

export function getPublicDbName(): string {
  return getPublicStorageKeys().dbName;
}

export interface PersistErrorInfo {
  code: string;
  message: string;
  at: string;
}

type PersistErrorListener = (error: PersistErrorInfo | null) => void;

let dbPromise: Promise<OpenDbResult> | null = null;
let memoryState: PublicState | null = null;
let writeChain: Promise<void> = Promise.resolve();
let pendingSnapshot: PublicState | null = null;
let flushing = false;
let readOnlyProtection = false;
let lastPersistError: PersistErrorInfo | null = null;
const persistErrorListeners = new Set<PersistErrorListener>();
const memoryBlobs = new Map<string, Blob>();
const pendingBlobs = new Map<string, Blob>();

interface OpenDbResult {
  db: IDBDatabase | null;
  blocked?: boolean;
  error?: unknown;
}

function blockedPersistError(): PersistErrorInfo {
  return {
    code: "STORAGE_BLOCKED",
    message: "其他标签页正在占用本地数据，请关闭旧标签页后刷新页面重试。",
    at: nowIso(),
  };
}

function readOnlyPersistError(): PersistErrorInfo {
  if (lastPersistError?.code === "STORAGE_BLOCKED") return lastPersistError;
  return {
    code: "STORAGE_READ_ONLY",
    message: "未能读取浏览器本地存储，当前处于只读保护状态，请关闭旧标签页后刷新页面重试。",
    at: nowIso(),
  };
}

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

export function isReadOnlyProtected(): boolean {
  return readOnlyProtection;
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
    exportsWithoutBlobs[quizId] = files.map((file) => {
      // 旧快照迁移尚未落盘成功时，保留内联 blob，防止用户未重试直接刷新丢失历史导出
      if (file.blob instanceof Blob && pendingBlobs.has(file.id)) {
        return { ...file };
      }
      const { blob: _blob, ...meta } = file;
      return meta;
    });
  }
  return {
    ...state,
    exports: exportsWithoutBlobs,
  };
}

function stripPersistedInlineBlobs(state: PublicState): void {
  for (const files of Object.values(state.exports)) {
    for (const file of files) {
      if (file.blob instanceof Blob && !pendingBlobs.has(file.id)) {
        delete file.blob;
      }
    }
  }
}

function snapshotOf(state: PublicState): PublicState {
  const stripped = stripExportBlobs(state);
  let cloned: PublicState;
  if (typeof structuredClone === "function") {
    try {
      cloned = structuredClone(stripped);
    } catch {
      cloned = JSON.parse(JSON.stringify(stripped)) as PublicState;
    }
  } else {
    cloned = JSON.parse(JSON.stringify(stripped)) as PublicState;
  }
  // Blob 本身不可变；在部分运行时（如 jsdom）structuredClone/JSON 会将其降级为空对象，统一保留原 Blob 引用
  for (const [quizId, files] of Object.entries(stripped.exports)) {
    const targetFiles = cloned.exports[quizId];
    if (!targetFiles) continue;
    files.forEach((file, index) => {
      if (file.blob instanceof Blob && targetFiles[index]) {
        targetFiles[index].blob = file.blob;
      }
    });
  }
  return cloned;
}

function openDbWithStatus(): Promise<OpenDbResult> {
  if (typeof indexedDB === "undefined") return Promise.resolve({ db: null });
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<OpenDbResult>((resolve) => {
    let settled = false;
    try {
      const request = indexedDB.open(getPublicDbName(), DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) db.createObjectStore(BLOB_STORE_NAME);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        if (settled) {
          // 请求此前已因 onblocked 结算，关闭迟到的连接句柄避免阻塞后续升级
          db.close();
          return;
        }
        settled = true;
        resolve({ db });
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        dbPromise = null;
        resolve({ db: null, error: request.error });
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        dbPromise = null;
        const err = blockedPersistError();
        notifyPersistError(err);
        resolve({ db: null, blocked: true, error: err });
      };
    } catch (error) {
      if (settled) return;
      settled = true;
      dbPromise = null;
      resolve({ db: null, error });
    }
  });
  return dbPromise;
}

async function openDb(): Promise<IDBDatabase | null> {
  const result = await openDbWithStatus();
  return result.db;
}

async function putBlobToDb(id: string, blob: Blob): Promise<boolean> {
  if (typeof indexedDB === "undefined") return true;
  const { db, blocked, error } = await openDbWithStatus();
  if (!db) {
    if (!blocked) notifyPersistError(formatPersistError(error ?? new Error("IDBOpenFailed")));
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

async function putStateToDb(snapshot: PublicState): Promise<boolean> {
  if (typeof indexedDB === "undefined") return true;
  const { db, blocked, error } = await openDbWithStatus();
  if (!db) {
    if (!blocked) notifyPersistError(formatPersistError(error ?? new Error("IDBOpenFailed")));
    return false;
  }
  return new Promise<boolean>((resolve) => {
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
}

export function saveExportBlob(id: string, blob: Blob): Promise<boolean> {
  memoryBlobs.set(id, blob);
  if (readOnlyProtection) {
    notifyPersistError(readOnlyPersistError());
    return Promise.resolve(false);
  }
  pendingBlobs.set(id, blob);
  let persisted = false;
  writeChain = writeChain.then(async () => {
    if (readOnlyProtection) {
      if (pendingBlobs.get(id) === blob) pendingBlobs.delete(id);
      notifyPersistError(readOnlyPersistError());
      persisted = false;
      return;
    }
    // 写入前检查是否已被删除或已被更新，防止与 deleteExportBlobs 竞态导致孤儿 Blob 复活
    if (memoryBlobs.get(id) !== blob) {
      if (pendingBlobs.get(id) === blob) pendingBlobs.delete(id);
      persisted = false;
      return;
    }
    const ok = await putBlobToDb(id, blob);
    if (ok) {
      if (pendingBlobs.get(id) === blob) pendingBlobs.delete(id);
      persisted = true;
    } else {
      persisted = false;
    }
  });
  return writeChain.then(() => persisted);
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

export function deleteExportBlobs(ids: string[]): Promise<void> {
  if (!ids.length) return Promise.resolve();
  for (const id of ids) {
    memoryBlobs.delete(id);
    pendingBlobs.delete(id);
  }
  if (readOnlyProtection) {
    notifyPersistError(readOnlyPersistError());
    return Promise.resolve();
  }
  const targetIds = [...ids];
  writeChain = writeChain.then(async () => {
    if (readOnlyProtection) return;
    if (typeof indexedDB === "undefined") return;
    const db = await openDb();
    if (!db || !db.objectStoreNames.contains(BLOB_STORE_NAME)) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(BLOB_STORE_NAME, "readwrite");
        const store = tx.objectStore(BLOB_STORE_NAME);
        for (const id of targetIds) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
  return writeChain;
}

export async function loadState(): Promise<PublicState> {
  if (memoryState && !readOnlyProtection) return memoryState;
  if (typeof indexedDB === "undefined") {
    memoryState = memoryState ?? emptyState();
    return memoryState;
  }
  const { db, blocked, error } = await openDbWithStatus();
  if (!db) {
    readOnlyProtection = true;
    if (!blocked) {
      notifyPersistError(readOnlyPersistError());
    }
    void error;
    memoryState = memoryState ?? emptyState();
    return memoryState;
  }
  const readResult = await new Promise<{ ok: boolean; state: PublicState | null; error?: unknown }>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(KEY);
      request.onsuccess = () => resolve({ ok: true, state: (request.result as PublicState | undefined) ?? null });
      request.onerror = () => resolve({ ok: false, state: null, error: request.error ?? tx.error });
      tx.onabort = () => resolve({ ok: false, state: null, error: tx.error });
    } catch (err) {
      resolve({ ok: false, state: null, error: err });
    }
  });
  if (!readResult.ok) {
    readOnlyProtection = true;
    notifyPersistError(readOnlyPersistError());
    memoryState = memoryState ?? emptyState();
    return memoryState;
  }
  readOnlyProtection = false;
  if (lastPersistError?.code === "STORAGE_BLOCKED" || lastPersistError?.code === "STORAGE_READ_ONLY") {
    notifyPersistError(null);
  }
  memoryState = readResult.state?.version === 1 ? readResult.state : emptyState();
  return memoryState;
}

export async function saveState(state: PublicState): Promise<void> {
  memoryState = state;
  if (readOnlyProtection) {
    // 只读保护态：尚未从真实 DB 成功读取数据，严禁把内存空状态覆写进 workspace["state"]
    notifyPersistError(readOnlyPersistError());
    return writeChain;
  }
  pendingSnapshot = snapshotOf(state);
  if (flushing) {
    return writeChain;
  }
  flushing = true;
  writeChain = writeChain.then(async () => {
    try {
      while (pendingSnapshot) {
        if (readOnlyProtection) {
          pendingSnapshot = null;
          notifyPersistError(readOnlyPersistError());
          break;
        }
        const snapshot = pendingSnapshot;
        pendingSnapshot = null;
        if (typeof indexedDB === "undefined") continue;
        const ok = await putStateToDb(snapshot);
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

/** 主动重试持久化：串行排入 writeChain 重新落盘所有未成功写入的导出 Blob 与当前工作区状态。 */
export async function retryPersist(): Promise<boolean> {
  if (readOnlyProtection) {
    // 绝不把未成功读取真实 DB 时内存中的空状态覆写进数据库
    notifyPersistError(readOnlyPersistError());
    return false;
  }
  let ok = false;
  writeChain = writeChain.then(async () => {
    if (readOnlyProtection) {
      notifyPersistError(readOnlyPersistError());
      ok = false;
      return;
    }
    let allBlobsOk = true;
    for (const [id, blob] of [...pendingBlobs.entries()]) {
      if (memoryBlobs.get(id) !== blob) {
        pendingBlobs.delete(id);
        continue;
      }
      const blobOk = await putBlobToDb(id, blob);
      if (blobOk) {
        if (pendingBlobs.get(id) === blob) pendingBlobs.delete(id);
      } else {
        allBlobsOk = false;
      }
    }
    let stateOk = true;
    if (memoryState) {
      stripPersistedInlineBlobs(memoryState);
      pendingSnapshot = null;
      stateOk = await putStateToDb(snapshotOf(memoryState));
    }
    if (allBlobsOk && stateOk && pendingBlobs.size === 0) {
      notifyPersistError(null);
      ok = true;
    } else {
      ok = false;
    }
  });
  await writeChain;
  return ok;
}

/** 用户动作完成前等待对应的快照落盘，避免紧接着刷新丢失授权或任务。 */
export function pendingWrites() {
  return writeChain;
}

export async function clearState(): Promise<void> {
  memoryState = emptyState();
  pendingSnapshot = null;
  readOnlyProtection = false;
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
  readOnlyProtection = false;
  writeChain = Promise.resolve();
  memoryBlobs.clear();
  pendingBlobs.clear();
  lastPersistError = null;
  persistErrorListeners.clear();
}
