import type { ExportFileDto } from "../api/endpoints";
import type {
  AIProfileDto,
  BlockRanges,
  ConsentStatusDto,
  DocumentDto,
  EstimateDto,
  JobDto,
  KnowledgePointDto,
  QuestionDto,
  QuizRecordDto,
  ValidationIssue,
} from "../types/api";
import {
  callAi,
  byokFingerprint,
  getByokSettings,
  getByokSummary,
  isLegacyByokFingerprint,
  matchesJobFingerprint,
  sleepWithSignal,
  type AiTask,
} from "./aiClient";
import { buildExportBlob } from "./exportDocx";
import {
  EngineError,
  PUBLIC_LIMITS,
  PUBLIC_PROFILE_ID,
  clampConfig,
  clone,
  newId,
  nowIso,
  publicProfile,
  totalQuestions,
  type ExportFileRecord,
  type JobPayload,
  type PublicJobType,
  type PublicState,
  type QuestionConfig,
  type SourceBlock,
  type StoredDocument,
  type StoredJob,
} from "./model";
import { isSupportedDocumentName, mediaTypeOf, parseDocumentFile } from "./parse";
import { parseLooseJson } from "./prompts";
import { extractionScope, requestBlocks } from "./scope";
import { deleteExportBlobs, loadExportBlob, loadState, saveExportBlob, saveState } from "./store";
import {
  buildSlots,
  dedupeCandidates,
  entailsSource,
  estimateTokens,
  normalizeText,
  semanticNormalize,
  type CandidatePoint,
  type SlotPlan,
} from "./text";
import { coverage, matchPoints, priority } from "./selection";
import { issuesOf, validateQuestion } from "./validate";

const QUESTION_TYPE_LABELS = {
  single_choice: "单选题",
  true_false: "判断题",
  fill_blank: "填空题",
} as const;

const BLOOM_LEVELS = new Set(["remember", "understand", "apply", "analyze"]);
const SUPPORTED_TYPES = new Set(["single_choice", "true_false", "fill_blank"]);
const FATAL_AI_CODES = new Set([
  "CONSENT_REQUIRED",
  "AI_JOB_PROFILE_CHANGED",
  "AI_KEY_INVALID",
  "AI_NOT_CONFIGURED",
  "AI_KEY_MISSING",
  "AI_ENDPOINT_NOT_FOUND",
]);
const TRANSIENT_AI_CODES = new Set([
  "AI_UPSTREAM_BUSY",
  "AI_UPSTREAM_FAILED",
  "AI_NETWORK",
  "AI_TIMEOUT",
]);

export interface EngineRuntimeHooks {
  concurrency?: number;
  baseBackoffMs?: number;
  aiCaller?: (task: AiTask, beforeSend?: () => void, signal?: AbortSignal) => Promise<unknown>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

let runtimeHooks: EngineRuntimeHooks = {};

/** 供测试或高级配置调整并发与退避策略；不传参则恢复默认配置。 */
export function configureEngineRuntime(hooks: EngineRuntimeHooks = {}) {
  runtimeHooks = { ...hooks };
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return sleepWithSignal(ms, signal);
}

function resolvedConcurrency(): number {
  const configured =
    runtimeHooks.concurrency ??
    getByokSettings().concurrency ??
    PUBLIC_LIMITS.defaultConcurrency;
  const parsed = Math.floor(Number(configured));
  if (!Number.isFinite(parsed) || parsed < 1) return PUBLIC_LIMITS.defaultConcurrency;
  return Math.min(PUBLIC_LIMITS.maxConcurrency, parsed);
}

function isFatalAiError(error: unknown): boolean {
  if (!(error instanceof EngineError)) return false;
  return error.status === 401 || error.status === 402 || FATAL_AI_CODES.has(error.code);
}

function isTransientAiError(error: unknown): boolean {
  if (!(error instanceof EngineError)) return false;
  return error.status === 429 || error.status === 503 || TRANSIENT_AI_CODES.has(error.code);
}

export function isSlotMissing(question: QuestionDto | undefined): boolean {
  return (
    !question ||
    !question.stem ||
    question.validation_state !== "passed" ||
    question.review_state === "rejected"
  );
}

let state: PublicState | null = null;
let initPromise: Promise<PublicState> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | undefined;
const blobUrls = new Map<string, string>();
const blobCache = new Map<string, Blob>();
const jobControllers = new Map<string, AbortController>();

function current(): PublicState {
  if (!state) throw new EngineError(503, "NOT_READY", "本地数据尚未初始化。", "刷新页面重试");
  return state;
}

/** 供自动化测试重置引擎内存与运行时钩子。 */
export function resetEngineForTests() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = undefined;
  for (const controller of jobControllers.values()) controller.abort();
  jobControllers.clear();
  for (const url of blobUrls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore in environments without revokeObjectURL
    }
  }
  blobUrls.clear();
  blobCache.clear();
  state = null;
  initPromise = null;
  runtimeHooks = {};
}

export function ensureState(): Promise<PublicState> {
  if (state) return Promise.resolve(state);
  if (!initPromise) {
    initPromise = (async () => {
      const loaded = await loadState();
      state = loaded;
      let changed = false;
      for (const job of loaded.jobs) {
        if (job.status === "queued" || job.status === "running") {
          job.status = "interrupted";
          job.stage = "程序上次退出时中断";
          job.updated_at = nowIso();
          changed = true;
        }
      }
      // 为旧版持久化的驳回题和校验失败题重新计算缺失数，保留原修改时间。
      for (const quiz of loaded.quizzes) {
        const updated = quiz.updated_at;
        refreshQuiz(quiz);
        syncFrozenPointsUsed(quiz);
        quiz.updated_at = updated;
      }
      for (const document of loaded.documents) {
        if (document.dto.parse_status === "running" || document.dto.parse_status === "pending") {
          document.dto.parse_status = "failed";
          document.dto.parse_error = "上次退出时解析中断，请重新上传";
          changed = true;
        }
      }
      for (const files of Object.values(loaded.exports)) {
        for (const file of files) {
          if (file.download_url) {
            file.download_url = "";
            changed = true;
          }
          if (file.blob instanceof Blob) {
            blobCache.set(file.id, file.blob);
            const persisted = await saveExportBlob(file.id, file.blob);
            if (persisted) {
              delete file.blob;
              changed = true;
            }
          }
        }
      }
      if (changed) await saveState(loaded);
      return loaded;
    })();
  }
  return initPromise;
}

function persist(immediate = false) {
  if (!state) return;
  if (immediate) {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = undefined;
    void saveState(state);
    return;
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    if (state) void saveState(state);
  }, 350);
}

function jobDto(job: StoredJob): JobDto {
  const { payload, ...dto } = job;
  const result: JobDto = {
    ...dto, ranges: payload.ranges, auto_generate: payload.auto_generate, mode: payload.mode,
    generation_id: payload.generation_id, document_ids: payload.document_ids, question_config: payload.question_config,
  };
  if (["interrupted", "cancelled", "partial", "failed"].includes(job.status) ||
    (job.job_type === "extraction" && job.status === "completed" && !payload.generation_id)) {
    try {
      const source = job.job_type === "generation" ? generationSource(job) : extractionSource(job);
      Object.assign(result, source.snapshot);
      if ("groupCount" in source) result.total = source.groupCount;
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      result.scope_error = error.message;
      result.ranges = undefined;
    }
  }
  return clone(result);
}

function findJob(id: string): StoredJob | undefined {
  return current().jobs.find((job) => job.id === id);
}

function findQuiz(id: string): QuizRecordDto | undefined {
  return current().quizzes.find((quiz) => quiz.id === id);
}

function findQuestion(id: string): { quiz: QuizRecordDto; question: QuestionDto } | null {
  for (const quiz of current().quizzes) {
    const question = quiz.questions?.find((item) => item.id === id);
    if (question) return { quiz, question };
  }
  return null;
}

function findPoint(id: string): KnowledgePointDto | undefined {
  return current().points.find((point) => point.id === id);
}

function findBlock(id: string): SourceBlock | undefined {
  for (const document of current().documents) {
    const block = document.blocks.find((item) => item.id === id);
    if (block) return block;
  }
  return undefined;
}

function documentOrder(documentId: string): number {
  return current().documents.findIndex((document) => document.dto.id === documentId);
}

function documentName(documentId: string): string {
  return current().documents.find((document) => document.dto.id === documentId)?.dto.original_name ?? "";
}

function selectedDocuments(ids: string[]): StoredDocument[] {
  return ids
    .map((id) => current().documents.find((document) => document.dto.id === id))
    .filter((document): document is StoredDocument => Boolean(document));
}

function questionTotal(config: Record<string, number> | QuestionConfig): number {
  return (
    Number(config.single_choice || 0) +
    Number(config.true_false || 0) +
    Number(config.fill_blank || 0)
  );
}

function questionBySlot(quiz: QuizRecordDto, slot: number): QuestionDto | undefined {
  return quiz.questions?.find((question) => question.slot_number === slot);
}

function blankQuestion(quizId: string, plan: SlotPlan): QuestionDto {
  return {
    id: newId("q"),
    quiz_record_id: quizId,
    slot_number: plan.slot_number,
    question_type: plan.question_type,
    knowledge_point_id: null,
    stem: null,
    options: null,
    answer: null,
    acceptable_answers: null,
    explanation: null,
    validation_state: "pending",
    validation_issues: [],
    review_state: "unreviewed",
    attempt_count: 0,
  };
}

