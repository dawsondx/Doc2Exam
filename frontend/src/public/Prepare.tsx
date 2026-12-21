import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import * as api from "../api/endpoints";
import { Button } from "../components/ui/button";
import { ConfirmDialog, formatImpactCounts } from "../components/ui/dialog";
import { Icon } from "../components/ui/icons";
import { Progress } from "../components/ui/primitives";
import { isPublicMockAi } from "../demo/mode";
import { useWorkflow } from "../store";
import type { DocumentDto, EstimateDto, JobDto, KnowledgePointDto } from "../types/api";
import { DEFAULT_CONFIG, PUBLIC_LIMITS, totalQuestions, type QuestionConfig } from "./model";
import { planScope } from "./scope";
import { MaterialScope } from "./MaterialScope";
import { SAMPLE_DOC_NAME, createSampleDocumentFile } from "./sampleDoc";
import { coverage, labels, types } from "./selection";
import { DEMO_ENTRY_HREF, PRODUCTION_ENTRY_HREF, getPublicStorageKeys } from "./storageKeys";
import { blank, describeRange, draftLabel, navigate, problem, sameDraft, switchDraft, type Draft, type Selection } from "./workflow";

interface Shared {
  documents: DocumentDto[];
  draft: Draft;
  authorized: boolean;
  configure: () => void;
}

function valid(config: QuestionConfig) {
  return types.every(t => Number.isInteger(config[t]) && config[t] >= 0 && config[t] <= PUBLIC_LIMITS.maxPerType)
    && totalQuestions(config) > 0 && totalQuestions(config) <= PUBLIC_LIMITS.maxQuestions;
}

function Counts({ config, change }: { config: QuestionConfig; change: (value: QuestionConfig) => void }) {
  return <>
    <div className="line"><h2>题型与数量</h2><strong>共 {totalQuestions(config)} 题</strong></div>
    <div className="counts">{types.map(t =>
      <label key={t}>{labels[t]}<input type="number" min="0" max={PUBLIC_LIMITS.maxPerType}
        aria-label={labels[t] + "数量"} value={config[t] || ""}
        placeholder="0" onChange={e => change({ ...config, [t]: Number(e.target.value) })} /></label>)}</div>
    {!valid(config) && <p className="warning" role="alert">每类请输入 0–15 的整数，合计 1–30 题。</p>}
  </>;
}

