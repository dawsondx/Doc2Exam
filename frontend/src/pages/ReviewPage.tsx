import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api/endpoints";
import { ApiError } from "../api/client";
import { useWorkflow } from "../store";
import { useToast } from "../components/ui/toast";
import { Badge, Card, Input, Label, Progress, Select, Textarea } from "../components/ui/primitives";
import { Button } from "../components/ui/button";
import { ConfirmDialog } from "../components/ui/dialog";
import { Icon } from "../components/ui/icons";
import { EmptyState, Notice, PageHeader, Segmented } from "../components/ui/layout";
import type { FrozenPointDto, QuestionDto } from "../types/api";

const TERMINAL_JOB_STATUSES = new Set([
  "completed",
  "partial",
  "failed",
  "cancelled",
  "interrupted",
]);

const TYPE_LABELS: Record<string, string> = {
  single_choice: "单选", true_false: "判断", fill_blank: "填空",
};

function stateBadges(question: QuestionDto) {
  return (
    <div className="flex flex-wrap gap-2">
      {question.validation_state === "passed" ? (
        <Badge tone="success">✓ 校验通过</Badge>
      ) : question.validation_state === "failed" ? (
        <Badge tone="danger">✕ 校验未通过</Badge>
      ) : (
        <Badge tone="neutral">… 待生成</Badge>
      )}
      {question.review_state === "approved" && <Badge tone="success">✓ 已通过复核</Badge>}
      {question.review_state === "rejected" && <Badge tone="danger">✕ 已驳回</Badge>}
      {question.review_state === "unreviewed" && question.validation_state === "passed" && (
        <Badge tone="warning">待复核</Badge>
      )}
    </div>
  );
}

function displayedAnswer(question: QuestionDto) {
  if (question.question_type !== "single_choice") return question.answer;
  const index = question.answer ? "ABCD".indexOf(question.answer) : -1;
  const option = index >= 0 ? question.options?.[index] : undefined;
  return option ? `${question.answer}. ${option}` : question.answer;
}

function buildEditForm(question: QuestionDto) {
  const answerIndex = question.answer ? "ABCD".indexOf(question.answer.toUpperCase()) : -1;
  const rawOptions = question.options ?? [];
  const options = Array.from({ length: 4 }, (_, index) => rawOptions[index] ?? "");
  return {
    stem: question.stem ?? "",
    explanation: question.explanation ?? "",
    options,
    correctIndex: answerIndex,
    answer: question.answer ?? (question.question_type === "true_false" ? "正确" : ""),
    acceptable_answers: (question.acceptable_answers ?? []).join("、"),
    knowledge_point_id: question.knowledge_point_id ?? "",
  };
}