function invalidateExports(quizId: string) {
  for (const file of current().exports[quizId] ?? []) {
    file.is_current = false;
  }
}

function syncFrozenPointsUsed(quiz: QuizRecordDto) {
  const used = new Set(
    (quiz.questions ?? [])
      .filter((question) => Boolean(question.stem) && Boolean(question.knowledge_point_id))
      .map((question) => question.knowledge_point_id),
  );
  for (const point of quiz.frozen_points ?? []) {
    point.used = used.has(point.id);
  }
}

function refreshQuiz(quiz: QuizRecordDto) {
  const questions = (quiz.questions ?? []).filter(Boolean);
  const target = questionTotal(quiz.question_config);
  const approved = questions.filter(
    (q) => q.stem && q.validation_state === "passed" && q.review_state === "approved",
  ).length;
  const unreviewed = questions.filter(
    (q) => q.stem && q.validation_state === "passed" && q.review_state === "unreviewed",
  ).length;
  const rejected = questions.filter((q) => q.review_state === "rejected").length;
  // 缺失口径与本地版一致：空槽位、未通过程序校验或已驳回均计入缺失（规格 4.3 / v2.0）
  const missing = questions.filter((q) => isSlotMissing(q)).length;
  const allValid =
    questions.length === target &&
    Object.keys(QUESTION_TYPE_LABELS).every(type =>
      questions.filter(q => q.question_type === type).length === Number(quiz.question_config[type] || 0)) &&
    questions.every((q) => Boolean(q.stem) && q.validation_state === "passed");
  quiz.progress = {
    target,
    approved,
    unreviewed,
    rejected,
    missing,
    export_ready: target > 0 && approved >= target && missing === 0 && allValid,
  };
  if (!quiz.progress.export_ready) {
    if (quiz.status === "exported") {
      invalidateExports(quiz.id);
    }
    quiz.status = "draft";
  } else if (quiz.status !== "exported") {
    quiz.status = "ready";
  }
  quiz.updated_at = nowIso();
}

function createJob(input: {
  type: PublicJobType;
  stage: string;
  total: number;
  payload: JobPayload;
  documentId?: string | null;
  quizRecordId?: string | null;
}): StoredJob {
  if (input.quizRecordId) ensureIdle(input.quizRecordId);
  const job: StoredJob = {
    id: newId("job"),
    job_type: input.type,
    status: "queued",
    document_id: input.documentId ?? input.payload.document_ids?.[0] ?? null,
    quiz_record_id: input.quizRecordId ?? input.payload.quiz_record_id ?? null,
    ai_profile_id: PUBLIC_PROFILE_ID,
    stage: input.stage,
    current: 0,
    total: input.total,
    error: null,
    created_at: nowIso(),
    updated_at: nowIso(),
    finished_at: null,
    payload: { ...input.payload, profile_fingerprint: byokFingerprint() },
  };
  current().jobs.unshift(job);
  current().jobs = current().jobs.filter((item, index) =>
    index < 40 || (item.job_type === "extraction" && item.status === "completed") ||
    ["queued", "running", "interrupted"].includes(item.status));
  persist();
  return job;
}

function updateJob(job: StoredJob, patch: Partial<JobDto>) {
  Object.assign(job, patch, { updated_at: nowIso() });
  persist();
}

function ensureIdle(quizId: string, except?: string) {
  if (current().jobs.some((job) => job.quiz_record_id === quizId && job.id !== except &&
    ["queued", "running"].includes(job.status))) {
    throw new EngineError(409, "GENERATION_ACTIVE", "试卷正在生成。", "等本次生成完成后再操作");
  }
}

function isCancelled(jobId: string): boolean {
  return findJob(jobId)?.status !== "running";
}

function checkJobAccess(job: StoredJob, consentId = job.payload.consent_id) {
  if (!matchesJobFingerprint(job.payload.profile_fingerprint)) {
    throw new EngineError(409, "AI_JOB_PROFILE_CHANGED", "任务使用的服务或模型已变更。", "恢复原配置后继续");
  }
  if (!consentId || consentStatus(PUBLIC_PROFILE_ID).consent?.id !== consentId) {
    throw new EngineError(403, "CONSENT_REQUIRED", "数据发送授权已失效。", "返回 AI 配置重新确认");
  }
}

function beforeSend(job: StoredJob) {
  if (isCancelled(job.id)) throw new EngineError(409, "CANCELLED", "任务已取消。");
  checkJobAccess(job);
}

function failJob(job: StoredJob, error: unknown) {
  if (isCancelled(job.id)) return;
  const engineError =
    error instanceof EngineError
      ? error
      : new EngineError(500, "ENGINE_FAILED", "处理过程中出现未知错误。", "稍后重试");
  if (["CONSENT_REQUIRED", "AI_JOB_PROFILE_CHANGED", "AI_KEY_MISSING"].includes(engineError.code)) {
    updateJob(job, { status: "interrupted", stage: engineError.message,
      error: { code: engineError.code, message: engineError.message } });
    persist(true);
    return;
  }
  const quiz = job.quiz_record_id ? findQuiz(job.quiz_record_id) : null;
  const generated = quiz?.questions?.some((question) => question.stem) ?? false;
  job.status = job.job_type === "generation" && generated ? "partial" : "failed";
  job.stage = "已中断";
  job.error = { code: engineError.code, message: engineError.message };
  job.finished_at = nowIso();
  job.updated_at = nowIso();
  persist(true);
}

export async function runJob(jobId: string): Promise<void> {
  const job = findJob(jobId);
  if (!job) return;
  if (job.status !== "queued") return;
  job.status = "running";
  job.stage = job.job_type === "extraction" ? "准备抽取" : "准备生成";
  job.error = null;
  job.finished_at = null;
  job.updated_at = nowIso();
  persist(true);

  const controller = new AbortController();
  jobControllers.set(jobId, controller);
  try {
    if (job.job_type === "extraction") await runExtraction(job, controller);
    else if (job.job_type === "generation") await runGeneration(job, controller);
  } catch (error) {
    failJob(job, error);
  } finally {
    jobControllers.delete(jobId);
  }
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") return parseLooseJson(raw);
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseCandidates(
  raw: unknown,
  allowed: Map<string, SourceBlock>,
): { candidates: CandidatePoint[]; errors: string[] } {
  const object = parseJsonObject(raw);
  const list = Array.isArray(object?.points) ? (object.points as unknown[]) : [];
  const candidates: CandidatePoint[] = [];
  const errors: string[] = [];
  if (!list.length) errors.push("返回的 points 为空或不是数组");

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const blockId = asString(record.source_block_id);
    const content = asString(record.content);
    const category = asString(record.category);
    const bloom = asString(record.bloom_level) || "understand";
    const types = Array.isArray(record.eligible_types)
      ? record.eligible_types.map(asString).filter(Boolean)
      : [];
    const block = allowed.get(blockId);
    if (!block) {
      errors.push(`source_block_id 不在本轮文本块内：${blockId || "(空)"}`);
      continue;
    }
    if (content.length < 10 || content.length > 200) {
      errors.push(`考点长度 ${content.length} 越界（需 10–200 字）`);
      continue;
    }
    if (category.length < 2 || category.length > 20) {
      errors.push(`分类长度 ${category.length} 越界（需 2–20 字）`);
      continue;
    }
    if (!BLOOM_LEVELS.has(bloom)) {
      errors.push(`bloom_level 非法：${bloom}`);
      continue;
    }
    if (!types.length || types.some((type) => !SUPPORTED_TYPES.has(type))) {
      errors.push("eligible_types 为空或包含不支持的题型");
      continue;
    }
    candidates.push({
      source_block_id: block.id,
      content,
      bloom_level: bloom,
      category,
      eligible_types: types,
      document_order: documentOrder(block.document_id),
      block_ordinal: block.ordinal,
      requires_source_review: !entailsSource(content, block.normalized_text),
    });
  }
  return { candidates, errors };
}

async function extractChunk(
  job: StoredJob,
  blocks: SourceBlock[],
  quota: number,
  signal: AbortSignal,
): Promise<CandidatePoint[]> {
  const payload = requestBlocks(blocks);
  const allowed = new Map(payload.map(({ id }, i) => [id, blocks[i]]));
  const sleep = runtimeHooks.sleep ?? defaultSleep;
  let repair: string | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (isCancelled(job.id) || signal.aborted) {
      throw new EngineError(409, "CANCELLED", "任务已取消。");
    }
    let raw: unknown;
    try {
      beforeSend(job);
      raw = await (runtimeHooks.aiCaller ?? callAi)(
        { kind: "extraction", blocks: payload, quota, repair_errors: repair },
        () => beforeSend(job),
        signal,
      );
    } catch (error) {
      if (isCancelled(job.id) || signal.aborted) {
        throw new EngineError(409, "CANCELLED", "任务已取消。");
      }
      if (error instanceof EngineError && error.code === "AI_INVALID_RESPONSE" && attempt < 2) {
        repair = "上一次返回的内容无法解析。只返回 JSON 对象 {points:[...]}，不要输出解释或 Markdown。";
        await sleep(600, signal);
        continue;
      }
      throw error;
    }
    const parsed = parseCandidates(raw, allowed);
    if (parsed.candidates.length) return parsed.candidates;
    repair = parsed.errors.slice(0, 8).join("\n") || "必须返回 JSON 对象 {points:[...]}";
  }
  throw new EngineError(422, "EXTRACTION_EMPTY", "未能抽取有效考点，请补充材料或检查模型后重试。", "返回准备");
}