export function Prepare({ draft, setDraft, documents, refreshDocuments, configure, authorized }:
  Shared & { setDraft: Dispatch<SetStateAction<Draft>>; refreshDocuments: () => Promise<void> }) {
  const { consentId, profiles } = useWorkflow();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState<EstimateDto>();
  const [remove, setRemove] = useState<{ doc: DocumentDto; impact: Awaited<ReturnType<typeof api.documentDeletionImpact>> }>();
  const { config, ids, manual } = draft;
  const chosen = useMemo(() => ids.flatMap(id => documents.filter(d => d.id === id && d.parse_status === "ready")), [ids, documents]);
  const selected = chosen.map(doc => doc.id);
  const ordered = [...chosen, ...documents.filter(doc => !selected.includes(doc.id))];
  const plan = useMemo(() => planScope(chosen.map(doc => ({ id: doc.id, blocks: doc.material ?? [] })), draft.ranges),
    [chosen, draft.ranges]);
  const limited = plan.full || chosen.some(doc => doc.truncated)
    || plan.rows.some((row, i) => row.from > 1 || row.to < chosen[i].block_count);
  const [estimateError, setEstimateError] = useState("");
  const parsing = documents.some(d => ["pending","running"].includes(d.parse_status));
  useEffect(() => {
    if (!parsing) return;
    const timer = window.setInterval(() => void refreshDocuments().catch(e => setError(problem(e))), 400);
    return () => clearInterval(timer);
  }, [parsing, refreshDocuments]);
  useEffect(() => {
    let alive = true;
    void api.estimate({ document_ids: plan.blocked ? [] : Object.keys(plan.ranges), ranges: plan.ranges, question_config: config })
      .then(result => {
        if (alive) { setEstimate(result); setEstimateError(""); }
      }).catch(e => {
        if (alive) { setEstimate(undefined); setEstimateError(problem(e)); }
      });
    return () => { alive = false; };
  }, [plan, config]);

  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  function upload(files: File[]) {
    if (!files.length) return;
    void run(async () => {
      const result = await api.uploadDocuments(files);
      setDraft(d => ({ ...d, ids: [...d.ids, ...result.items.map(i => i.document.id)] }));
      await refreshDocuments();
    });
  }
  function loadSample() {
    const existing = documents.find(doc => doc.original_name === SAMPLE_DOC_NAME && doc.parse_status === "ready");
    if (existing) {
      setDraft(d => (d.ids.includes(existing.id) ? d : { ...d, ids: [...d.ids, existing.id] }));
      return;
    }
    void run(async () => {
      const file = await createSampleDocumentFile();
      const result = await api.uploadDocuments([file]);
      setDraft(d => ({ ...d, ids: [...d.ids, ...result.items.map(i => i.document.id)] }));
      await refreshDocuments();
    });
  }
  function start() {
    if (!authorized) return configure();
    void run(async () => {
      const result = await api.createExtractionJob({
        document_ids: selected, ranges: plan.ranges, question_config: config, consent_id: consentId,
        target_question_count: totalQuestions(config), auto_generate: !manual,
      });
      navigate("task/" + result.job_id);
    });
  }
  return <div className="prepare-body">
    <h1>准备出卷</h1>
    {isPublicMockAi ? <div className="mode-banner is-demo" role="status">
      <p>当前为<strong>免 Key 模拟体验版</strong>：内置模拟出题，无需 API Key，体验数据与正式版独立隔离。</p>
      <a href={PRODUCTION_ENTRY_HREF}>使用自带 Key 正式版<Icon name="arrowRight" size={14} /></a>
    </div> : !authorized && <div className="mode-banner">
      <p><strong>第一次来？先免 Key 体验完整流程</strong><small>内置示例文档与模拟出题，无需填写 API Key，数据与正式版独立隔离；也可直接配置 Key 真实使用。</small></p>
      <a href={DEMO_ENTRY_HREF}>先免 Key 体验完整流程<Icon name="arrowRight" size={14} /></a>
    </div>}
    <div className="paper">
      {[draft.saved, draft.older].map((item, i) => item && <div className="line mb-4" key={i}>
        <small id={"draft-" + i} className="min-w-40 flex-1">{draftLabel(item, documents)}</small>
        <Button variant="secondary" aria-describedby={"draft-" + i} disabled={busy}
          onClick={() => setDraft(switchDraft(draft, item, documents, true).next)}>
          切换到此草稿
        </Button>
      </div>)}
      <div className="line"><h2 id="materials" tabIndex={-1}>出题材料</h2><small>已选 {selected.length} 份</small></div>
      <input ref={input} type="file" hidden multiple accept=".pdf,.docx" onChange={e => {
        upload(Array.from(e.target.files ?? [])); e.target.value = "";
      }} />
      <button className="drop" disabled={busy} onClick={() => input.current?.click()}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(Array.from(e.dataTransfer.files)); }}>
        <Icon name="upload" size={23} /><b>选择文档或拖到这里</b>
        <small>文字版 PDF / DOCX · 每次最多 3 份 · 单份 15 MB</small>
      </button>
      {isPublicMockAi && <div className="sample-bar">
        <small>没有现成文档？一键载入内置示例（{SAMPLE_DOC_NAME}），直接体验出题、审校与导出双 Word。</small>
        <Button variant="secondary" disabled={busy || parsing} onClick={loadSample}>
          <Icon name="book" size={15} />载入内置示例文档
        </Button>
      </div>}
      {plan.full && <p className="scope-note">每次最多抽取 24,000 字符，只取完整文本块。{chosen.length > 1
        ? "按下方顺序抽取。可缩小前一份范围，或让后面的材料优先。"
        : "可调整起始块，改用后面的内容。"}</p>}
      {ordered.map((doc, index) => <div key={doc.id} className="doc-row">
        <div className="line">
          <label><input type="checkbox" aria-label={doc.original_name + " 用于出题"}
            checked={selected.includes(doc.id)} disabled={doc.parse_status !== "ready" || busy}
            onChange={e => {
              const checked = e.target.checked;
              setDraft(d => ({ ...d, ids: checked ? [...d.ids, doc.id] : d.ids.filter(x => x !== doc.id) }));
            }} />
            {doc.original_name}</label>
          <Button variant="ghost" aria-label={"删除文档 " + doc.original_name} disabled={busy || parsing}
            onClick={() => void run(async () => setRemove({ doc, impact: await api.documentDeletionImpact(doc.id) }))}>
            <Icon name="trash" size={15} /></Button>
        </div>
        {doc.parse_status === "ready" ? <MaterialScope doc={doc} row={plan.rows[index]} busy={busy}
          change={range => setDraft(d => ({ ...d, ranges: { ...d.ranges, [doc.id]: range } }))}
          promote={plan.full && index > 0 && index < chosen.length ? () => {
            setDraft(d => ({ ...d, ids: [doc.id, ...d.ids.filter(id => id !== doc.id)] }));
            document.getElementById("materials")?.focus();
          } : undefined} /> : <small role="status">{doc.parse_error || "正在解析…"}</small>}
      </div>)}
      <div className="rule" />
      <Counts config={config} change={value => setDraft(d => ({ ...d, config: value }))} />
      <label className="manual"><input type="checkbox" checked={manual}
        onChange={e => { const manual = e.target.checked; setDraft(d => ({ ...d, manual })); }} />先审考点
        <small>{manual ? "勾选考点后再生成" : "默认自动优选考点，生成后逐题审校"}</small></label>
      {(error || estimateError) && <p role="alert" className="warning">{error || estimateError}</p>}
      <div className="launch">
        <div aria-live="polite">{!selected.length ? <p>请至少勾选 1 份文档</p> :
          plan.blocked ? <p className="scope-alert">有材料未纳入，请调整范围或取消勾选。</p> :
          <><p className={limited ? "scope-alert" : ""}>{limited ? "仅用部分内容" : "本次抽取"} · {selected.length} 份 · {plan.total.toLocaleString("zh-CN")} 字符</p>
          {estimate && valid(config) && <small>预计输入 {estimate.estimated_input_tokens} tokens（抽取 {estimate.extraction_input_tokens}，生成约 {estimate.generation_input_tokens}）<br />
            生成输入按每题 {PUBLIC_LIMITS.estimatedGenerationInputPerQuestion} tokens 粗估，随原文而变。<br />
            输出约 {estimate.estimated_output_tokens} tokens。均不含重试与修复。<br /></small>}</>}
          <small>{authorized ? (isPublicMockAi ? "本地模拟 · 不产生费用" : profiles[0]?.model + " · 已授权") : (isPublicMockAi ? "本地模拟 · 无需 API Key，点右侧确认后即可开始。" : "先配置 AI 并确认发送范围，已填内容会保留。")}</small>
        </div>
        <Button loading={busy} disabled={authorized && (!selected.length || plan.blocked || !!estimateError || parsing || !valid(config))} onClick={start}>
          {!authorized ? "配置 AI 服务" : manual ? "抽取考点" : "一键出卷"}<Icon name="arrowRight" size={16} />
        </Button>
      </div>
    </div>
    <p className="footnote">在此浏览器解析和保存，每次最多抽取 24,000 字符。{isPublicMockAi ? "免 Key 模拟体验版仅使用本地模拟数据，与正式版数据完全隔离。" : "任务文本直发所选服务商，费用由你的账户结算。"}</p>
    <ConfirmDialog open={!!remove} title={remove?.impact.can_delete ? "删除文档" : "文档仍有引用"}
      description={remove && <p>{remove.doc.original_name} · {remove.impact.message} {formatImpactCounts(remove.impact.counts)}</p>}
      showConfirm={remove?.impact.can_delete} confirmLabel="确认删除" loading={busy}
      onCancel={() => setRemove(undefined)} onConfirm={() => run(async () => {
        if (!remove?.impact.deletion_token) return;
        setRemove(undefined);
        await api.deleteDocument(remove.doc.id, remove.impact.deletion_token);
        setDraft(d => ({ ...d, ids: d.ids.filter(i => i !== remove.doc.id) }));
        await refreshDocuments();
      })} />
  </div>;
}

