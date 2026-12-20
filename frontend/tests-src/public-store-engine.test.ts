import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EngineError, PUBLIC_LIMITS, PUBLIC_PROFILE_ID, emptyState, type AiTask } from "../src/public/model";
import { splitDocxItem } from "../src/public/text";
import { describeRange, draftLabel } from "../src/public/workflow";
import * as store from "../src/public/store";

vi.mock("../src/public/parse", () => ({
  isSupportedDocumentName: (name: string) => {
    const lower = name.toLowerCase();
    return lower.endsWith(".pdf") || lower.endsWith(".docx");
  },
  mediaTypeOf: (file: File) => (file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "docx"),
  parseDocumentFile: vi.fn(async (documentId: string) => ({
    blocks: splitDocxItem(documentId, "员工应当按照岗位职责规定完成日常巡检。", "docx_paragraph", "段落 1"),
    pageCount: null,
    truncated: false,
    preview: "员工应当按照岗位职责规定完成日常巡检。",
  })),
}));

import * as engine from "../src/public/engine";

/** 轻量内存 IndexedDB 替身，支持事务写入失败、onblocked、onversionchange 与异步延迟控制。 */
function createFakeIndexedDb() {
  const stores = new Map<string, Map<string, unknown>>();
  let failNextError: DOMException | null = null;
  let blockNextOpen = false;
  let blobPutGate: Promise<void> | null = null;
  const openConnections: Array<{
    closed: boolean;
    onversionchange: (() => void) | null;
    close: () => void;
  }> = [];

  const ensureStore = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };

  const makeDb = () => {
    const conn = {
      closed: false,
      onversionchange: null as (() => void) | null,
      close() {
        this.closed = true;
      },
      objectStoreNames: {
        contains: (name: string) => stores.has(name),
      },
      createObjectStore: (name: string) => {
        ensureStore(name);
        return {};
      },
      transaction: (storeNames: string | string[], mode: IDBTransactionMode) => {
        const tx: {
          error: DOMException | null;
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          objectStore: (name: string) => {
            get: (key: string) => { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null };
            put: (value: unknown, key: string) => void;
            delete: (key: string) => void;
            clear: () => void;
          };
        } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: (name: string) => {
            const map = ensureStore(name);
            return {
              get: (key: string) => {
                const req = {
                  result: undefined as unknown,
                  onsuccess: null as (() => void) | null,
                  onerror: null as (() => void) | null,
                };
                queueMicrotask(() => {
                  req.result = map.get(key);
                  req.onsuccess?.();
                  tx.oncomplete?.();
                });
                return req;
              },
              put: (value: unknown, key: string) => {
                const exec = () => {
                  if (failNextError) {
                    tx.error = failNextError;
                    failNextError = null;
                    tx.onerror?.();
                    return;
                  }
                  map.set(key, value);
                  tx.oncomplete?.();
                };
                if (name === "export_blobs" && blobPutGate) {
                  void blobPutGate.then(exec);
                } else {
                  queueMicrotask(exec);
                }
              },
              delete: (key: string) => {
                queueMicrotask(() => {
                  map.delete(key);
                  tx.oncomplete?.();
                });
              },
              clear: () => {
                queueMicrotask(() => {
                  map.clear();
                  tx.oncomplete?.();
                });
              },
            };
          },
        };
        void storeNames;
        void mode;
        return tx;
      },
    };
    openConnections.push(conn);
    return conn;
  };

  const fakeIdb = {
    open: (_name: string, _version?: number) => {
      const db = makeDb();
      const req = {
        result: db,
        error: null as DOMException | null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      };
      queueMicrotask(() => {
        if (blockNextOpen) {
          blockNextOpen = false;
          req.onblocked?.();
          return;
        }
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    fakeIdb,
    stores,
    openConnections,
    failNextWith: (error: DOMException) => {
      failNextError = error;
    },
    blockNextOpenOnce: () => {
      blockNextOpen = true;
    },
    setBlobPutGate: (gate: Promise<void> | null) => {
      blobPutGate = gate;
    },
    triggerVersionChange: () => {
      for (const conn of openConnections) {
        if (!conn.closed) conn.onversionchange?.();
      }
    },
  };
}

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("禁止网络请求"); }));
  if (typeof URL.createObjectURL !== "function") {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => `blob:mock-${Math.random()}`),
      revokeObjectURL: vi.fn(),
    });
  }
  engine.resetEngineForTests();
  store.resetStoreForTests();
  await store.clearState();
});