function toPointDto(
  candidate: CandidatePoint,
  jobId: string,
  selected: boolean,
): KnowledgePointDto {
  const block = findBlock(candidate.source_block_id);
  return {
    id: newId("point"),
    extraction_job_id: jobId,
    document_id: block?.document_id ?? "",
    source_block_id: candidate.source_block_id,
    content: candidate.content,
    bloom_level: candidate.bloom_level,
    category: candidate.category,
    eligible_types: candidate.eligible_types,
    selected,
    selectable: true,
    requires_source_review: candidate.requires_source_review ?? false,
    source_text: block?.text,
    locator_label: block?.locator_label,
    created_at: nowIso(),
  };
}

function candidateOf(point: KnowledgePointDto): CandidatePoint {
  const block = findBlock(point.source_block_id);
  return {
    source_block_id: point.source_block_id,
    content: point.content,
    bloom_level: point.bloom_level,
    category: point.category,
    eligible_types: point.eligible_types,
    document_order: block ? documentOrder(block.document_id) : 0,
    block_ordinal: block?.ordinal ?? 0,
    requires_source_review: point.requires_source_review,
  };
}

export function supplementCandidates(
  blocks: SourceBlock[],
  seen: Set<string>,
  needed: number,
): CandidatePoint[] {
  if (needed <= 0) return [];
  const additions: CandidatePoint[] = [];
  for (const block of blocks) {
    if (additions.length >= needed) break;
    const sentences = block.text
      .split(/[。！？；\n]+/)
      .map((sentence) => sentence.replace(/\s+/g, " ").trim())
      .filter((sentence) => sentence.length >= 12 && sentence.length <= 200);
    for (const sentence of sentences) {
      const key = semanticNormalize(sentence);
      if (seen.has(key)) continue;
      seen.add(key);
      additions.push({
        source_block_id: block.id,
        content: sentence.slice(0, 180),
        bloom_level: "understand",
        category: "程序摘录",
        eligible_types: ["single_choice", "true_false", "fill_blank"],
        document_order: documentOrder(block.document_id),
        block_ordinal: block.ordinal,
        requires_source_review: true,
      });
      if (additions.length >= needed) break;
    }
  }
  return additions;
}

async function runExtraction(job: StoredJob, controller: AbortController) {
  const documents = selectedDocuments(job.payload.document_ids ?? []);
  const totalQ = job.payload.target_question_count ?? 12;
  const { blocks, chunks, quotas } = extractionScope(documents, job.payload.ranges, totalQ);
  job.total = chunks.length;
  job.current = Math.min(job.current, chunks.length);
  updateJob(job, { total: chunks.length, stage: `切分为 ${chunks.length} 组文本块` });

  for (let index = job.current; index < chunks.length; index += 1) {
    if (isCancelled(job.id) || controller.signal.aborted) return;
    const chunk = chunks[index];
    job.stage = `提取原子考点 ${index + 1} / ${chunks.length}`;
    job.updated_at = nowIso();
    persist();
    const candidates = await extractChunk(job, chunk.blocks, quotas[index], controller.signal);
    if (isCancelled(job.id) || controller.signal.aborted) return;
    for (const candidate of candidates) {
      if (current().points.some((point) => point.extraction_job_id === job.id && semanticNormalize(point.content) === semanticNormalize(candidate.content) && point.source_block_id === candidate.source_block_id)) {
        continue;
      }
      current().points.push(toPointDto(candidate, job.id, false));
    }
    job.current = index + 1;
    updateJob(job, { current: job.current });
    persist(true);
  }
  if (isCancelled(job.id) || controller.signal.aborted) return;

  job.stage = "校验与去重";
  updateJob(job, { stage: "校验与去重" });

  const existing = current().points.filter((point) => point.extraction_job_id === job.id);
  let candidates = dedupeCandidates(existing.map(candidateOf));
  const seen = new Set(candidates.map((candidate) => semanticNormalize(candidate.content)));
  const targetCount = Math.max(totalQ, Math.min(60, Math.ceil(totalQ * 2.5)));
  if (candidates.length < targetCount) {
    candidates = dedupeCandidates([
      ...candidates,
      ...supplementCandidates(blocks, seen, targetCount - candidates.length),
    ]).slice(0, Math.max(targetCount, totalQ));
  }
  if (!candidates.length) {
    throw new EngineError(422, "EXTRACTION_EMPTY", "没有提取到可用考点，请更换文档或稍后重试。", "更换文档");
  }

  const slack = Math.max(3, Math.ceil(totalQ * 0.25));
  const selectCount = Math.min(candidates.length, totalQ + slack);
  const points = candidates.map(candidate => toPointDto(candidate, job.id, false))
    .sort((a,b) => priority(a) - priority(b));
  const config = job.payload.question_config;
  const match = config && coverage(config, points);
  const chosen = match?.ids ?? new Set<string>();
  for (const point of points) {
    if (chosen.size >= selectCount) break;
    chosen.add(point.id);
  }
  for (const point of points) point.selected = chosen.has(point.id);
  if (job.payload.auto_generate) beforeSend(job);
  current().points = [
    ...current().points.filter((point) => point.extraction_job_id !== job.id),
    ...points,
  ];

  job.status = "completed";
  job.current = job.total;
  job.stage = "已完成";
  job.finished_at = nowIso();
  job.updated_at = nowIso();
  // 同步创建下游任务并保存关联。路由、轮询及刷新只读，绝不重放生成。
  if (job.payload.auto_generate && match?.gap === 0) {
    createGenerationJob({
      extraction_job_id: job.id, document_ids: job.payload.document_ids,
      question_config: config, consent_id: job.payload.consent_id,
      selected_point_ids: [...chosen],
    });
  }
  persist(true);
}

interface ParsedQuestion {
  stem: string;
  options: string[];
  answer: string;
  answerContent: string;
  acceptable: string[];
  explanation: string;
}

function parseQuestion(raw: unknown, type: QuestionDto["question_type"]): ParsedQuestion | null {
  const object = parseJsonObject(raw);
  if (!object) return null;
  const stem = asString(object.stem);
  const explanation = asString(object.explanation);
  if (type === "single_choice") {
    const options = Array.isArray(object.options) ? object.options.map(asString) : [];
    return {
      stem,
      options,
      answer: "",
      answerContent: asString(object.answer_content),
      acceptable: [],
      explanation,
    };
  }
  if (type === "true_false") {
    return {
      stem,
      options: [],
      answer: asString(object.answer),
      answerContent: "",
      acceptable: [],
      explanation,
    };
  }
  return {
    stem,
    options: [],
    answer: asString(object.answer),
    answerContent: "",
    acceptable: Array.isArray(object.acceptable_answers)
      ? object.acceptable_answers.map(asString)
      : [],
    explanation,
  };
}

function scopeChanged(): never {
  throw new EngineError(409, "SCOPE_CHANGED", "无法核实原抽取边界，可能只抽取了部分段落。请返回准备页重新选材。", "已有试卷和导出仍保留");
}

// 177e196 先持久化预估组数，实际分组可能在第一个响应前尚未写入。
function isLegacyStart(job: StoredJob, docs: StoredDocument[]) {
  const { ranges, target_question_count: target, question_config: config, document_ids } = job.payload;
  return ranges === undefined && job.status === "interrupted" && job.current === 0 &&
    job.finished_at === null && !job.error && !job.failed_count && !job.quiz_record_id &&
    !job.payload.generation_id && !job.payload.quiz_record_id && !job.payload.point_ids && !job.payload.completed_slots &&
    job.document_id === document_ids?.[0] && !!job.payload.profile_fingerprint &&
    !!config && !!target && Number.isInteger(target) && target > 0 && target <= PUBLIC_LIMITS.maxQuestions &&
    totalQuestions(config) === target && job.total === Math.ceil(target / 3) &&
    !current().points.some(point => point.extraction_job_id === job.id) &&
    docs.every(d => d.blocks.every((b, i) => Number.isInteger(b.ordinal) && b.ordinal > 0 &&
      (i === 0 || b.ordinal > d.blocks[i-1].ordinal) && estimateTokens(b.text) === b.estimated_tokens &&
      normalizeText(b.text) === b.normalized_text));
}

// 旧版按勾选顺序 slice 到 24,000 字符，考点的 source_text 却从整块回填。
// 只有全部块完整且旧提示词没有裁掉边缘空白时，才可复用无 ranges 的抽取。
function extractionSource(job: StoredJob) {
  const { document_ids: ids, ranges, auto_generate } = job.payload;
  if (job.job_type !== "extraction" || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) scopeChanged();
  const docs = selectedDocuments(ids);
  if (docs.length !== ids.length || docs.some(d => d.dto.parse_status !== "ready" ||
    !Array.isArray(d.blocks) || d.dto.block_count !== d.blocks.length ||
    d.blocks.some(b => !b?.id || b.document_id !== d.dto.id || typeof b.text !== "string" || !b.text))) scopeChanged();
  if (ranges !== undefined && (!ranges || Object.keys(ranges).length !== ids.length || ids.some(id => !ranges[id]))) scopeChanged();
  let plan;
  try {
    plan = extractionScope(docs, ranges, job.payload.target_question_count);
  } catch (error) {
    if (error instanceof EngineError) scopeChanged();
    throw error;
  }
  const groupCount = plan.chunks.length;
  if (plan.full || !Number.isInteger(job.current) || job.current < 0 || job.current > groupCount ||
    (job.status === "completed" && job.current !== job.total) ||
    (!ranges && plan.blocks.some(b => b.text.trim() !== b.text))) scopeChanged();
  const blocks = new Map(plan.blocks.map(b => [b.id, b]));
  if (blocks.size !== plan.blocks.length || (job.total !== groupCount && !isLegacyStart(job, docs))) scopeChanged();
  return {
    groupCount,
    snapshot: { document_ids: ids, ranges: plan.ranges, auto_generate: !!auto_generate },
    blocks,
  };
}