function QuestionCard({
  question,
  frozenPoints,
  activeId,
  regenerate,
  publicView,
  authorized,
  onDirtyChange,
  discardEpoch = 0,
}: {
  publicView: boolean;
  question: QuestionDto;
  frozenPoints: FrozenPointDto[];
  activeId: string | null;
  regenerate: (question: QuestionDto) => void;
  authorized: boolean;
  onDirtyChange?: (questionId: string, dirty: boolean) => void;
  discardEpoch?: number;
}) {
  const { quizRecordId, refreshQuiz } = useWorkflow();
  const { push } = useToast();
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const regenerating = activeId === question.id;
  const quizLocked = Boolean(activeId);
  const [expandedSource, setExpandedSource] = useState(false);
  const [form, setForm] = useState(() => buildEditForm(question));
  const baseline = useMemo(() => buildEditForm(question), [question]);
  const isDirty = editing && (
    form.stem !== baseline.stem ||
    form.explanation !== baseline.explanation ||
    form.answer !== baseline.answer ||
    form.acceptable_answers !== baseline.acceptable_answers ||
    form.correctIndex !== baseline.correctIndex ||
    form.knowledge_point_id !== baseline.knowledge_point_id ||
    form.options.some((opt, index) => opt !== baseline.options[index])
  );

  useEffect(() => {
    onDirtyChange?.(question.id, isDirty);
  }, [question.id, isDirty, onDirtyChange]);

  useEffect(() => {
    if (discardEpoch > 0) setEditing(false);
  }, [discardEpoch]);

  useEffect(() => () => {
    onDirtyChange?.(question.id, false);
  }, [question.id, onDirtyChange]);

  useEffect(() => {
    if (!publicView || !editing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [publicView, editing]);

  const orderedPoints = useMemo(() => {
    const score = (point: FrozenPointDto) => {
      const compatible = point.eligible_types.includes(question.question_type) ? 0 : 1;
      const used = point.used ? 2 : 0;
      return used + compatible;
    };
    return [...frozenPoints].sort((a, b) => score(a) - score(b));
  }, [frozenPoints, question.question_type]);

  function openEdit() {
    setForm(buildEditForm(question));
    setEditing(true);
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      if (quizRecordId) await refreshQuiz(quizRecordId);
      push({ tone: "success", message: success });
    } catch (error) {
      push({
        tone: "danger",
        message: error instanceof ApiError ? `${error.message}(${error.action})` : "操作失败",
      });
    } finally {
      setBusy(false);
    }
  }

  const issues = question.validation_issues ?? [];
  const needsPointSelection = !question.stem || !question.knowledge_point_id;
  const canSaveEdit = (!needsPointSelection || Boolean(form.knowledge_point_id)) &&
    (question.question_type !== "single_choice" || form.correctIndex >= 0);

  return (
    <Card className="relative overflow-hidden p-0">
      <ConfirmDialog open={deleting} title="删除本题？" description="将清空题目，补齐后才能导出。" confirmLabel="确认删除"
        onCancel={() => setDeleting(false)} onConfirm={() => {
          setDeleting(false);
          void run(() => api.deleteQuestion(question.id), "已清空槽位");
        }} />
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center border border-[var(--color-rule)] bg-[var(--color-paper-hi)] font-[family-name:var(--font-outlier)] text-[11px] text-[var(--color-muted)]">
              {String(question.slot_number).padStart(2, "0")}
            </span>
            <Badge tone="neutral">{TYPE_LABELS[question.question_type]}</Badge>
            {question.attempt_count > 0 && (
              <span className="text-[11px] text-[var(--color-muted)]">
                调用 {question.attempt_count} 次
              </span>
            )}
          </div>
          {stateBadges(question)}
        </div>

        {regenerating && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 flex items-center gap-2.5 border-l-2 border-[var(--color-accent)] bg-[var(--color-accent-soft)]/50 px-3.5 py-2.5 text-[length:var(--text-xs)] text-[var(--color-ink)]"
          >
            <span className="live-dot shrink-0" aria-hidden="true" />
            <span>
              正在重新生成第 {question.slot_number} 题…</span>
          </div>
        )}

        {!editing && question.stem && (
          <div>
            <p className="mt-4 font-[family-name:var(--font-display)] text-[1.05rem] font-medium leading-7 tracking-[-0.005em] text-[var(--color-ink)] sm:text-[1.12rem]">
              {question.stem}
            </p>
            {question.question_type === "single_choice" && (
              <div className="mt-3 grid gap-1.5">
                {(question.options ?? []).map((option, index) => {
                  const letter = "ABCD"[index];
                  const correct = letter === question.answer;
                  return (
                    <div
                      key={index}
                      className={
                        "flex items-start gap-2.5 border px-3 py-2 text-[length:var(--text-sm)] leading-6 " +
                        (correct
                          ? "border-[var(--color-accent)]/30 bg-[var(--color-accent-soft)]/55 text-[var(--color-ink)]"
                          : "border-transparent text-[var(--color-neutral)]")
                      }
                    >
                      <span
                        className={
                          "mt-0.5 flex size-5 shrink-0 items-center justify-center border font-[family-name:var(--font-outlier)] text-[10px] " +
                          (correct
                            ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-accent-ink)]"
                            : "border-[var(--color-rule)] bg-[var(--color-paper-2)] text-[var(--color-muted)]")
                        }
                      >
                        {letter}
                      </span>
                      <span className="min-w-0 flex-1">{option}</span>
                      {correct && <Icon name="check" size={14} className="mt-1 shrink-0 text-[var(--color-accent)]" />}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-4 grid border border-[var(--color-rule)] bg-[var(--color-paper-2)]/60 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:divide-x sm:divide-[var(--color-rule)]">
              <div className="px-4 py-3">
                <p className="text-[9px] tracking-[0.16em] text-[var(--color-muted)]">答案</p>
                <p className="mt-1.5 font-[family-name:var(--font-outlier)] text-[length:var(--text-sm)] leading-6 text-[var(--color-accent)]">
                  {displayedAnswer(question)}
                  {question.question_type === "fill_blank" && question.acceptable_answers?.length
                    ? `(可接受:${question.acceptable_answers.join("、")})`
                    : ""}
                </p>
              </div>
              <div className="border-t border-[var(--color-rule)] px-4 py-3 sm:border-t-0">
                <p className="text-[9px] tracking-[0.16em] text-[var(--color-muted)]">解析</p>
                <p className="mt-1.5 text-[length:var(--text-sm)] leading-6 text-[var(--color-neutral)]">
                  {question.explanation}
                </p>
              </div>
            </div>
          </div>
        )}

        {!question.stem && !editing && (
          <p className="mt-4 flex items-center gap-2 border-l-2 border-[var(--color-warning)] bg-[#f7f0e1]/70 px-3.5 py-2.5 text-[length:var(--text-sm)] text-[var(--color-warning)]">
            <Icon name="alert" size={15} />
            槽位为空 — 可手动填写、重新生成或继续补题。
          </p>
        )}

        {issues.length > 0 && (
          <ul className="mt-3 space-y-1.5" aria-label="校验问题">
            {issues.map((issue, index) => (
              <li
                key={index}
                className={
                  "flex items-start gap-2 border-l-2 px-3 py-2 text-[length:var(--text-xs)] leading-5 " +
                  (issue.severity === "blocking"
                    ? "border-[var(--color-danger)] bg-[#f7eae5]/60 text-[var(--color-danger)]"
                    : "border-[var(--color-warning)] bg-[#f7f0e1]/60 text-[var(--color-warning)]")
                }
              >
                <Icon name="alert" size={13} className="mt-1 shrink-0" />
                <span className="min-w-0">
                  {issue.message}
                </span>
              </li>
            ))}
          </ul>
        )}

        {question.source && (
          <div className={publicView ? "mobile-source" : "mt-3"}>
            <button
              type="button"
              onClick={() => setExpandedSource(!expandedSource)}
              aria-expanded={expandedSource}
              className="inline-flex min-h-8 items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--color-accent)] underline-offset-4 hover:underline"
            >
              <Icon name="book" size={13} />
              {publicView ? <><span className="min-w-0">{question.source.document_name}<br />{question.source.locator_label}</span>
                <span className="ml-auto shrink-0">{expandedSource ? "收起原文" : "展开原文"}</span></> :
                <>出处:{question.source.locator_label ?? "(未知)"} · {expandedSource ? "收起原文" : "展开原文"}</>}
              <Icon
                name="chevronDown"
                size={13}
                className={"transition-transform " + (expandedSource ? "rotate-180" : "")}
              />
            </button>
            {expandedSource && (
              <blockquote className="mt-2 max-h-48 overflow-y-auto border-l-2 border-[var(--color-rule-strong)] bg-[var(--color-paper-2)] p-3.5 text-[length:var(--text-xs)] leading-6 text-[var(--color-neutral)]">
                {publicView ? <SourceText question={question} /> : question.source.block_text ?? "(原文缺失)"}
              </blockquote>
            )}
          </div>
        )}

        {editing && (
          <div className="mt-4 space-y-3 border-t border-[var(--color-rule)] bg-[var(--color-paper-2)]/55 p-4">
            <div>
              <Label htmlFor={`stem-${question.id}`}>题干</Label>
              <Textarea
                id={`stem-${question.id}`}
                rows={2}
                value={form.stem}
                onChange={(e) => setForm({ ...form, stem: e.target.value })}
              />
            </div>
            {question.question_type === "single_choice" && (
              <fieldset className="space-y-2.5">
                <legend className="mb-1.5 block text-[12px] font-medium tracking-[0.02em] text-[var(--color-neutral)]">
                  选项与正确答案（点选单选按钮指定正确答案）
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {form.options.map((option, index) => {
                    const letter = "ABCD"[index];
                    const isCorrect = form.correctIndex === index;
                    return (
                      <div
                        key={index}
                        className={
                          "rounded-[var(--radius-sm)] border p-2.5 transition-colors " +
                          (isCorrect
                            ? "border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)]/40"
                            : "border-[var(--color-rule)] bg-[var(--color-paper-hi)]/60")
                        }
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <Label htmlFor={`opt-${question.id}-${index}`} className="mb-0">
                            选项 {letter}
                          </Label>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[var(--color-ink)]">
                            <input
                              type="radio"
                              name={`correct-${question.id}`}
                              checked={isCorrect}
                              onChange={() => setForm({ ...form, correctIndex: index })}
                              aria-label={`将选项 ${letter} 设为正确答案`}
                              className="size-4 cursor-pointer accent-[var(--color-accent)]"
                            />
                            <span className={isCorrect ? "text-[var(--color-accent)]" : "text-[var(--color-muted)]"}>
                              {isCorrect ? "正确答案" : "设为答案"}
                            </span>
                          </label>
                        </div>
                        <Input
                          id={`opt-${question.id}-${index}`}
                          value={option}
                          onChange={(e) => {
                            const next = [...form.options];
                            next[index] = e.target.value;
                            setForm({ ...form, options: next });
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {question.question_type === "true_false" && (
              <div>
                <Label htmlFor={`ans-${question.id}`}>答案</Label>
                <Select
                  id={`ans-${question.id}`}
                  value={form.answer}
                  onChange={(e) => setForm({ ...form, answer: e.target.value })}
                >
                  <option value="正确">正确</option>
                  <option value="错误">错误</option>
                </Select>
              </div>
            )}
            {question.question_type === "fill_blank" && (
              <>
                <div>
                  <Label htmlFor={`ans-${question.id}`}>答案(须逐字出现在原文)</Label>
                  <Input
                    id={`ans-${question.id}`}
                    value={form.answer}
                    onChange={(e) => setForm({ ...form, answer: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor={`acc-${question.id}`}>可接受答案(顿号分隔,可选)</Label>
                  <Input
                    id={`acc-${question.id}`}
                    value={form.acceptable_answers}
                    onChange={(e) => setForm({ ...form, acceptable_answers: e.target.value })}
                  />
                </div>
              </>
            )}
            {needsPointSelection && (
              <div>
                <Label htmlFor={`point-${question.id}`}>关联考点（空槽位手填必选）</Label>
                <Select
                  id={`point-${question.id}`}
                  value={form.knowledge_point_id}
                  onChange={(e) => setForm({ ...form, knowledge_point_id: e.target.value })}
                >
                  <option value="">请选择本试卷冻结考点…</option>
                  {orderedPoints.map((point) => {
                    const summary =
                      point.content.length > 56
                        ? `${point.content.slice(0, 56)}…`
                        : point.content;
                    return (
                      <option key={point.id} value={point.id} disabled={(point.used && point.id !== question.knowledge_point_id) || !point.eligible_types.includes(question.question_type)}>
                        {point.used ? "[已用] " : !point.eligible_types.includes(question.question_type) ? "[题型不符] " : "[未用] "}
                        {point.category} · {summary}
                      </option>
                    );
                  })}
                </Select>
                {!form.knowledge_point_id && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--color-warning)]">
                    <Icon name="alert" size={13} />
                    空槽位手填须关联一个本试卷冻结考点，原文出处将由程序自动继承。
                  </p>
                )}
              </div>
            )}
            <div>
              <Label htmlFor={`exp-${question.id}`}>解析</Label>
              <Textarea
                id={`exp-${question.id}`}
                rows={2}
                value={form.explanation}
                onChange={(e) => setForm({ ...form, explanation: e.target.value })}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-[var(--color-rule)] bg-[var(--color-paper-2)]/45 px-4 py-3 sm:px-5">
        {editing ? (
          <>
            <Button
              loading={busy}
              disabled={!canSaveEdit || quizLocked}
              onClick={() =>
                void run(async () => {
                  const body: Record<string, unknown> = {
                    stem: form.stem,
                    explanation: form.explanation,
                  };
                  if (needsPointSelection && form.knowledge_point_id) {
                    body.knowledge_point_id = form.knowledge_point_id;
                  }
                  if (question.question_type === "single_choice") {
                    body.options = form.options;
                    body.answer_content = form.options[form.correctIndex] ?? "";
                  } else if (question.question_type === "true_false") {
                    body.answer = form.answer;
                  } else {
                    body.answer = form.answer;
                    body.acceptable_answers = form.acceptable_answers
                      .split("、")
                      .map((s) => s.trim())
                      .filter(Boolean);
                  }
                  await api.patchQuestion(question.id, body);
                  setEditing(false);
                }, "已保存并重新校验")
              }
            >
              保存(重新校验)
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setEditing(false)}>取消</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" disabled={quizLocked || busy} onClick={openEdit}>
              <Icon name="pen" size={14} />
              {question.stem ? "编辑" : "手动填写"}
            </Button>
            <Button
              variant="secondary"
              loading={regenerating}
              disabled={!authorized || busy || quizLocked}
              onClick={() => regenerate(question)}
            >
              <Icon name="refresh" size={14} />
              {question.stem ? "重新生成" : "生成本题"}
            </Button>
            <Button
              variant="secondary"
              loading={busy}
              disabled={quizLocked || busy || question.validation_state !== "passed"}
              onClick={() => void run(() => api.reviewQuestion(question.id, "approve"), "已通过复核")}
            >
              <Icon name="check" size={14} />
              通过
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={quizLocked || busy || question.review_state === "rejected"}
              onClick={() => void run(() => api.reviewQuestion(question.id, "reject"), "已驳回,槽位计为缺失")}
            >
              <Icon name="x" size={14} />
              驳回
            </Button>
            <Button
              variant="ghost"
              loading={busy}
              disabled={quizLocked || busy || !question.stem}
              onClick={() => publicView ? setDeleting(true) : void run(() => api.deleteQuestion(question.id), "已清空槽位")}
            >
              <Icon name="trash" size={14} />
              删除
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

function SourceText({ question }: { question: QuestionDto }) {
  const text = question.source?.block_text;
  if (!text) return <>暂无关联原文，请先补全题目。</>;
  // 仅为定位折叠空白，实际展示始终按原文索引切片。
  const indices: number[] = [];
  for (let i = 0; i < text.length; i++) if (/\S/.test(text[i])) indices.push(i);
  const compact = indices.map(i => text[i]).join("");
  for (const value of [question.source?.point_content, question.question_type === "fill_blank" && question.answer]) {
    const needle = value && value.replace(/\s/g,"");
    if (!needle) continue;
    const index = compact.indexOf(needle);
    if (index < 0) continue;
    const start = indices[index];
    const end = indices[index + needle.length - 1] + 1;
    return <>{text.slice(0,start)}<mark>{text.slice(start,end)}</mark>{text.slice(end)}</>;
  }
  return <>{text}</>;
}

function SourcePanel({ question }: { question: QuestionDto }) {
  const source = question.source;
  useEffect(() => {
    const panel = document.querySelector<HTMLElement>(".source-scroll");
    if (panel) panel.scrollTop = Math.max(0, (panel.querySelector("mark")?.offsetTop ?? 0) - 64);
  }, [question.id, source?.block_text, source?.point_content, question.answer]);
  return <aside className="source-panel" aria-label="原文对照">
    <div className="line"><h2>原文对照</h2><strong>第 {question.slot_number} 题</strong></div>
    <p>{source?.document_name}</p>
    <small>{source?.locator_label}</small>
    <blockquote className="source-scroll" tabIndex={0}>
      <SourceText question={question} />
    </blockquote>
    <small>按 J / K 切换下一题或上一题</small>
  </aside>;
}

export function ReviewPage({
  publicView = false,
  onFill,
  authorized,
  onDirtyChange,
  onNavigate,
}: {
  publicView?: boolean;
  onFill?: (id: string) => void;
  authorized?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onNavigate?: (path: string) => void;
}) {
  const { quiz, quizRecordId, refreshQuiz, refreshJobs, consentId, profiles, activeProfileId, goto, setGenerationJobId } = useWorkflow();
  const { push } = useToast();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [regenJob, setRegenJob] = useState<{ id: string; slot: number } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "issues" | "missing">("all");
  const [discardEpoch, setDiscardEpoch] = useState(0);
  const [pendingDiscard, setPendingDiscard] = useState<{
    description: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);
  const dirtyIdsRef = useRef(new Set<string>());

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const isAuthorized = authorized ?? (Boolean(consentId) && (!activeProfile || Boolean(activeProfile.compatible)));

  const handleDirtyChange = useCallback((questionId: string, dirty: boolean) => {
    if (dirty) dirtyIdsRef.current.add(questionId);
    else dirtyIdsRef.current.delete(questionId);
    onDirtyChange?.(dirtyIdsRef.current.size > 0);
  }, [onDirtyChange]);

  useEffect(() => {
    const dirtySet = dirtyIdsRef.current;
    dirtySet.clear();
    onDirtyChange?.(false);
    return () => {
      dirtySet.clear();
      onDirtyChange?.(false);
    };
  }, [quizRecordId, onDirtyChange]);

  useEffect(() => {
    if (quizRecordId) void refreshQuiz(quizRecordId);
  }, [quizRecordId, refreshQuiz]);

  async function regenerate(question: QuestionDto) {
    if (!isAuthorized || !consentId || activeId) return;
    setActiveId(question.id);
    try {
      const result = await api.regenerateQuestion(question.id, consentId);
      setRegenJob({ id: result.job_id, slot: question.slot_number });
    } catch (error) {
      setActiveId(null);
      push({ tone: "danger", message: error instanceof ApiError ? error.message : "重新生成失败，请重试" });
    }
  }

  // 筛选会卸载题卡，轮询由复核页持有，保证结果仍能写回。
  useEffect(() => {
    if (!regenJob || !quizRecordId) return;
    let alive = true;
    let failures = 0;
    let timer: number | undefined;
    async function poll() {
      if (!regenJob || !quizRecordId) return;
      try {
        const job = await api.getJob(regenJob.id);
        if (!alive) return;
        if (!TERMINAL_JOB_STATUSES.has(job.status)) {
          failures = 0;
          timer = window.setTimeout(poll, 500);
          return;
        }
        await refreshQuiz(quizRecordId);
        if (!alive) return;
        void refreshJobs();
        if (job.status === "completed") {
          push({ tone: "success", message: "第 " + regenJob.slot + " 题已就地重新生成，请重新复核" });
        } else {
          push({ tone: "warning", message: job.error?.message || "本题未完成重新生成，请检查任务状态或手动编辑" });
        }
      } catch {
        if (!alive) return;
        if (++failures < 4) {
          timer = window.setTimeout(poll, 1000);
          return;
        }
        push({ tone: "danger", message: "暂时无法获取重新生成结果，请刷新页面查看任务进度" });
      }
      setActiveId(null);
      setRegenJob(null);
    }
    void poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [regenJob, quizRecordId, refreshJobs, refreshQuiz, push]);

  const questions = quiz?.questions ?? [];
  const progress = quiz?.progress;
  const pending = (q: QuestionDto) => Boolean(q.stem) && q.validation_state === "passed" && q.review_state === "unreviewed";
  const missing = (q: QuestionDto) => !q.stem || q.validation_state !== "passed" || q.review_state === "rejected";
  const visibleQuestions = questions.filter((question) => {
    if (filter === "pending") return pending(question);
    if (filter === "approved") return question.review_state === "approved";
    if (filter === "issues") return question.validation_state === "failed" || question.review_state === "rejected";
    if (filter === "missing") return missing(question);
    return true;
  });

  const passed = visibleQuestions.filter(pending);
  const [focused, setFocused] = useState("");
  const current = visibleQuestions.find(q => q.id === focused) ?? visibleQuestions[0];
  useEffect(() => {
    if (!publicView) return;
    function cards() { return Array.from(document.querySelectorAll<HTMLElement>("[data-question]")); }
    function followScroll() {
      const line = (document.querySelector(".review-tools")?.getBoundingClientRect().bottom ?? 120) + 90;
      const card = cards().find(el => el.getBoundingClientRect().bottom > line);
      if (card?.dataset.question) setFocused(card.dataset.question);
    }
    function key(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !["j","k"].includes(event.key) || document.querySelector("dialog[open], [role=dialog]") ||
        (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable]"))) return;
      const list = cards();
      const next = list[list.findIndex(el => el.dataset.question === current?.id) + (event.key === "j" ? 1 : -1)];
      if (next) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "start" });
      }
    }
    window.addEventListener("scroll", followScroll, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("scroll", followScroll);
      window.removeEventListener("keydown", key);
    };
  }, [current?.id, publicView]);

  function runFillMissing() {
    if (!quizRecordId) return;
    void api
      .fillMissing(quizRecordId, consentId ?? "")
      .then((result) => {
        if (onFill) return onFill(result.job_id);
        setGenerationJobId(result.job_id);
        goto(5);
      })
      .catch((error: unknown) =>
        push({
          tone: "danger",
          message: error instanceof ApiError ? error.message : "继续补题失败",
        }),
      );
  }

  function handleFillMissingClick() {
    if (dirtyIdsRef.current.size > 0) {
      setPendingDiscard({
        description: "当前审校页面还有未保存的题目修改，继续补题将离开当前页面并丢失这些修改。确认继续吗？",
        confirmLabel: "放弃修改并继续补题",
        action: () => {
          dirtyIdsRef.current.clear();
          onDirtyChange?.(false);
          setDiscardEpoch((n) => n + 1);
          runFillMissing();
        },
      });
      return;
    }
    runFillMissing();
  }

  function handleFilterChange(nextFilter: "all" | "pending" | "approved" | "issues" | "missing") {
    if (nextFilter === filter) return;
    if (dirtyIdsRef.current.size > 0) {
      setPendingDiscard({
        description: "当前审校页面还有未保存的题目修改，切换筛选将收起或卸载正在编辑的题卡并丢失这些修改。确认切换吗？",
        confirmLabel: "放弃修改并切换",
        action: () => {
          dirtyIdsRef.current.clear();
          onDirtyChange?.(false);
          setDiscardEpoch((n) => n + 1);
          setFilter(nextFilter);
        },
      });
      return;
    }
    setFilter(nextFilter);
  }

  async function bulkApprove() {
    if (!quizRecordId || !passed.length) return;
    setBulkBusy(true);
    try {
      await api.bulkReview(
        quizRecordId,
        passed.map((q) => q.id),
      );
      setConfirmBulkOpen(false);
      await refreshQuiz(quizRecordId);
      push({ tone: "success", message: "批量通过完成" });
    } catch (error) {
      push({
        tone: "danger",
        message: error instanceof ApiError ? `${error.message}(${error.action})` : "批量通过失败",
      });
    } finally {
      setBulkBusy(false);
    }
  }

  const reviewPercent = progress && progress.target > 0
    ? Math.min(100, (progress.approved / progress.target) * 100)
    : 0;

  return (
    <section className="space-y-6" aria-labelledby="review-title">
      {publicView ? <div className="line review-summary">
        <h2 id="review-title">人工复核</h2>
        <span>已通过 {progress?.approved} / {progress?.target} · 待复核 {progress?.unreviewed} · 缺失 {progress?.missing}</span>
        {regenJob && <Button variant="secondary" onClick={() => void api.cancelJob(regenJob.id)}>取消重生成</Button>}
        <Button
          disabled={!progress?.export_ready || Boolean(activeId)}
          onClick={() => {
            if (onNavigate) onNavigate("export/" + quizRecordId);
            else location.hash = "/export/" + quizRecordId;
          }}
        >下一步:导出</Button>
      </div> : <>
      <PageHeader
        step={7}
        kicker="人工复核"
        title="人工复核"
        description="逐题核对题干、选项、答案与解析。通过全部题目并补齐缺失槽位后，才能导出题目版与答案版。"
      />

      {progress && (
        <Card className="reveal" style={{ ["--i" as string]: 1 }}>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
            <div className="flex items-center gap-4">
              <div className="stamp size-[4.5rem] shrink-0">
                <span className="font-[family-name:var(--font-display)] text-2xl font-medium leading-none text-[var(--color-accent)]">
                  {progress.approved}
                </span>
                <span className="mt-1 font-[family-name:var(--font-outlier)] text-[9px] text-[var(--color-muted)]">/ {progress.target}</span>
              </div>
              <div>
                <p className="flex items-center gap-2 font-[family-name:var(--font-display)] text-lg font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
                  目标 {progress.target} 题
                  {progress.export_ready && <Badge tone="success">可导出</Badge>}
                </p>
                <p className="mt-1.5 text-[length:var(--text-xs)] text-[var(--color-muted)]">
                  已通过复核 {progress.approved} · 待复核 {progress.unreviewed} · 缺失 {progress.missing}
                </p>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--color-muted)]">
                <span>复核完成度</span>
                <span className="font-[family-name:var(--font-outlier)] text-[var(--color-neutral)]">
                  {Math.round(reviewPercent)}%
                </span>
              </div>
              <div className="mt-2">
                <Progress value={reviewPercent} label="复核完成度" />
              </div>
            </div>
          </div>
        </Card>
      )}

      </>}
      {!publicView && quiz?.frozen_points && (
        <details
          className="group reveal rounded-[var(--radius-md)] border border-[var(--color-rule)] bg-[var(--color-paper-2)]"
          style={{ ["--i" as string]: 2 }}
        >
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-[length:var(--text-sm)] text-[var(--color-neutral)]">
            <Icon name="layers" size={15} className="text-[var(--color-muted)]" />
            试卷考点池
            <span className="ml-auto font-[family-name:var(--font-outlier)] text-[11px] text-[var(--color-muted)]">
              {quiz.frozen_points.filter((p) => !p.used).length} 个未使用
            </span>
            <Icon
              name="chevronDown"
              size={14}
              className="text-[var(--color-muted)] transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="grid gap-2 border-t border-[var(--color-rule)] px-4 py-3 sm:grid-cols-2">
            {quiz.frozen_points.map((point) => (
              <li key={point.id} className="flex items-start gap-2 text-[length:var(--text-xs)] leading-5">
                <Icon
                  name={point.used ? "circleCheck" : "circle"}
                  size={13}
                  className={"mt-1 shrink-0 " + (point.used ? "text-[var(--color-success)]" : "text-[var(--color-muted)]")}
                />
                <span className={point.used ? "text-[var(--color-neutral)]" : "text-[var(--color-muted)]"}>
                  {point.content}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {progress && progress.missing > 0 && quizRecordId && (
        <Notice
          tone="warning"
          className="reveal"
          action={
            <Button
              variant="secondary"
              disabled={!isAuthorized || Boolean(activeId)}
              onClick={handleFillMissingClick}
            >
              继续补题
            </Button>
          }
        >
          ▲ 还有 {progress.missing} 个槽位缺失，导出门槛未满足。
        </Notice>
      )}

      <div className="review-tools sticky top-[118px] z-20 border-y border-[var(--color-rule-strong)] bg-[color:var(--color-paper)]/95 p-2.5 backdrop-blur-md lg:top-[84px]">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="题目状态筛选"
            value={filter}
            onChange={handleFilterChange}
            options={[
              { value: "all", label: "全部", count: questions.length },
              { value: "pending", label: "待复核", count: questions.filter(pending).length },
              { value: "approved", label: "已通过", count: questions.filter((q) => q.review_state === "approved").length },
              { value: "issues", label: "有问题", count: questions.filter((q) => q.validation_state === "failed" || q.review_state === "rejected").length },
              { value: "missing", label: "缺失", count: questions.filter(missing).length },
            ]}
          />
          {passed.length > 0 && (
            <Button className="ml-auto" disabled={Boolean(activeId)} loading={bulkBusy} onClick={() => setConfirmBulkOpen(true)}>
              <Icon name="check" size={15} />
              批量通过待复核
            </Button>
          )}
        </div>
      </div>

      <div className={publicView ? "review-spread" : "contents"}>
      <ul className="space-y-4" aria-label="题目列表">
        {visibleQuestions.map((question, index) => (
          <li key={question.id} data-question={publicView ? question.id : undefined}
            tabIndex={publicView ? -1 : undefined} aria-current={publicView && current?.id === question.id ? "true" : undefined}
            onFocus={() => setFocused(question.id)} onClick={() => setFocused(question.id)}
            className={publicView ? "question" : "reveal"} style={{ ["--i" as string]: Math.min(index, 8) }}>
            <QuestionCard
              publicView={publicView}
              activeId={activeId}
              regenerate={regenerate}
              question={question}
              frozenPoints={quiz?.frozen_points ?? []}
              authorized={isAuthorized}
              onDirtyChange={handleDirtyChange}
              discardEpoch={discardEpoch}
            />
          </li>
        ))}
      </ul>
      {publicView && current && <SourcePanel question={current} />}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDiscard)}
        title="有未保存的编辑"
        tone="warning"
        confirmLabel={pendingDiscard?.confirmLabel ?? "放弃修改并继续"}
        cancelLabel="留在当前页"
        onCancel={() => setPendingDiscard(null)}
        onConfirm={() => {
          const action = pendingDiscard?.action;
          setPendingDiscard(null);
          action?.();
        }}
        description={pendingDiscard?.description}
      />

      <ConfirmDialog
        open={confirmBulkOpen}
        title="确认批量通过复核"
        tone="default"
        confirmLabel="确认通过"
        cancelLabel="取消"
        loading={bulkBusy}
        onConfirm={() => void bulkApprove()}
        onCancel={() => setConfirmBulkOpen(false)}
        description={
          <p>
            即将一次通过 {passed.length} 道已通过程序校验的待复核题目。通过后仍可随时返回编辑或驳回，确认继续吗？
          </p>
        }
      />

      {questions.length === 0 && (
        <EmptyState
          icon="clipboardCheck"
          title="还没有生成题目"
          description="完成生成后，题目会出现在这里等待复核。"
        />
      )}

      {questions.length > 0 && visibleQuestions.length === 0 && (
        <EmptyState
          icon="search"
          title="当前筛选下没有题目"
          description="切换状态筛选查看其他题目，或返回全部列表。"
          action={
            <Button variant="secondary" onClick={() => setFilter("all")}>查看全部题目</Button>
          }
        />
      )}

      {!publicView && <div className="sticky bottom-0 z-20 flex flex-row items-stretch gap-2 border-t border-[var(--color-rule-strong)] bg-[var(--color-paper)] py-2.5 shadow-[0_-16px_28px_-28px_rgb(27_23_17_/_0.4)] sm:items-center sm:justify-between sm:gap-3 sm:py-3">
        <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => goto(5)}>上一步</Button>
        <Button className="flex-1 sm:flex-none" disabled={!progress?.export_ready || Boolean(activeId)} onClick={() => goto(7)}>
          下一步:导出
          <Icon name="arrowRight" size={16} />
        </Button>
      </div>}
    </section>
  );
}