export function Task({ id, documents, draft, openDraft, authorized, configure }: Shared & { id: string; openDraft: (target: Selection) => void }) {
  const { consentId } = useWorkflow();
  const [job, setJob] = useState<JobDto>();
  const [points, setPoints] = useState<KnowledgePointDto[]>([]);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer: number;
    async function poll() {
      try {
        const current = await api.getJob(id);
        if (!alive) return;
        if (current.generation_id) return navigate("task/" + current.generation_id, true);
        if (current.status === "completed" && current.quiz_record_id) return navigate("review/" + current.quiz_record_id, true);
        if (current.status === "completed") {
          const result = await api.listPoints(id);
          if (!alive) return;
          setPoints(result.items);
          setConfig(current.question_config ?? DEFAULT_CONFIG);
          try {
            const edited = JSON.parse(sessionStorage.getItem(getPublicStorageKeys().pointCountsPrefix + id) ?? "null");
            if (edited && valid(edited)) setConfig(edited);
          } catch { /* 按原任务快照恢复 */ }
        }
        setJob(current);
        if (["queued","running"].includes(current.status)) timer = window.setTimeout(poll, 350);
      } catch (e) { if (alive) setError(problem(e)); }
    }
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [id, epoch]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  function select(ids: string[], value: boolean) {
    void run(async () => {
      await api.bulkSelectPoints(ids, value);
      setPoints((await api.listPoints(id)).items);
    });
  }
  const active = job && ["running","queued"].includes(job.status);
  const selected = points.filter(p => p.selected);
  const { gap, missing } = coverage(valid(config) ? config : DEFAULT_CONFIG, selected);
  const visible = points.filter(p => !filter || p.document_id === filter || p.category === filter);
  const name = (id: string) => documents.find(d => d.id === id)?.original_name;
  const original: Draft = {
    ids: job?.scope_error ? [] : job?.document_ids ?? [],
    ranges: job?.ranges ?? {},
    manual: job?.auto_generate === false,
    config: job?.status === "completed" ? config : job?.question_config ?? DEFAULT_CONFIG,
  };
  const otherDraft = !sameDraft(draft, blank, documents) && !sameDraft(draft, original, documents);
  const back = () => job ? openDraft(original) : navigate("prepare");
  const returnButtons = <>
    <Button variant="secondary" onClick={back}>{job?.scope_error ? "返回准备重新选材" : otherDraft ? "按原材料调整" : "返回准备"}</Button>
    {otherDraft && <Button variant="ghost" onClick={() => navigate("prepare")}>回到当前草稿</Button>}
  </>;
  const operation = job?.mode === "regenerate" ? "单题重新生成" : job?.mode === "fill" ? "补题" : "生成题目";
  return <div className="prepare-body">
    <h1>{job?.status === "completed" ? "选择考点" : job?.quiz_record_id ? operation : "抽取考点"}</h1>
    <div className="paper">
      {error && <p className="warning" role="alert">{error}</p>}
      {job?.scope_error && <p className="warning" role="alert">{job.scope_error} 已有试卷和导出仍保留。</p>}
      {job?.document_ids && <div className="task-material">{job.document_ids.map(i => {
        const range = job.ranges?.[i];
        return <p key={i}>{name(i)}{describeRange(range)}
          {job.status === "completed" && " · " + points.filter(p => p.document_id === i).length + " 个考点"}</p>;
      })}</div>}
      {job?.status !== "completed" ? <>
        {job && <div role="status">
          <h2>{job.status === "interrupted" ? "任务已中断" : job.stage}</h2>
          <p>{job.error?.message}</p>
          {job.status === "interrupted" && !job.scope_error && <p>继续后仅处理未完成部分。请使用原服务和模型。</p>}
          <p className="my-3">已处理 {job.current} / {job.total}{job.failed_count ? " · 失败 " + job.failed_count : ""}</p>
          <Progress value={100 * job.current / Math.max(1, job.total)} label="任务进度" />
        </div>}
        <div className="line mt-5">
          {(!active || error) && returnButtons}
          {(active || job?.status === "interrupted") &&
            <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
              await api.cancelJob(id); setEpoch(n => n+1);
            })}>取消任务</Button>}
          {job?.status === "interrupted" ? !job.scope_error && <Button loading={busy} onClick={() => {
            if (!authorized) return configure();
            void run(async () => { await api.resumeJob(id, consentId ?? undefined); setEpoch(n => n+1); });
          }}>{authorized ? "继续任务" : "配置 AI 服务"}</Button> :
            !active && job?.quiz_record_id && <Button onClick={() => navigate("review/" + job.quiz_record_id)}>查看试卷并补题</Button>}
        </div>
      </> : <>
        <Counts config={config} change={value => {
          setConfig(value);
          try { sessionStorage.setItem(getPublicStorageKeys().pointCountsPrefix + id, JSON.stringify(value)); } catch { /* 内存草稿仍可用 */ }
        }} />
        <div className="line">
          <strong>已选 {selected.length} / {points.length} 个考点</strong>
          <select aria-label="筛选考点" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">全部文档与分类</option>
            {job.document_ids?.map(i => <option key={i} value={i}>{name(i)}</option>)}
            {[...new Set(points.map(p => p.category))].map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
        {valid(config) && gap > 0 && <div className="warning" role="alert">
          按当前题型还差 {gap} 个考点（{types.filter(t => missing[t]).map(t => labels[t] + " " + missing[t]).join("、")}）。
          请增选考点、直接减少题数，无需重新抽取。也可返回准备页补充材料。
        </div>}
        <small>{types.map(t => labels[t] + "可用 " + selected.filter(p => p.eligible_types.includes(t)).length).join(" · ")}</small>
        <div className="line my-3">
          <Button variant="secondary" disabled={busy} onClick={() => select(visible.map(p => p.id),true)}>全选当前筛选</Button>
          <Button variant="ghost" disabled={busy} onClick={() => select(visible.map(p => p.id),false)}>清空当前筛选</Button>
        </div>
        {visible.map(p => <div className="point" key={p.id}>
          <label><input type="checkbox" checked={p.selected} disabled={busy} onChange={e => select([p.id],e.target.checked)} />{p.content}</label>
          <small>{p.category} · {({remember:"记忆",understand:"理解",apply:"应用",analyze:"分析"} as Record<string,string>)[p.bloom_level]} · {types.filter(t => p.eligible_types.includes(t)).map(t => labels[t]).join(" / ")}</small>
          <details><summary>{name(p.document_id)} · {p.locator_label} · 对照原文</summary>{p.source_text}</details>
        </div>)}
        <div className="launch">
          {returnButtons}
          <Button loading={busy} disabled={!!job.scope_error || !!gap || !valid(config)} onClick={() => {
            if (!authorized) return configure();
            void run(async () => {
              const result = await api.createGenerationJob({ extraction_job_id: id, document_ids: job.document_ids,
                selected_point_ids: selected.map(p => p.id), consent_id: consentId, question_config: config });
              navigate("task/" + result.job_id, true);
            });
          }}>{authorized ? "生成 " + totalQuestions(config) + " 题" : "配置 AI 服务"}</Button>
        </div>
      </>}
    </div>
  </div>;
}