function verifiedSource(points: KnowledgePointDto[], payload: JobPayload) {
  const extraction = points.length ? findJob(points[0].extraction_job_id) : undefined;
  if (!extraction || extraction.status !== "completed") scopeChanged();
  const { snapshot, blocks } = extractionSource(extraction);
  const ids = snapshot.document_ids;
  if (payload.document_ids && JSON.stringify(payload.document_ids) !== JSON.stringify(ids)) scopeChanged();
  if (payload.ranges && ids.some(id => payload.ranges?.[id]?.from !== snapshot.ranges[id].from ||
    payload.ranges?.[id]?.to !== snapshot.ranges[id].to)) scopeChanged();
  for (const point of points) {
    const block = blocks.get(point.source_block_id);
    if (!point.selectable || point.extraction_job_id !== extraction.id || !block ||
      block.document_id !== point.document_id || (point.source_text !== undefined && point.source_text !== block.text)) scopeChanged();
  }
  return { extraction, snapshot, blocks, points };
}

function quizSource(quiz: QuizRecordDto, payload: JobPayload = {}) {
  const frozen = quiz.frozen_points ?? [];
  const ids = new Set(frozen.map(p => p.id));
  if (ids.size !== frozen.length || (payload.point_ids &&
    (new Set(payload.point_ids).size !== ids.size || payload.point_ids.some(id => !ids.has(id))))) scopeChanged();
  const points = frozen.map(p => {
    const point = findPoint(p.id);
    if (!point || point.content !== p.content) scopeChanged();
    return point;
  });
  return verifiedSource(points, payload);
}

function generationSource(job: StoredJob) {
  const quiz = job.quiz_record_id && findQuiz(job.quiz_record_id);
  if (!quiz || quiz.id !== job.payload.quiz_record_id) scopeChanged();
  return quizSource(quiz, job.payload);
}

interface RateLimitGate {
  until: number;
}

async function generateSlot(input: {
  job: StoredJob;
  reserved: Set<string>;
  quiz: QuizRecordDto;
  question: QuestionDto;
  plan: SlotPlan;
  pool: KnowledgePointDto[];
  blocks: Map<string, SourceBlock>;
  candidates: string[];
  preferred?: string;
  rateGate: RateLimitGate;
  shouldAbort: () => boolean;
  signal: AbortSignal;
}): Promise<boolean> {
  const { job, reserved, quiz, question, plan, pool, candidates, rateGate, shouldAbort, signal } = input;
  const jobId = job.id;
  const aiCaller = runtimeHooks.aiCaller ?? callAi;
  const sleep = runtimeHooks.sleep ?? defaultSleep;
  const baseBackoffMs = runtimeHooks.baseBackoffMs ?? 1_000;

  let pointId = input.preferred;
  let repair: string | undefined;
  let transientRetries = 0;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (isCancelled(jobId) || shouldAbort() || signal.aborted) return false;
    while (rateGate.until > Date.now()) {
      try {
        await sleep(rateGate.until - Date.now(), signal);
      } catch {
        return false;
      }
      if (isCancelled(jobId) || shouldAbort() || signal.aborted) return false;
    }

    if (attempt === 3 && !transientRetries) {
      // 仅使用没有分给其他工作线程的备用考点，同步占用后再发送。
      const spare = candidates.find((id) => !reserved.has(id));
      if (spare) {
        pointId = spare;
        reserved.add(spare);
      }
    }
    const point = pool.find((item) => item.id === pointId);
    if (!point) continue;
    beforeSend(job);
    const block = input.blocks.get(point.source_block_id);
    if (!block) scopeChanged();
    const blockText = block.text;
    const task: AiTask = {
      kind: "question",
      question_type: plan.question_type,
      point_content: point.content,
      block_text: blockText,
      target_answer_hint: plan.answer_letter,
      target_answer: plan.target_answer,
      repair_errors: repair,
    };
    let raw: unknown;
    try {
      question.attempt_count += 1;
      raw = await aiCaller(
        task,
        () => {
          if (shouldAbort() || signal.aborted) throw new EngineError(409, "CANCELLED", "任务已停止。");
          beforeSend(job);
        },
        signal,
      );
    } catch (error) {
      if (isCancelled(jobId) || shouldAbort() || signal.aborted) return false;
      if (isFatalAiError(error)) {
        throw error;
      }
      if (isTransientAiError(error)) {
        const engineErr = error as EngineError;
        const retryAfter = engineErr.retryAfterMs;
        const jitter = baseBackoffMs > 0 ? Math.floor(Math.random() * Math.min(250, baseBackoffMs)) : 0;
        const waitMs =
          retryAfter !== undefined && retryAfter >= 0
            ? Math.min(30_000, retryAfter)
            : Math.min(30_000, baseBackoffMs * 2 ** transientRetries + jitter);
        transientRetries += 1;
        if (engineErr.status === 429 || engineErr.code === "AI_UPSTREAM_BUSY") {
          rateGate.until = Math.max(rateGate.until, Date.now() + waitMs);
        }
        if (attempt < 4) {
          if (waitMs > 0) {
            updateJob(job, { stage: "服务暂时繁忙，正在等待重试" });
            try {
              await sleep(waitMs, signal);
            } catch {
              return false;
            }
          }
          repair = "上一次请求触发临时限流或网络抖动，请重新按要求返回单一 JSON 对象。";
          continue;
        }
        if (!question.stem) {
          question.validation_state = "failed";
          question.validation_issues = [
            {
              code: engineErr.code,
              message: engineErr.message,
              severity: "blocking",
            },
          ];
        }
        return false;
      }
      repair = error instanceof EngineError ? error.message : "AI 请求失败";
      if (error instanceof EngineError && error.code === "AI_BAD_REQUEST") break;
      continue;
    }

    // 取消后丢弃在途未提交结果（规格 6.3）
    if (isCancelled(jobId) || shouldAbort() || signal.aborted) return false;

    const parsed = parseQuestion(raw, plan.question_type);
    if (!parsed) {
      repair = "必须返回指定字段的 JSON 对象，不要输出其他文本。";
      continue;
    }

    const options = parsed.options.map((option) => option.trim());
    let letter = "";
    if (plan.question_type === "single_choice") {
      const index = options.findIndex(
        (option) => normalizeText(option) === normalizeText(parsed.answerContent),
      );
      letter = index >= 0 ? "ABCD"[index] : "";
    }
    const answer = plan.question_type === "single_choice" ? letter : parsed.answer;

    const report = validateQuestion({
      question_type: plan.question_type,
      stem: parsed.stem,
      options: plan.question_type === "single_choice" ? options : null,
      answer,
      answer_content: parsed.answerContent,
      acceptable_answers: plan.question_type === "fill_blank" ? parsed.acceptable : null,
      explanation: parsed.explanation,
      target_answer: plan.target_answer,
      point_content: point.content,
      block_text: blockText,
    });

    if (!report.passed && attempt < 4) {
      repair = report.issues.map((issue) => issue.message).join("；");
      continue;
    }
    question.stem = parsed.stem;
    question.options = plan.question_type === "single_choice" ? options : null;
    question.answer = answer || null;
    question.acceptable_answers = plan.question_type === "fill_blank" ? parsed.acceptable : null;
    question.explanation = parsed.explanation;
    question.knowledge_point_id = point.id;
    question.source = {
      point_content: point.content,
      document_name: block && documentName(block.document_id),
      locator_label: block?.locator_label ?? null,
      block_text: blockText,
      page_number: block?.page_number ?? null,
    };
    question.validation_state = report.passed ? "passed" : "failed";
    question.validation_issues = issuesOf(report) as ValidationIssue[];
    question.review_state = "unreviewed";
    if (quiz.status === "exported") {
      invalidateExports(quiz.id);
      quiz.status = "draft";
    }

    if (report.passed) {
      const frozen = quiz.frozen_points?.find((item) => item.id === point.id);
      if (frozen) frozen.used = true;
      return true;
    }
    return false;
  }
  if (!question.stem) {
    question.validation_state = "failed";
    question.validation_issues = [{ code: "GENERATION_FAILED", severity: "blocking",
      message: repair || "本题生成失败，请重试或手动填写。" }];
  }
  return false;
}