afterEach(() => {
  vi.unstubAllGlobals();
  engine.resetEngineForTests();
  store.resetStoreForTests();
});

describe("store IndexedDB 写入失败告警与独立 Blob 存储", () => {
  it("写入遇到 QuotaExceededError 时触发错误回调，重试成功后清除告警", async () => {
    const idb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", idb.fakeIdb);
    store.resetStoreForTests();

    const events: (store.PersistErrorInfo | null)[] = [];
    const unsubscribe = store.subscribePersistError((err) => events.push(err));

    idb.failNextWith(new DOMException("Quota exceeded", "QuotaExceededError"));
    await store.saveState(emptyState());

    expect(store.getPersistError()).toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED" });
    expect(events.at(-1)).toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED" });

    const ok = await store.retryPersist();
    expect(ok).toBe(true);
    expect(store.getPersistError()).toBeNull();
    expect(events.at(-1)).toBeNull();
    unsubscribe();
  });

  it("导出 Blob 写入独立 export_blobs，workspace 状态快照不含内联 Blob，且兼容旧快照内联 Blob 迁移", async () => {
    const idb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", idb.fakeIdb);
    store.resetStoreForTests();
    engine.resetEngineForTests();

    const legacyBlob = new Blob(["legacy-docx-bytes"], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const legacyState = emptyState();
    legacyState.exports["quiz-legacy"] = [
      {
        id: "exp-legacy-1",
        batch_id: "batch-1",
        kind: "student",
        filename: "legacy.docx",
        download_url: "",
        is_current: true,
        created_at: "2026-12-20T00:00:00Z",
        blob: legacyBlob,
      },
    ];
    // 直接写入旧版内联 blob 快照模拟升级前数据
    idb.stores.set("workspace", new Map([["state", legacyState]]));
    idb.stores.set("export_blobs", new Map());

    const loaded = await engine.ensureState();
    await store.pendingWrites();
    // 迁移后内存和 workspace 快照不再保留内联 blob
    expect(loaded.exports["quiz-legacy"][0].blob).toBeUndefined();
    const persistedState = idb.stores.get("workspace")?.get("state") as ReturnType<typeof emptyState>;
    expect(persistedState.exports["quiz-legacy"][0].blob).toBeUndefined();
    // 独立 export_blobs 已收到迁移后的 Blob
    const migrated = await store.loadExportBlob("exp-legacy-1");
    expect(migrated).toBeInstanceOf(Blob);
    expect(await migrated!.text()).toBe("legacy-docx-bytes");
  });

  it("跨标签页 onblocked 触发只读保护与告警，阻止 saveState/retryPersist 清空原数据，且 onversionchange 会主动关闭连接（P1-R1）", async () => {
    const idb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", idb.fakeIdb);
    store.resetStoreForTests();

    const existing = emptyState();
    existing.quizzes.push({
      id: "quiz-keep-1",
      status: "ready",
      question_config: { single_choice: 0, true_false: 1, fill_blank: 0 },
      ai_profile_name: "测试",
      model_name: "mock",
      seed: 1,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
      documents: ["重要制度.docx"],
      document_ids: ["doc-keep-1"],
      questions: [],
    });
    idb.stores.set("workspace", new Map([["state", existing]]));
    idb.stores.set("export_blobs", new Map());

    // 模拟老标签页占用 v1 导致新标签页升级遇 onblocked
    idb.blockNextOpenOnce();
    const blockedLoaded = await store.loadState();
    expect(blockedLoaded.quizzes).toHaveLength(0);
    expect(store.isReadOnlyProtected()).toBe(true);
    expect(store.getPersistError()).toMatchObject({
      code: "STORAGE_BLOCKED",
    });
    expect(store.getPersistError()?.message).toContain("其他标签页");

    // 即使老标签页随后关闭，未重新加载真实 DB 前，saveState 与 retryPersist 绝不可把空状态覆写进 DB
    await store.saveState(blockedLoaded);
    const retryOk = await store.retryPersist();
    expect(retryOk).toBe(false);
    const storedAfterSave = idb.stores.get("workspace")?.get("state") as ReturnType<typeof emptyState>;
    expect(storedAfterSave.quizzes).toHaveLength(1);
    expect(storedAfterSave.quizzes[0].id).toBe("quiz-keep-1");

    // 显式重新加载后退出只读保护并恢复真实数据
    const reloaded = await store.loadState();
    expect(store.isReadOnlyProtected()).toBe(false);
    expect(store.getPersistError()).toBeNull();
    expect(reloaded.quizzes).toHaveLength(1);
    expect(reloaded.quizzes[0].id).toBe("quiz-keep-1");

    // 验证成功打开的连接绑定了 onversionchange 并会主动关闭释放阻塞
    const activeConn = idb.openConnections.at(-1)!;
    expect(activeConn.closed).toBe(false);
    idb.triggerVersionChange();
    expect(activeConn.closed).toBe(true);
  });

  it("deleteExportBlobs 与 saveExportBlob 串行无孤儿复活，且旧快照迁移写入失败时不擦除内联 blob（P2-R2）", async () => {
    const idb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", idb.fakeIdb);
    store.resetStoreForTests();
    engine.resetEngineForTests();

    // 1. 并发时序：先入队慢速 saveExportBlob，紧接着调用 deleteExportBlobs，最终 export_blobs 不得残留孤儿 Blob
    let releasePut!: () => void;
    idb.setBlobPutGate(new Promise<void>((resolve) => { releasePut = resolve; }));
    const blobA = new Blob(["export-a"]);
    const blobB = new Blob(["export-b"]);
    const saveA = store.saveExportBlob("exp-race-1", blobA);
    const saveB = store.saveExportBlob("exp-race-2", blobB);
    const delPromise = store.deleteExportBlobs(["exp-race-1", "exp-race-2"]);
    releasePut();
    idb.setBlobPutGate(null);
    await Promise.all([saveA, saveB, delPromise]);
    await store.pendingWrites();
    expect(idb.stores.get("export_blobs")?.has("exp-race-1")).toBe(false);
    expect(idb.stores.get("export_blobs")?.has("exp-race-2")).toBe(false);

    // 2. 旧快照迁移遇 QuotaExceededError：不得擦除 workspace["state"] 中的内联 blob；重试成功后才落盘并清理
    store.resetStoreForTests();
    engine.resetEngineForTests();
    const legacyBlob = new Blob(["precious-legacy-docx"]);
    const legacyState = emptyState();
    legacyState.exports["quiz-quota"] = [
      {
        id: "exp-quota-1",
        batch_id: "batch-q",
        kind: "student",
        filename: "quota.docx",
        download_url: "blob:stale-url",
        is_current: true,
        created_at: "2026-12-20T00:00:00Z",
        blob: legacyBlob,
      },
    ];
    idb.stores.set("workspace", new Map([["state", legacyState]]));
    idb.stores.set("export_blobs", new Map());

    idb.failNextWith(new DOMException("Quota exceeded", "QuotaExceededError"));
    const loaded = await engine.ensureState();
    await store.pendingWrites();
    expect(store.getPersistError()).toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED" });
    // 迁移失败时，内存与已持久化的 workspace["state"] 均保留内联 blob
    expect(loaded.exports["quiz-quota"][0].blob).toBeInstanceOf(Blob);
    const persistedDuringFailure = idb.stores.get("workspace")?.get("state") as ReturnType<typeof emptyState>;
    expect(persistedDuringFailure.exports["quiz-quota"][0].blob).toBeInstanceOf(Blob);
    expect(idb.stores.get("export_blobs")?.has("exp-quota-1")).toBe(false);

    // 重试持久化成功后，Blob 进入 export_blobs 且内联 blob 被安全清理
    const retried = await store.retryPersist();
    expect(retried).toBe(true);
    expect(store.getPersistError()).toBeNull();
    expect(idb.stores.get("export_blobs")?.get("exp-quota-1")).toBeInstanceOf(Blob);
    const persistedAfterRetry = idb.stores.get("workspace")?.get("state") as ReturnType<typeof emptyState>;
    expect(persistedAfterRetry.exports["quiz-quota"][0].blob).toBeUndefined();
  });
});

describe("engine 核心边界修复（P1-4/P1-5/P1-6/P2-2/P2-3/P2-6）", () => {
  it("文档删除按 document_id 匹配，允许删除与历史试卷同名的新文档且不破坏旧试卷展示", async () => {
    const state = await engine.ensureState();
    const blockA = splitDocxItem("doc-a", "旧版安全规范要求值班员30分钟内上报。", "docx_paragraph", "段落 1")[0];
    const blockB = splitDocxItem("doc-b", "新版安全规范要求值班员15分钟内上报。", "docx_paragraph", "段落 1")[0];
    state.documents.push(
      {
        blocks: [blockA],
        dto: {
          id: "doc-a", original_name: "安全规范.docx", media_type: "docx",
          size_bytes: 100, page_count: null, block_count: 1, parse_status: "ready",
          parse_error: null, created_at: null,
        },
      },
      {
        blocks: [blockB],
        dto: {
          id: "doc-b", original_name: "安全规范.docx", media_type: "docx",
          size_bytes: 120, page_count: null, block_count: 1, parse_status: "ready",
          parse_error: null, created_at: null,
        },
      },
    );
    state.points.push({
      id: "pt-a", extraction_job_id: "ext-a", document_id: "doc-a", source_block_id: blockA.id,
      content: "旧版安全规范要求值班员30分钟内上报。", bloom_level: "remember", category: "职责",
      eligible_types: ["true_false"], selected: true, selectable: true,
      requires_source_review: false, created_at: null,
    });
    state.jobs.push({
      id: "ext-a", job_type: "extraction", status: "completed", stage: "已完成",
      current: 1, total: 1, error: null, document_id: "doc-a", quiz_record_id: null,
      ai_profile_id: PUBLIC_PROFILE_ID, created_at: null, updated_at: null, finished_at: null,
      payload: { document_ids: ["doc-a"], auto_generate: false },
    });
    const consent = engine.createConsent(PUBLIC_PROFILE_ID).id;
    engine.configureEngineRuntime({
      aiCaller: async (task: AiTask) => ({
        stem: "旧版安全规范要求值班员30分钟内上报。",
        answer: task.kind === "question" && task.target_answer ? "正确" : "错误",
        explanation: "原文规定为30分钟内上报。",
      }),
    });
    const created = engine.createGenerationJob({
      extraction_job_id: "ext-a",
      document_ids: ["doc-a"],
      selected_point_ids: ["pt-a"],
      question_config: { single_choice: 0, true_false: 1, fill_blank: 0 },
      consent_id: consent,
    });
    await vi.waitFor(() => expect(engine.getJob(created.job_id).status).toBe("completed"));

    // doc-a 被引用不可删；同名未使用的 doc-b 可删
    expect(engine.documentDeletionImpact("doc-a").can_delete).toBe(false);
    const impactB = engine.documentDeletionImpact("doc-b");
    expect(impactB.can_delete).toBe(true);
    engine.deleteDocument("doc-b", impactB.deletion_token);
    expect(state.documents.map((d) => d.dto.id)).toEqual(["doc-a"]);
    // 删除同名 doc-b 不能误清旧试卷的来源文件名展示
    expect(engine.getQuizRecord(created.quiz_record_id).documents).toEqual(["安全规范.docx"]);

    // 模拟旧版无 document_ids 字段的快照：仍通过 frozen_points 回退准确拦住 doc-a
    delete state.quizzes[0].document_ids;
    expect(engine.documentDeletionImpact("doc-a").can_delete).toBe(false);
  });

  it("supplementCandidates 准确补足到目标数量，不存在双重计数腰斩", async () => {
    await engine.ensureState();
    const blocks = Array.from({ length: 70 }, (_, i) =>
      splitDocxItem("doc-s", `第${i + 1}条规定：所有值班人员必须在接班前完成第${i + 1}项设备巡查记录。`, "docx_paragraph", `段落 ${i + 1}`)[0],
    );
    const seen = new Set(["已有考点一", "已有考点二"]);
    const additions = engine.supplementCandidates(blocks, seen, 58);
    expect(additions).toHaveLength(58);
    expect(seen.size).toBe(60);
  });

  it("uploadDocuments 多文件混合不合法时原子拒绝，不留幽灵或占位文档", async () => {
    const state = await engine.ensureState();
    const validFile = new File(["ok"], "ok.pdf", { type: "application/pdf" });
    const hugeFile = new File([new Uint8Array(10)], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(hugeFile, "size", { value: PUBLIC_LIMITS.maxFileBytes + 1 });

    await expect(engine.uploadDocuments([validFile, hugeFile])).rejects.toMatchObject({
      code: "DOCUMENT_LIMIT_EXCEEDED",
    });
    expect(state.documents).toHaveLength(0);

    const unsupported = new File(["plain"], "readme.txt", { type: "text/plain" });
    await expect(engine.uploadDocuments([validFile, unsupported])).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE_TYPE",
    });
    expect(state.documents).toHaveLength(0);

    // workflow.ts 对 block_count <= 0 不显示「第 1–0 块」
    expect(describeRange({ from: 1, to: 0 })).toBe("");
    const label = draftLabel(
      { ids: ["empty-doc"], config: { single_choice: 1, true_false: 0, fill_blank: 0 }, manual: false },
      [{
        id: "empty-doc", original_name: "empty.pdf", media_type: "pdf", size_bytes: 10,
        page_count: 1, block_count: 0, parse_status: "failed", parse_error: "失败", created_at: null,
      }],
    );
    expect(label).not.toContain("1–0");
  });

  it("fillMissing 与 regenerateQuestion 前置校验有效 consentId，过期凭证不创建脏任务", async () => {
    const state = await engine.ensureState();
    const block = splitDocxItem("doc-c", "交接班记录必须由接班人签字核对。", "docx_paragraph", "段落 1")[0];
    state.documents.push({
      blocks: [block],
      dto: {
        id: "doc-c", original_name: "交接.docx", media_type: "docx",
        size_bytes: 100, page_count: null, block_count: 1, parse_status: "ready",
        parse_error: null, created_at: null,
      },
    });
    state.points.push({
      id: "pt-c", extraction_job_id: "ext-c", document_id: "doc-c", source_block_id: block.id,
      content: "交接班记录必须由接班人签字核对。", bloom_level: "remember", category: "职责",
      eligible_types: ["true_false"], selected: true, selectable: true,
      requires_source_review: false, created_at: null,
    });
    state.jobs.push({
      id: "ext-c", job_type: "extraction", status: "completed", stage: "已完成",
      current: 1, total: 1, error: null, document_id: "doc-c", quiz_record_id: null,
      ai_profile_id: PUBLIC_PROFILE_ID, created_at: null, updated_at: null, finished_at: null,
      payload: { document_ids: ["doc-c"], auto_generate: false },
    });
    const consent = engine.createConsent(PUBLIC_PROFILE_ID).id;
    engine.configureEngineRuntime({
      aiCaller: async (task: AiTask) => ({
        stem: task.kind === "question" ? task.point_content : "",
        answer: task.kind === "question" && task.target_answer ? "正确" : "错误",
        explanation: "原文规定需要签字核对。",
      }),
    });
    const gen = engine.createGenerationJob({
      extraction_job_id: "ext-c",
      document_ids: ["doc-c"],
      selected_point_ids: ["pt-c"],
      question_config: { single_choice: 0, true_false: 1, fill_blank: 0 },
      consent_id: consent,
    });
    await vi.waitFor(() => expect(engine.getJob(gen.job_id).status).toBe("completed"));
    const questionId = engine.getQuizRecord(gen.quiz_record_id).questions![0].id;
    engine.reviewQuestion(questionId, "reject");

    // 撤销授权后，使用旧 consentId 必须同步抛 403 且不创建新任务
    engine.revokeConsent(consent);
    const jobCountBefore = state.jobs.length;
    expect(() => engine.fillMissing(gen.quiz_record_id, consent)).toThrow(/授权已失效/);
    expect(() => engine.regenerateQuestion(questionId, consent)).toThrow(/授权已失效/);
    expect(state.jobs).toHaveLength(jobCountBefore);

    // 清空自定义标题恢复默认标题
    engine.reviewQuestion(questionId, "approve");
    const exp1 = await engine.createExports(gen.quiz_record_id, { title: "自定义考试" });
    expect(exp1.student.filename).toContain("自定义考试");
    expect(engine.getQuizRecord(gen.quiz_record_id).title).toBe("自定义考试");

    const exp2 = await engine.createExports(gen.quiz_record_id, { title: "" });
    expect(exp2.student.filename).toContain("AI出题精灵_");
    expect(engine.getQuizRecord(gen.quiz_record_id).title).toBeNull();
  });

  it("cancelJob 与致命 401 错误立即触发在途请求 AbortSignal", async () => {
    const state = await engine.ensureState();
    const blocks = Array.from({ length: 2 }, (_, i) =>
      splitDocxItem("doc-ab", `第${i + 1}条规定要求及时完成报告。`, "docx_paragraph", `段落 ${i + 1}`)[0],
    );
    state.documents.push({
      blocks,
      dto: {
        id: "doc-ab", original_name: "中止测试.docx", media_type: "docx",
        size_bytes: 100, page_count: null, block_count: 2, parse_status: "ready",
        parse_error: null, created_at: null,
      },
    });
    blocks.forEach((b, i) => {
      state.points.push({
        id: `pt-ab-${i}`, extraction_job_id: "ext-ab", document_id: "doc-ab", source_block_id: b.id,
        content: b.text, bloom_level: "remember", category: "职责",
        eligible_types: ["true_false"], selected: true, selectable: true,
        requires_source_review: false, created_at: null,
      });
    });
    state.jobs.push({
      id: "ext-ab", job_type: "extraction", status: "completed", stage: "已完成",
      current: 1, total: 1, error: null, document_id: "doc-ab", quiz_record_id: null,
      ai_profile_id: PUBLIC_PROFILE_ID, created_at: null, updated_at: null, finished_at: null,
      payload: { document_ids: ["doc-ab"], auto_generate: false },
    });

    // 1. 主动 cancelJob 立即中止所有并发在途请求的 AbortSignal
    const cancelSignals: AbortSignal[] = [];
    engine.configureEngineRuntime({
      concurrency: 2,
      aiCaller: (_task, _beforeSend, signal) => {
        if (signal) cancelSignals.push(signal);
        return new Promise(() => {});
      },
    });
    const consent = engine.createConsent(PUBLIC_PROFILE_ID).id;
    const created = engine.createGenerationJob({
      extraction_job_id: "ext-ab",
      document_ids: ["doc-ab"],
      selected_point_ids: ["pt-ab-0", "pt-ab-1"],
      question_config: { single_choice: 0, true_false: 2, fill_blank: 0 },
      consent_id: consent,
    });
    expect(cancelSignals).toHaveLength(2);
    expect(cancelSignals.every((s) => !s.aborted)).toBe(true);
    engine.cancelJob(created.job_id);
    expect(cancelSignals.every((s) => s.aborted)).toBe(true);

    // 2. 并发多路中一路抛出 401 致命错误时，立即中止其余并发路的 AbortSignal 并使任务失败
    blocks.forEach((b, i) => {
      state.points.push({
        id: `pt-ab-401-${i}`, extraction_job_id: "ext-ab-401", document_id: "doc-ab", source_block_id: b.id,
        content: b.text, bloom_level: "remember", category: "职责",
        eligible_types: ["true_false"], selected: true, selectable: true,
        requires_source_review: false, created_at: null,
      });
    });
    state.jobs.push({
      id: "ext-ab-401", job_type: "extraction", status: "completed", stage: "已完成",
      current: 1, total: 1, error: null, document_id: "doc-ab", quiz_record_id: null,
      ai_profile_id: PUBLIC_PROFILE_ID, created_at: null, updated_at: null, finished_at: null,
      payload: { document_ids: ["doc-ab"], auto_generate: false },
    });

    let callIdx = 0;
    const fatalSignals: AbortSignal[] = [];
    let rejectFirst!: (err: unknown) => void;
    engine.configureEngineRuntime({
      concurrency: 2,
      aiCaller: (_task, _beforeSend, signal) => {
        const idx = callIdx++;
        if (signal) fatalSignals.push(signal);
        if (idx === 0) {
          return new Promise((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new EngineError(409, "CANCELLED", "任务已取消。"));
          });
        });
      },
    });
    const created401 = engine.createGenerationJob({
      extraction_job_id: "ext-ab-401",
      document_ids: ["doc-ab"],
      selected_point_ids: ["pt-ab-401-0", "pt-ab-401-1"],
      question_config: { single_choice: 0, true_false: 2, fill_blank: 0 },
      consent_id: consent,
    });
    await vi.waitFor(() => expect(fatalSignals).toHaveLength(2));
    expect(fatalSignals.every((s) => !s.aborted)).toBe(true);

    rejectFirst(new EngineError(401, "AI_AUTH_FAILED", "API Key 无效或已过期。"));
    await vi.waitFor(() => {
      expect(fatalSignals[1].aborted).toBe(true);
      expect(engine.getJob(created401.job_id).status).toBe("failed");
    });
    expect(engine.getJob(created401.job_id).error?.code).toBe("AI_AUTH_FAILED");
  });
});