async function runGeneration(job: StoredJob, controller: AbortController) {
  const quiz = job.payload.quiz_record_id ? findQuiz(job.payload.quiz_record_id) : undefined;
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");

  const { points, blocks } = generationSource(job);
  const config = clampConfig(job.payload.question_config ?? quiz.question_config);
  quiz.question_config = { ...config };
  quiz.questions = quiz.questions ?? [];
  const plans = buildSlots(config, quiz.seed);
  for (const plan of plans) {
    if (!questionBySlot(quiz, plan.slot_number)) {
      quiz.questions.push(blankQuestion(quiz.id, plan));
    }
  }
  quiz.questions.sort((a, b) => a.slot_number - b.slot_number);

  let targets: SlotPlan[];
  if (job.payload.mode === "regenerate" && job.payload.question_id) {
    const target = quiz.questions.find((question) => question.id === job.payload.question_id);
    const plan = plans.find((item) => item.slot_number === target?.slot_number);
    targets = plan ? [plan] : [];
  } else {
    targets = plans.filter((plan) => isSlotMissing(questionBySlot(quiz, plan.slot_number)));
  }
  const done = job.payload.completed_slots ??= [];
  targets = targets.filter((plan) => !done.includes(plan.slot_number));
  job.current = done.length;
  job.total = targets.length + done.length;
  updateJob(job, { total: job.total, stage: "建立题目槽位" });
  persist(true);

  if (!targets.length) {
    finishGeneration(job, quiz);
    return;
  }

  const targetNumbers = new Set(targets.map((plan) => plan.slot_number));
  const occupied = new Set(quiz.questions.filter((q) => !targetNumbers.has(q.slot_number) && q.stem)
    .map((q) => q.knowledge_point_id));
  const pool = points.filter((p) => !occupied.has(p.id));
  if (!pool.length) {
    throw new EngineError(409, "NO_POINTS", "没有可用考点，请返回上一步重新选择。", "返回选择考点");
  }
  const assignment = matchPoints(targets, pool, quiz.seed);
  if (Object.keys(assignment).length !== targets.length) {
    throw new EngineError(409, "INSUFFICIENT_POINT_MATCHING", "考点无法逐题匹配。", "增选适用考点或减少题数");
  }
  const reserved = new Set(Object.values(assignment));

  const concurrency = Math.max(1, Math.min(resolvedConcurrency(), targets.length));
  const rateGate: RateLimitGate = { until: 0 };
  let cursor = 0;
  let completed = done.length;
  let fatalError: unknown = null;
  job.failed_count ??= 0;

  const worker = async () => {
    while (true) {
      if (isCancelled(job.id) || fatalError) return;
      const nextIndex = cursor;
      if (nextIndex >= targets.length) return;
      cursor += 1;
      const plan = targets[nextIndex];
      const question = questionBySlot(quiz, plan.slot_number);
      if (!question) continue;
      job.stage =
        concurrency > 1
          ? `并发生成中（${concurrency} 路）· 已完成 ${completed} / ${job.total} 题`
          : `生成第 ${completed + 1} / ${job.total} 题 · ${QUESTION_TYPE_LABELS[plan.question_type]}`;
      job.updated_at = nowIso();
      persist();
      try {
        const success = await generateSlot({
          job,
          reserved,
          quiz,
          question,
          plan,
          pool,
          blocks,
          candidates: pool.filter(p => p.eligible_types.includes(plan.question_type)).map(p => p.id),
          preferred: assignment[plan.slot_number],
          rateGate,
          shouldAbort: () => Boolean(fatalError),
          signal: controller.signal,
        });
        if (!success && !isCancelled(job.id) && !fatalError) job.failed_count = (job.failed_count ?? 0) + 1;
      } catch (error) {
        if (!fatalError) {
          fatalError = error;
          controller.abort();
        }
        return;
      }
      if (isCancelled(job.id) || fatalError) return;
      done.push(plan.slot_number);
      completed += 1;
      job.current = completed;
      refreshQuiz(quiz);
      updateJob(job, {
        current: completed,
        stage:
          concurrency > 1
            ? `并发生成中（${concurrency} 路）· 已完成 ${completed} / ${job.total} 题`
            : `已完成 ${completed} / ${job.total} 题 · ${QUESTION_TYPE_LABELS[plan.question_type]}`,
      });
      persist(true);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (isCancelled(job.id)) return;
  if (fatalError) throw fatalError;
  finishGeneration(job, quiz);
}

function finishGeneration(job: StoredJob, quiz: QuizRecordDto) {
  const slotFailed = Boolean(job.failed_count);
  syncFrozenPointsUsed(quiz);
  refreshQuiz(quiz);
  const missing = quiz.progress?.missing ?? 0;
  job.status = slotFailed || (job.payload.mode !== "regenerate" && missing > 0) ? "partial" : "completed";
  job.stage = slotFailed && job.payload.mode === "regenerate"
    ? "本题未能重新生成"
    : job.status === "partial" ? `部分完成，还缺 ${missing} 题` : "已完成";
  job.current = job.total;
  job.finished_at = nowIso();
  job.updated_at = nowIso();
  persist(true);
}

// ---------------------------------------------------------------------------
// 文档
// ---------------------------------------------------------------------------

export async function listDocuments() {
  const items = current().documents.map(({ dto, blocks }) => ({
    ...clone(dto),
    truncated: dto.truncated ?? (dto.preview?.endsWith("（文档较长，仅保留公共体验范围内的文本）")
      || (dto.media_type === "pdf" && blocks.reduce((sum, b) => sum + b.text.length, 0) >= PUBLIC_LIMITS.maxDocumentChars
        && (blocks.at(-1)?.page_number ?? 0) < (dto.page_count ?? 0))),
    material: blocks.map(({ text, locator_label }) => ({ text, locator_label })),
  }));
  return { items, total: current().documents.length, page: 1, page_size: 50 };
}

export function getDocument(id: string): DocumentDto {
  const document = current().documents.find((item) => item.dto.id === id);
  if (!document) throw new EngineError(404, "DOCUMENT_NOT_FOUND", "文档不存在。", "刷新页面重试");
  return {
    ...clone(document.dto),
    blocks: document.blocks.map((block) => ({
      id: block.id,
      ordinal: block.ordinal,
      locator_kind: block.locator_kind,
      locator_label: block.locator_label,
      page_number: block.page_number,
      estimated_tokens: block.estimated_tokens,
    })),
    block_total: document.blocks.length,
  };
}

async function parseStoredDocument(document: StoredDocument, file: File) {
  try {
    const result = await parseDocumentFile(document.dto.id, file);
    document.blocks = result.blocks;
    document.dto.page_count = result.pageCount;
    document.dto.block_count = result.blocks.length;
    document.dto.parse_status = "ready";
    document.dto.preview = result.preview;
    document.dto.truncated = result.truncated;
  } catch (error) {
    document.dto.parse_status = "failed";
    document.dto.parse_error =
      error instanceof EngineError ? error.message : "文档解析失败，请更换文件。";
  }
  persist(true);
}

export async function uploadDocuments(files: File[]) {
  if (!files.length) throw new EngineError(400, "NO_FILES", "没有收到文件。", "请选择 PDF 或 DOCX");
  if (files.length > PUBLIC_LIMITS.maxFiles) {
    throw new EngineError(422, "TOO_MANY_FILES", `一次最多上传 ${PUBLIC_LIMITS.maxFiles} 个文件。`, "分批上传");
  }
  if (current().documents.length + files.length > PUBLIC_LIMITS.maxStoredDocuments) {
    throw new EngineError(
      422,
      "DOCUMENT_LIMIT_EXCEEDED",
      `最多保留 ${PUBLIC_LIMITS.maxStoredDocuments} 个文档，请先删除旧文档。`,
      "清理文档库",
    );
  }
  // 写入前原子校验全部文件的扩展名与大小，任一不合法则整体拒绝
  for (const file of files) {
    if (!isSupportedDocumentName(file.name)) {
      throw new EngineError(
        422,
        "UNSUPPORTED_FILE_TYPE",
        `「${file.name}」仅支持 PDF 和 DOCX 文件。`,
        "重新选择文件",
      );
    }
    if (file.size > PUBLIC_LIMITS.maxFileBytes) {
      throw new EngineError(422, "DOCUMENT_LIMIT_EXCEEDED", `「${file.name}」超过 15 MB 限制。`, "压缩或拆分文档");
    }
  }
  const created: { document: DocumentDto; job_id: string }[] = [];
  for (const file of files) {
    const document: StoredDocument = {
      dto: {
        id: newId("doc"),
        original_name: file.name,
        media_type: mediaTypeOf(file),
        size_bytes: file.size,
        page_count: null,
        block_count: 0,
        parse_status: "running",
        parse_error: null,
        created_at: nowIso(),
      },
      blocks: [],
    };
    current().documents.unshift(document);
    persist();
    void parseStoredDocument(document, file);
    created.push({ document: clone(document.dto), job_id: `parse-${document.dto.id}` });
  }
  persist(true);
  return { items: created };
}

function quizDocumentIds(quiz: QuizRecordDto): Set<string> {
  if (Array.isArray(quiz.document_ids)) return new Set(quiz.document_ids);
  const ids = new Set<string>();
  for (const fp of quiz.frozen_points ?? []) {
    const point = findPoint(fp.id);
    if (point?.document_id) ids.add(point.document_id);
  }
  for (const question of quiz.questions ?? []) {
    const point = question.knowledge_point_id ? findPoint(question.knowledge_point_id) : undefined;
    if (point?.document_id) ids.add(point.document_id);
  }
  for (const job of current().jobs) {
    if (job.quiz_record_id === quiz.id && job.payload.document_ids) {
      for (const docId of job.payload.document_ids) ids.add(docId);
    }
  }
  return ids;
}

export function documentDeletionImpact(id: string) {
  const document = current().documents.find((item) => item.dto.id === id);
  if (!document) throw new EngineError(404, "DOCUMENT_NOT_FOUND", "文档不存在。", "刷新页面重试");
  const inUse = current().jobs.some(j => j.job_type === "extraction" && j.payload.document_ids?.includes(id)
    && ["running", "queued", "interrupted"].includes(j.status));
  const extractionJobIds = new Set(
    current().jobs
      .filter((j) => j.job_type === "extraction" && j.payload.document_ids?.includes(id))
      .map((j) => j.id),
  );
  const relatedPointIds = new Set(
    current().points
      .filter((point) => point.document_id === id || extractionJobIds.has(point.extraction_job_id))
      .map((point) => point.id),
  );
  const blocking = current().quizzes.filter((quiz) => {
    const directIds = quizDocumentIds(quiz);
    if (directIds.has(id)) return true;
    if (
      quiz.frozen_points?.some((fp) => relatedPointIds.has(fp.id)) ||
      quiz.questions?.some((q) => Boolean(q.knowledge_point_id) && relatedPointIds.has(q.knowledge_point_id!))
    ) {
      return true;
    }
    // 仅当旧快照完全缺少 document_ids、冻结考点和任务元数据时回退文件名判定
    if (quiz.document_ids === undefined && directIds.size === 0 && !quiz.frozen_points?.length) {
      return Boolean(quiz.documents?.includes(document.dto.original_name));
    }
    return false;
  });
  const pointCount = current().points.filter((point) => point.document_id === id).length;
  return {
    can_delete: !inUse && blocking.length === 0,
    blocking_quiz_record_ids: blocking.map((quiz) => quiz.id),
    counts: {
      source_blocks: document.blocks.length,
      parse_jobs: 1,
      extraction_jobs: new Set(current().points.filter((point) => point.document_id === id).map((point) => point.extraction_job_id)).size,
      unfrozen_knowledge_points: pointCount,
    },
    deletion_token: `doc-${id}`,
    message: inUse ? "请先完成或取消引用该文档的抽取任务。" : blocking.length
      ? "该文档仍被历史试卷引用，需先删除对应试卷。"
      : "删除后，该文档的解析结果与未冻结考点将一并移除。",
  };
}

export function deleteDocument(id: string, token: string) {
  if (token !== `doc-${id}`) throw new EngineError(403, "INVALID_TOKEN", "删除凭证无效。", "重新打开删除确认");
  const impact = documentDeletionImpact(id);
  if (!impact.can_delete) throw new EngineError(409, "DOCUMENT_IN_USE", impact.message, "先删除引用试卷");
  current().documents = current().documents.filter((item) => item.dto.id !== id);
  current().jobs = current().jobs.filter(j => j.job_type !== "extraction" || !j.payload.document_ids?.includes(id));
  const frozen = new Set(current().quizzes.flatMap((quiz) => quiz.frozen_points?.map((point) => point.id) ?? []));
  current().points = current().points.filter(
    (point) => point.document_id !== id || frozen.has(point.id),
  );
  persist(true);
}

// ---------------------------------------------------------------------------
// 任务
// ---------------------------------------------------------------------------

export function listJobs() {
  return { items: current().jobs.map(jobDto), total: current().jobs.length, page: 1, page_size: 50 };
}

export function getJob(id: string): JobDto {
  const job = findJob(id);
  if (!job) throw new EngineError(404, "JOB_NOT_FOUND", "任务不存在。", "刷新页面重试");
  return jobDto(job);
}

export function cancelJob(id: string) {
  const job = findJob(id);
  if (!job) throw new EngineError(404, "JOB_NOT_FOUND", "任务不存在。", "刷新页面重试");
  if (!["queued", "running", "interrupted"].includes(job.status)) {
    return { status: job.status };
  }
  job.status = "cancelled";
  job.stage = "已取消";
  job.finished_at = nowIso();
  job.updated_at = nowIso();
  jobControllers.get(id)?.abort();
  persist(true);
  return { status: job.status };
}

export function resumeJob(id: string, consentId?: string) {
  const job = findJob(id);
  if (!job) throw new EngineError(404, "JOB_NOT_FOUND", "任务不存在。", "刷新页面重试");
  if (job.status !== "interrupted") {
    throw new EngineError(409, "JOB_NOT_RESUMABLE", "当前任务状态不能继续。", "查看任务状态");
  }
  if (job.quiz_record_id) ensureIdle(job.quiz_record_id, job.id);
  checkJobAccess(job, consentId);
  const source = job.job_type === "extraction" ? extractionSource(job) : generationSource(job);
  Object.assign(job.payload, source.snapshot);
  if ("groupCount" in source) job.total = source.groupCount;
  if (consentId) job.payload.consent_id = consentId;
  if (job.payload.profile_fingerprint && isLegacyByokFingerprint(job.payload.profile_fingerprint)) {
    job.payload.profile_fingerprint = byokFingerprint();
  }
  job.status = "queued";
  job.error = null;
  job.finished_at = null;
  job.updated_at = nowIso();
  persist(true);
  void runJob(id);
  return { job_id: job.id, status: job.status };
}

// ---------------------------------------------------------------------------
// AI 配置 / 同意
// ---------------------------------------------------------------------------

export async function listProfiles() {
  const profile = publicProfile(getByokSummary());
  return { items: [profile], total: 1, page: 1, page_size: 50 };
}

export async function probeProfile(id: string): Promise<AIProfileDto> {
  if (id !== PUBLIC_PROFILE_ID) throw new EngineError(404, "PROFILE_NOT_FOUND", "配置不存在。", "刷新页面重试");
  await callAi({ kind: "probe" });
  return publicProfile(getByokSummary());
}

export function rejectProfileMutation() {
  throw new EngineError(
    403,
    "BROWSER_CONFIG",
    "公共体验的 AI Key 只保存在浏览器，请在页面上直接填写或清除。",
    "返回 AI 配置",
  );
}

export function consentStatus(profileId: string): ConsentStatusDto {
  const fingerprint = byokFingerprint();
  const stored = current().consents[profileId];
  const valid = stored && stored.fingerprint === fingerprint ? stored : null;
  return {
    ai_profile_id: profileId,
    profile_fingerprint: fingerprint,
    consent: valid
      ? {
          id: valid.id,
          profile_fingerprint: valid.fingerprint,
          consented_at: valid.consented_at,
          revoked_at: null,
        }
      : null,
  };
}

export function createConsent(profileId: string) {
  const fingerprint = byokFingerprint();
  const stored = {
    id: newId("consent"),
    consented_at: nowIso(),
    fingerprint,
  };
  current().consents[profileId] = stored;
  persist(true);
  return {
    id: stored.id,
    profile_fingerprint: stored.fingerprint,
    consented_at: stored.consented_at,
    revoked_at: null,
  };
}

export function revokeConsent(id: string) {
  for (const [profileId, consent] of Object.entries(current().consents)) {
    if (consent.id === id) delete current().consents[profileId];
  }
  persist(true);
  return { id };
}

// ---------------------------------------------------------------------------
// 估算 / 抽取
// ---------------------------------------------------------------------------

export function estimate(body: Record<string, unknown>): EstimateDto {
  const config = clampConfig(body.question_config);
  const total = totalQuestions(config);
  const docs = Array.isArray(body.document_ids) ? body.document_ids.map(String) : [];
  const input = docs.length ? extractionScope(selectedDocuments(docs), body.ranges as BlockRanges, total).inputTokens : 0;
  const generation = total * PUBLIC_LIMITS.estimatedGenerationInputPerQuestion;
  return {
    estimated_input_tokens: input + generation,
    extraction_input_tokens: input,
    generation_input_tokens: generation,
    estimated_output_tokens: total * 420,
    estimated_cost: {
      value: null,
      currency: "USD",
      available: false,
      reason: "使用你自己的 Key，费用由所选服务商按实际 token 结算",
    },
  };
}

export function createExtractionJob(body: Record<string, unknown>) {
  const documentIds = Array.isArray(body.document_ids) ? body.document_ids.map(String) : [];
  if (!documentIds.length) throw new EngineError(400, "NO_DOCUMENTS", "请先选择文档。", "返回上传");
  if (!body.consent_id) throw new EngineError(403, "CONSENT_REQUIRED", "请先确认数据发送范围。", "返回 AI 配置");
  if (consentStatus(PUBLIC_PROFILE_ID).consent?.id !== body.consent_id) {
    throw new EngineError(403, "CONSENT_REQUIRED", "数据发送授权已失效。", "请重新确认");
  }
  const selected = selectedDocuments(documentIds);
  if (selected.length !== documentIds.length || selected.some(doc => doc.dto.parse_status !== "ready")) {
    throw new EngineError(409, "DOCUMENT_NOT_READY", "部分文档尚未就绪。", "请重新选择文档");
  }
  const target = Math.max(1, Math.min(60, Number(body.target_question_count) || 12));
  const { ranges, chunks } = extractionScope(selected, body.ranges as BlockRanges, target);
  const active = current().jobs.find(j => j.job_type === "extraction" &&
    ["queued", "running", "interrupted"].includes(j.status) &&
    JSON.stringify(j.payload.document_ids) === JSON.stringify(documentIds) &&
    JSON.stringify(j.payload.ranges) === JSON.stringify(ranges) &&
    j.payload.profile_fingerprint === byokFingerprint() &&
    j.payload.target_question_count === target && !!j.payload.auto_generate === !!body.auto_generate &&
    JSON.stringify(j.payload.question_config) === JSON.stringify(body.question_config));
  if (active) return { job_id: active.id };
  const job = createJob({
    type: "extraction",
    stage: "准备抽取",
    total: chunks.length,
    payload: {
      ranges,
      document_ids: documentIds,
      consent_id: String(body.consent_id),
      target_question_count: target,
      auto_generate: body.auto_generate === true,
      question_config: body.question_config ? clampConfig(body.question_config) : undefined,
    },
  });
  void runJob(job.id);
  return { job_id: job.id };
}

export function listPoints(jobId: string) {
  const points = current().points.filter((point) => point.extraction_job_id === jobId);
  return { items: clone(points), total: points.length, page: 1, page_size: 200 };
}

export function patchPoint(id: string, body: Record<string, unknown>) {
  const point = findPoint(id);
  if (!point) throw new EngineError(404, "POINT_NOT_FOUND", "考点不存在。", "刷新页面重试");
  point.selected = Boolean(body.selected);
  persist(true);
  return clone(point);
}

export function bulkSelectPoints(ids: string[], selected: boolean) {
  const set = new Set(ids);
  let updated = 0;
  for (const point of current().points) {
    if (set.has(point.id)) {
      point.selected = selected;
      updated += 1;
    }
  }
  persist(true);
  return { updated };
}

// ---------------------------------------------------------------------------
// 生成
// ---------------------------------------------------------------------------

export function createGenerationJob(body: Record<string, unknown>) {
  const pointIds = Array.isArray(body.selected_point_ids) ? body.selected_point_ids.map(String) : [];
  const extractionId = body.extraction_job_id ? String(body.extraction_job_id) : findPoint(pointIds[0])?.extraction_job_id;
  const extraction = extractionId ? findJob(extractionId) : undefined;
  if (extraction?.payload.generation_id) {
    const existing = findJob(extraction.payload.generation_id);
    if (existing?.quiz_record_id && findQuiz(existing.quiz_record_id)) {
      return { job_id: existing.id, quiz_record_id: existing.quiz_record_id };
    }
    throw new EngineError(409, "QUIZ_NOT_FOUND", "该任务的试卷已移除。", "请新建试卷");
  }
  if (!body.consent_id) throw new EngineError(403, "CONSENT_REQUIRED", "请先确认数据发送范围。", "返回 AI 配置");
  if (consentStatus(PUBLIC_PROFILE_ID).consent?.id !== body.consent_id) {
    throw new EngineError(403, "CONSENT_REQUIRED", "数据发送授权已失效。", "请重新确认");
  }
  const config = clampConfig(body.question_config);
  const total = totalQuestions(config);
  if (total < 1) throw new EngineError(400, "CONFIG_EMPTY", "题目数量不能为 0。", "返回配置题目");
  const points = current().points.filter((point) => pointIds.includes(point.id) && point.selected);
  if (points.length < total) {
    throw new EngineError(409, "NOT_ENOUGH_POINTS", `已选 ${points.length} 个考点，至少需要 ${total} 个。`, "返回选择考点");
  }
  if (points.length !== pointIds.length) scopeChanged();
  const source = verifiedSource(points, {
    document_ids: Array.isArray(body.document_ids) ? body.document_ids.map(String) : undefined,
  });
  if (source.extraction !== extraction) scopeChanged();
  checkJobAccess(source.extraction, String(body.consent_id));
  const documentIds = source.snapshot.document_ids;
  if (coverage(config, points).gap) {
    throw new EngineError(409, "INSUFFICIENT_POINT_MATCHING", "所选考点无法覆盖全部题型。", "增选考点或减少题数");
  }
  const quiz: QuizRecordDto = {
    id: newId("quiz"),
    status: "draft",
    question_config: { ...config },
    ai_profile_name: `自带 Key · ${getByokSummary().provider_label}`,
    model_name: getByokSummary().model || "未配置模型",
    seed: crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000,
    created_at: nowIso(),
    updated_at: nowIso(),
    document_ids: [...documentIds],
    documents: documentIds.map(documentName).filter(Boolean),
    questions: [],
    frozen_points: points.map((point) => ({
      id: point.id,
      content: point.content,
      category: point.category,
      bloom_level: point.bloom_level,
      eligible_types: point.eligible_types,
      used: false,
    })),
  };
  refreshQuiz(quiz);
  current().quizzes.unshift(quiz);

  const job = createJob({
    type: "generation",
    stage: "准备生成",
    total,
    quizRecordId: quiz.id,
    payload: {
      ...source.snapshot,
      quiz_record_id: quiz.id,
      point_ids: points.map(p => p.id),
      question_config: config,
      consent_id: String(body.consent_id),
      mode: "full",
    },
  });
  source.extraction.payload.generation_id = job.id;
  void runJob(job.id);
  return { job_id: job.id, quiz_record_id: quiz.id };
}

export function listQuizRecords() {
  const items = current().quizzes
    .map(({ questions: _questions, frozen_points: _points, ...summary }) => summary)
    .sort((a, b) =>
    String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
  );
  return { items: clone(items), total: items.length, page: 1, page_size: 50 };
}

export function getQuizRecord(id: string): QuizRecordDto {
  const quiz = findQuiz(id);
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");
  const detail = clone(quiz);
  for (const question of detail.questions ?? []) {
    const point = question.knowledge_point_id && findPoint(question.knowledge_point_id);
    if (point && question.source) question.source.document_name = documentName(point.document_id);
  }
  return detail;
}

export function fillMissing(quizId: string, consentId: string) {
  const quiz = findQuiz(quizId);
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");
  const missing = (quiz.questions ?? []).filter((question) => isSlotMissing(question)).length;
  if (!missing) throw new EngineError(409, "NOTHING_MISSING", "当前没有缺失的题目。", "返回复核");
  if (!consentId || consentStatus(PUBLIC_PROFILE_ID).consent?.id !== consentId) {
    throw new EngineError(403, "CONSENT_REQUIRED", "数据发送授权已失效。", "返回 AI 配置重新确认");
  }
  const job = createJob({
    type: "generation",
    stage: "准备补题",
    total: missing,
    quizRecordId: quiz.id,
    payload: {
      ...quizSource(quiz).snapshot,
      quiz_record_id: quiz.id,
      point_ids: quiz.frozen_points?.map((point) => point.id) ?? [],
      question_config: quiz.question_config as unknown as QuestionConfig,
      consent_id: consentId,
      mode: "fill",
    },
  });
  void runJob(job.id);
  return { job_id: job.id };
}

export function regenerateQuestion(questionId: string, consentId: string) {
  const found = findQuestion(questionId);
  if (!found) throw new EngineError(404, "QUESTION_NOT_FOUND", "题目不存在。", "刷新页面重试");
  if (!consentId || consentStatus(PUBLIC_PROFILE_ID).consent?.id !== consentId) {
    throw new EngineError(403, "CONSENT_REQUIRED", "数据发送授权已失效。", "返回 AI 配置重新确认");
  }
  const { quiz, question } = found;
  const job = createJob({
    type: "generation",
    stage: "重新生成",
    total: 1,
    quizRecordId: quiz.id,
    payload: {
      ...quizSource(quiz).snapshot,
      quiz_record_id: quiz.id,
      question_id: question.id,
      point_ids: quiz.frozen_points?.map((point) => point.id) ?? [],
      question_config: quiz.question_config as unknown as QuestionConfig,
      consent_id: consentId,
      mode: "regenerate",
    },
  });
  void runJob(job.id);
  return { job_id: job.id };
}

export function quizDeletionImpact(id: string) {
  const quiz = findQuiz(id);
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");
  return {
    counts: {
      questions: quiz.questions?.length ?? 0,
      exports: current().exports[id]?.length ?? 0,
    },
    deletion_token: `quiz-${id}`,
    message: "删除后该试卷、题目和导出记录将不可恢复。",
  };
}

export function deleteQuizRecord(id: string, token: string) {
  if (token !== `quiz-${id}`) throw new EngineError(403, "INVALID_TOKEN", "删除凭证无效。", "重新打开删除确认");
  ensureIdle(id);
  const removedIds: string[] = [];
  for (const file of current().exports[id] ?? []) {
    removedIds.push(file.id);
    const url = blobUrls.get(file.id);
    if (url) URL.revokeObjectURL(url);
    blobUrls.delete(file.id);
    blobCache.delete(file.id);
  }
  current().quizzes = current().quizzes.filter((quiz) => quiz.id !== id);
  delete current().exports[id];
  if (removedIds.length) void deleteExportBlobs(removedIds);
  persist(true);
}

// ---------------------------------------------------------------------------
// 复核
// ---------------------------------------------------------------------------

function revalidate(question: QuestionDto, answerContent?: string | null) {
  if (!question.stem) {
    question.validation_state = "pending";
    question.validation_issues = [];
    return;
  }
  // 人工编辑判断题不传入生成期随机种子 target_answer，避免被初始种子死锁（v2.0）
  const report = validateQuestion({
    question_type: question.question_type,
    stem: question.stem,
    options: question.options,
    answer: question.answer,
    answer_content: answerContent,
    acceptable_answers: question.acceptable_answers,
    explanation: question.explanation,
    point_content: question.source?.point_content ?? "",
    block_text: question.source?.block_text ?? "",
  });
  question.validation_state = report.passed ? "passed" : "failed";
  question.validation_issues = issuesOf(report) as ValidationIssue[];
}

export function patchQuestion(id: string, body: Record<string, unknown>) {
  const found = findQuestion(id);
  if (!found) throw new EngineError(404, "QUESTION_NOT_FOUND", "题目不存在。", "刷新页面重试");
  const { quiz, question } = found;
  ensureIdle(quiz.id);

  const requestedPointId =
    typeof body.knowledge_point_id === "string" ? body.knowledge_point_id.trim() : "";
  const effectivePointId = requestedPointId || question.knowledge_point_id || "";
  if (!question.stem && !effectivePointId) {
    throw new EngineError(
      422,
      "KNOWLEDGE_POINT_REQUIRED",
      "空槽位手动填写必须选择一个本试卷冻结考点。",
      "请先在编辑表单中选择关联考点",
    );
  }
  if (requestedPointId) {
    const frozen = quiz.frozen_points?.find((item) => item.id === requestedPointId);
    if (!frozen) {
      throw new EngineError(
        422,
        "POINT_NOT_FROZEN",
        "只能选择本试卷冻结的考点。",
        "请从试卷考点池中选择",
      );
    }
    const point = findPoint(requestedPointId);
    const block = point ? quizSource(quiz).blocks.get(point.source_block_id) : undefined;
    if (!point || !block || !frozen.eligible_types.includes(question.question_type) ||
        (frozen.used && requestedPointId !== question.knowledge_point_id)) {
      throw new EngineError(422, "POINT_UNAVAILABLE", "该考点已用、题型不符或原文缺失。", "请选择其他可用考点");
    }
    question.knowledge_point_id = requestedPointId;
    question.source = {
      point_content: point.content,
      document_name: documentName(block.document_id),
      locator_label: block.locator_label,
      block_text: block.text,
      page_number: block.page_number,
    };
  }

  let answerContent: string | undefined;
  if (typeof body.stem === "string") question.stem = body.stem;
  if (typeof body.explanation === "string") question.explanation = body.explanation;
  if (question.question_type === "single_choice") {
    if (Array.isArray(body.options)) {
      question.options = body.options.map((option) => String(option).trim());
    }
    if (typeof body.answer_content === "string") {
      answerContent = body.answer_content;
      const index = (question.options ?? []).findIndex(
        (option) => normalizeText(option) === normalizeText(String(body.answer_content)),
      );
      question.answer = index >= 0 ? "ABCD"[index] : null;
    }
  } else if (question.question_type === "true_false") {
    if (typeof body.answer === "string") question.answer = body.answer;
  } else {
    if (typeof body.answer === "string") question.answer = body.answer;
    if (Array.isArray(body.acceptable_answers)) {
      question.acceptable_answers = body.acceptable_answers.map((answer) => String(answer));
    }
  }
  revalidate(question, answerContent);
  question.review_state = "unreviewed";
  syncFrozenPointsUsed(quiz);
  refreshQuiz(quiz);
  persist(true);
  return clone(question);
}

export function reviewQuestion(id: string, decision: "approve" | "reject") {
  const found = findQuestion(id);
  if (!found) throw new EngineError(404, "QUESTION_NOT_FOUND", "题目不存在。", "刷新页面重试");
  const { quiz, question } = found;
  ensureIdle(quiz.id);
  if (decision === "approve" && (!question.stem || question.validation_state !== "passed")) {
    throw new EngineError(409, "QUESTION_NOT_VALID", "未通过程序校验的题目不能直接通过。", "先修正题目");
  }
  question.review_state = decision === "approve" ? "approved" : "rejected";
  refreshQuiz(quiz);
  persist(true);
  return clone(question);
}

export function deleteQuestion(id: string) {
  const found = findQuestion(id);
  if (!found) throw new EngineError(404, "QUESTION_NOT_FOUND", "题目不存在。", "刷新页面重试");
  const { quiz, question } = found;
  ensureIdle(quiz.id);
  question.stem = null;
  question.options = null;
  question.answer = null;
  question.acceptable_answers = null;
  question.explanation = null;
  question.knowledge_point_id = null;
  question.source = null;
  question.validation_state = "pending";
  question.validation_issues = [];
  question.review_state = "unreviewed";
  syncFrozenPointsUsed(quiz);
  refreshQuiz(quiz);
  persist(true);
}

export function bulkReview(quizId: string, ids: string[]) {
  const quiz = findQuiz(quizId);
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");
  const set = new Set(ids);
  ensureIdle(quizId);
  const selected = (quiz.questions ?? []).filter((question) => set.has(question.id));
  if (selected.length !== set.size || selected.some((q) => isSlotMissing(q) || q.review_state !== "unreviewed")) {
    throw new EngineError(409, "QUESTION_NOT_VALID", "部分题目已不在待复核状态。", "刷新后重新确认");
  }
  for (const question of selected) question.review_state = "approved";
  const approved = selected.length;
  refreshQuiz(quiz);
  persist(true);
  return { approved };
}

// ---------------------------------------------------------------------------
// 导出
// ---------------------------------------------------------------------------

function checkExportGate(quiz: QuizRecordDto) {
  const questions = quiz.questions ?? [];
  const config = quiz.question_config as unknown as QuestionConfig;
  const expected = totalQuestions(config);
  if (questions.length !== expected) {
    throw new EngineError(409, "EXPORT_NOT_READY", `题目数量与配置不一致（${questions.length}/${expected}）。`, "返回复核");
  }
  for (const type of ["single_choice", "true_false", "fill_blank"] as const) {
    const count = questions.filter((question) => question.question_type === type).length;
    if (count !== Number(config[type] || 0)) {
      throw new EngineError(409, "EXPORT_NOT_READY", "题型数量与配置不一致。", "返回复核");
    }
  }
  const blocked = questions.filter(
    (question) => !question.stem || question.validation_state !== "passed" || question.review_state !== "approved",
  );
  if (blocked.length) {
    throw new EngineError(409, "EXPORT_NOT_READY", `还有 ${blocked.length} 道题未通过校验或人工复核。`, "返回复核");
  }
}

function safeFilenameSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 60);
}

function exportFilename(kind: "student" | "answer", customTitle?: string): string {
  const date = new Date();
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(
    date.getDate(),
  ).padStart(2, "0")}`;
  const prefix = customTitle?.trim() ? safeFilenameSegment(customTitle) : "AI出题精灵";
  return `${prefix || "AI出题精灵"}_${stamp}_${kind === "student" ? "题目版" : "答案版"}.docx`;
}

function bindBlob(file: ExportFileRecord, blob: Blob) {
  const previous = blobUrls.get(file.id);
  if (previous) URL.revokeObjectURL(previous);
  const url = URL.createObjectURL(blob);
  blobUrls.set(file.id, url);
  blobCache.set(file.id, blob);
  file.download_url = url;
}

async function hydrateExports(quizId: string) {
  const quiz = findQuiz(quizId);
  const files = current().exports[quizId] ?? [];
  if (!quiz) return;
  for (const file of files) {
    if (file.download_url) continue;
    let blob: Blob | null = blobCache.get(file.id) ?? null;
    if (!blob && file.blob instanceof Blob) {
      blob = file.blob;
      const persisted = await saveExportBlob(file.id, blob);
      if (persisted) {
        delete file.blob;
        persist();
      }
    }
    if (!blob) {
      blob = await loadExportBlob(file.id);
    }
    // 旧版本仅存元数据，不允许用未复核的新草稿重建历史文件。
    if (!blob) {
      if (!file.is_current || !quiz.progress?.export_ready) continue;
      blob = await buildExportBlob(
        quiz,
        file.kind,
        file.custom_title ? { title: file.custom_title } : { title: "" },
      );
    }
    bindBlob(file, blob);
  }
}

export async function listExports(quizId: string) {
  await hydrateExports(quizId);
  const files = current().exports[quizId] ?? [];
  const batches = new Map<string, ExportFileRecord[]>();
  for (const file of files) {
    if (!file.download_url) continue;
    const list = batches.get(file.batch_id) ?? [];
    list.push(file);
    batches.set(file.batch_id, list);
  }
  const items = [...batches.entries()].map(([batchId, batchFiles]) => ({
    batch_id: batchId,
    files: batchFiles.map(({ blob: _blob, ...file }) => clone(file)),
    is_current: batchFiles.some((file) => file.is_current),
  }));
  return { items };
}

export async function createExports(quizId: string, options?: { title?: string }) {
  const quiz = findQuiz(quizId);
  if (!quiz) throw new EngineError(404, "QUIZ_NOT_FOUND", "试卷不存在。", "返回历史列表");
  ensureIdle(quizId);
  checkExportGate(quiz);
  const hasExplicitTitle = options !== undefined && options.title !== undefined;
  const customTitle = hasExplicitTitle
    ? options.title!.trim() || undefined
    : quiz.title?.trim() || undefined;
  const batchId = newId("batch");
  const records: ExportFileRecord[] = [];
  for (const kind of ["student", "answer"] as const) {
    const blob = await buildExportBlob(
      quiz,
      kind,
      hasExplicitTitle
        ? { title: customTitle ?? "" }
        : customTitle
          ? { title: customTitle }
          : undefined,
    );
    const file: ExportFileRecord = {
      id: newId("export"),
      batch_id: batchId,
      custom_title: customTitle,
      kind,
      filename: exportFilename(kind, customTitle),
      download_url: "",
      is_current: true,
      created_at: nowIso(),
    };
    await saveExportBlob(file.id, blob);
    bindBlob(file, blob);
    records.push(file);
  }
  for (const file of current().exports[quizId] ?? []) file.is_current = false;
  current().exports[quizId] = [...records, ...(current().exports[quizId] ?? [])];
  if (hasExplicitTitle) {
    quiz.title = customTitle ?? null;
  } else if (customTitle) {
    quiz.title = customTitle;
  }
  quiz.status = "exported";
  quiz.updated_at = nowIso();
  persist(true);
  const toDto = (file: ExportFileRecord): ExportFileDto => {
    const { batch_id: _batch, custom_title: _title, blob: _blob, ...dto } = file;
    return clone(dto);
  };
  return { student: toDto(records[0]), answer: toDto(records[1]) };
}
