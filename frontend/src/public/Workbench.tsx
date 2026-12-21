import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api/endpoints";
import seal from "../assets/brand-ti-seal.svg";
import { Button } from "../components/ui/button";
import { ConfirmDialog } from "../components/ui/dialog";
import { Icon } from "../components/ui/icons";
import { isPublicMockAi } from "../demo/mode";
import { quizRecordDisplayTitle } from "../pages/ExportPage";
import { PublicProfilePage } from "../pages/ProfilePage";
import { ReviewPage } from "../pages/ReviewPage";
import { useWorkflow } from "../store";
import type { DocumentDto, JobDto, QuizRecordDto } from "../types/api";
import { PUBLIC_PROFILE_ID } from "./model";
import { Prepare, Task } from "./Prepare";
import { Publish } from "./Publish";
import { DEMO_ENTRY_HREF, PRODUCTION_ENTRY_HREF, getPublicStorageKeys } from "./storageKeys";
import { getPersistError, retryPersist, subscribePersistError, type PersistErrorInfo } from "./store";
import { describeRange, blank, draftLabel, navigate, problem, readDraft, readRoute, switchDraft, type Draft, type Selection } from "./workflow";
import "./workbench.css";

function Settings({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="ai-sheet" ref={dialog} onCancel={close} aria-label="AI 配置">
    <div className="line sheet-head"><h2>AI 配置</h2>
      <Button variant="ghost" aria-label="关闭配置" onClick={close}><Icon name="x" /></Button>
    </div>
    <PublicProfilePage close={close} />
  </dialog>;
}

export function Workbench() {
  const { quiz, refreshQuiz, setQuizRecordId, profiles, refreshProfiles, consentId, setConsentId } = useWorkflow();
  const [route, setRoute] = useState(readRoute);
  const [draft, setDraft] = useState(readDraft);
  const [pending, setPending] = useState<ReturnType<typeof switchDraft>>();
  const [storageError, setStorageError] = useState<"failed" | "retryFailed">();
  const [persistError, setPersistError] = useState<PersistErrorInfo | null>(() => getPersistError());
  const [persistRetryFailed, setPersistRetryFailed] = useState(false);
  const [reviewDirty, setReviewDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const reviewDirtyRef = useRef(false);
  const pageRef = useRef(route.page);
  const lastConfirmedHashRef = useRef(window.location.hash);
  const restoringHashRef = useRef<string | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [history, setHistory] = useState<QuizRecordDto[]>([]);
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [settings, setSettings] = useState(false);
  const [library, setLibrary] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const { page, id } = route;
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  const handleReviewDirtyChange = useCallback((dirty: boolean) => {
    reviewDirtyRef.current = dirty;
    setReviewDirty(dirty);
  }, []);
  const paper = (page === "review" || page === "export") && quiz?.id === id ? quiz : null;
  const configure = () => setSettings(true);
  const authorized = !!consentId && !!profiles[0]?.compatible && !profiles[0]?.probe_error;
  const refreshDocuments = useCallback(async () => setDocuments((await api.listDocuments()).items), []);
  const refreshList = useCallback(async () => {
    const [records, tasks] = await Promise.all([api.listQuizRecords(), api.listJobs()]);
    setHistory(records.items);
    setJobs(tasks.items);
  }, []);
  const saveDraft = useCallback((retry = false) => {
    try {
      sessionStorage.setItem(getPublicStorageKeys().draft, JSON.stringify(draft));
      setStorageError(undefined);
    } catch {
      setStorageError(previous => retry ? "retryFailed" : previous ?? "failed");
    }
  }, [draft]);
  useEffect(() => { saveDraft(); }, [saveDraft]);
  useEffect(() => subscribePersistError((next) => {
    setPersistError(next);
    if (!next) setPersistRetryFailed(false);
  }), []);
  const handleRetryPersist = useCallback(async () => {
    const ok = await retryPersist();
    setPersistRetryFailed(!ok);
  }, []);
  useEffect(() => {
    function change() {
      const nextHash = window.location.hash;
      if (restoringHashRef.current !== null && nextHash === restoringHashRef.current) {
        restoringHashRef.current = null;
        return;
      }
      restoringHashRef.current = null;
      if (nextHash === lastConfirmedHashRef.current) return;
      if (pageRef.current === "review" && reviewDirtyRef.current) {
        const prevHash = lastConfirmedHashRef.current;
        restoringHashRef.current = prevHash;
        if (window.location.hash !== prevHash) {
          window.location.hash = prevHash;
        } else {
          restoringHashRef.current = null;
        }
        setPendingLeave(() => () => {
          restoringHashRef.current = null;
          reviewDirtyRef.current = false;
          setReviewDirty(false);
          const targetHash = nextHash || "#/prepare";
          if (window.location.hash !== targetHash) {
            window.location.hash = targetHash;
          } else {
            lastConfirmedHashRef.current = targetHash;
            const nextRoute = readRoute();
            pageRef.current = nextRoute.page;
            setRoute(nextRoute);
            setLoaded(false);
          }
        });
        return;
      }
      lastConfirmedHashRef.current = nextHash;
      const nextRoute = readRoute();
      pageRef.current = nextRoute.page;
      setRoute(nextRoute);
      setLibrary(false);
      setPending(undefined);
      setPendingLeave(null);
      reviewDirtyRef.current = false;
      setReviewDirty(false);
      setSettings(false);
      setLoaded(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    let alive = true;
    setError("");
    async function load() {
      await Promise.all([refreshDocuments(), refreshProfiles(), refreshList()]);
      const status = await api.consentStatus(PUBLIC_PROFILE_ID);
      if (!alive) return;
      setConsentId(status.consent?.id ?? null);
      if (page === "review" || page === "export") {
        const active = (await api.listJobs()).items.find(j => j.quiz_record_id === id &&
          ["running", "queued", "interrupted"].includes(j.status));
        if (!alive) return;
        if (active) return navigate("task/" + active.id, true);
        setQuizRecordId(id);
        await refreshQuiz(id);
      }
      if (alive) setLoaded(true);
    }
    void load().catch(e => { if (alive) setError(problem(e)); });
    return () => { alive = false; };
  }, [page, id, refreshDocuments, refreshList, refreshProfiles, refreshQuiz, setConsentId, setQuizRecordId]);

  // 离开任务页后，完成的任务仍应进入历史，不在后台触发导航。
  useEffect(() => {
    if (page === "task" || !jobs.some(j => ["queued", "running"].includes(j.status))) return;
    const timer = window.setTimeout(() => void refreshList().catch(e => setError(problem(e))), 1200);
    return () => window.clearTimeout(timer);
  }, [jobs, page, refreshList]);

  const open = (path: string) => {
    setLibrary(false);
    navigate(path);
  };
  const guardNavigation = useCallback((action: () => void) => {
    if (page === "review" && reviewDirty) {
      setPendingLeave(() => action);
      return;
    }
    action();
  }, [page, reviewDirty]);
  function prepare(next: Draft) {
    setPending(undefined);
    setDraft(next);
    open("prepare");
    window.scrollTo(0,0);
  }
  function openDraft(target: Selection) {
    const change = switchDraft(draft, target, documents);
    if (change.discarded) setPending(change);
    else prepare(change.next);
  }
  const recent = jobs.filter(j => ["queued","running","interrupted"].includes(j.status) ||
    (j.job_type === "extraction" && j.status === "completed" && !j.generation_id && j.question_config));
  const current = page === "review" ? 1 : page === "export" ? 2 : 0;
  const links = ["prepare", "review/" + id, "export/" + id];
  return <div className="atelier">
    <header className="desk-header">
      <div className="brand"><img src={seal} alt="" width="36" height="36" />题印</div>
      <button className="mobile-tools" onClick={() => setLibrary(!library)} aria-expanded={library}>文档与历史</button>
      <nav aria-label="出卷流程">{["准备出卷","审校","导出"].map((title,i) =>
        <button key={title} aria-current={i === current ? "step" : undefined} disabled={i > 0 && !paper}
          onClick={() => { if (i !== current) guardNavigation(() => open(links[i])); }}><span>0{i+1}</span>{title}</button>)}</nav>
      <div className="mode-actions">
        {isPublicMockAi ? <>
          <span className="mode-badge is-demo" title="内置模拟出题，无需 API Key，数据与正式版独立隔离">免 Key 模拟体验版</span>
          <a className="mode-switch mode-switch-primary" href={PRODUCTION_ENTRY_HREF}>使用自带 Key 正式版<Icon name="arrowRight" size={14} /></a>
        </> : <a className="mode-switch" href={DEMO_ENTRY_HREF}>免 Key 模拟体验<Icon name="arrowRight" size={14} /></a>}
      </div>
      <button className="ai-link" onClick={configure} aria-label="AI 配置">
        <Icon name="sliders" size={17} />AI 配置{authorized && <Icon name="circleCheck" size={15} />}</button>
    </header>
    <aside className={"shelf" + (library ? " opened" : "")} aria-label="资料与试卷">
      <Button variant="secondary" onClick={() => guardNavigation(() => openDraft(blank))}>
        <Icon name="plus" size={16} />新建试卷</Button>
      {recent.length > 0 && <><h3>进行中</h3>{recent.map(job =>
        <button className="shelf-item" key={job.id} onClick={() => guardNavigation(() => open("task/" + job.id))}>
          {job.status === "completed" ? "选择考点" : job.status === "interrupted" ? "任务中断" : job.stage}
          <small>{job.document_ids?.map(i => {
            const range = job.ranges?.[i];
            return (documents.find(d => d.id === i)?.original_name ?? "") +
              describeRange(range);
          }).join("、") || history.find(q => q.id === job.quiz_record_id)?.documents?.[0]}</small>
        </button>)}</>}
      <h3>文档 <span>{documents.length}</span></h3>
      {documents.map(doc => <button className="shelf-item" key={doc.id} onClick={() => guardNavigation(() => {
        if (doc.parse_status === "ready") {
          openDraft({ ids: [doc.id], ranges: {}, config: draft.config, manual: draft.manual });
        } else {
          open("prepare");
        }
      })}><span><Icon name="file" size={15} />{doc.original_name}</span></button>)}
      <h3>历史试卷 <span>{history.length}</span></h3>
      <ul aria-label="历史试卷列表">{history.map(record => record.id === paper?.id ? paper : record).map(q => <li key={q.id}>
        <button className="shelf-item" aria-current={q.id === paper?.id ? "page" : undefined}
          onClick={() => { if (!(page === "review" && id === q.id)) guardNavigation(() => open("review/" + q.id)); }}>
          {quizRecordDisplayTitle(q)}
          <small>{q.created_at && new Date(q.created_at).toLocaleString("zh-CN", {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})} · {q.progress?.target} 题 · {
            q.status === "exported" ? "已导出" : q.status === "ready" ? "可导出" : "草稿"}</small>
        </button>
      </li>)}</ul>
      <a className="author" href="https://view.dawsondx.top/" target="_blank" rel="noopener noreferrer">
        Dawson 聊 AI 提效 <Icon name="external" size={13} /></a>
    </aside>
    <main className={"desk-main " + page}>
      {persistError && <div className="warning draft-warning persist-warning">
        <p role="alert">{persistError.code === "STORAGE_BLOCKED" || persistError.code === "STORAGE_READ_ONLY"
          ? persistError.message
          : persistRetryFailed
            ? "重试保存失败，浏览器本地存储仍无法写入。刷新将丢失最新修改，请清理存储空间或尽快导出。"
            : persistError.message}</p>
        {persistError.code === "STORAGE_BLOCKED" || persistError.code === "STORAGE_READ_ONLY"
          ? <Button variant="secondary" onClick={() => window.location.reload()}>刷新页面</Button>
          : <Button variant="secondary" onClick={() => void handleRetryPersist()}>重试保存</Button>}
      </div>}
      {storageError && <div className="warning draft-warning">
        <p role="alert">{storageError === "retryFailed"
          ? "重试失败，草稿未保存。刷新会丢失修改，请记下范围、题量和模式。"
          : "草稿未保存，刷新会丢失本次修改。"}</p>
        <Button variant="secondary" onClick={() => saveDraft(true)}>重试保存</Button>
      </div>}
      {error || page === "unknown" ? <div role="alert" className="paper">
        <p>{error || "无法识别此链接，请返回准备页。"}</p>
        <Button onClick={() => open("prepare")}>返回准备出卷</Button></div>
        : !loaded ? <p role="status">正在读取本机资料…</p>
        : page === "prepare" ? <Prepare {...{draft, setDraft, documents, refreshDocuments, configure, authorized}} />
        : page === "task" ? <Task key={id} {...{id, documents, configure, authorized, draft, openDraft}} />
        : paper && <div key={paper.id}>
          <div className="paper-title"><h1>{quizRecordDisplayTitle(paper)}</h1></div>
          {page === "review" ? <>
            {!authorized && <button className="warning" onClick={configure}>补题和重新生成前，请先完成 AI 配置与授权 →</button>}
            <ReviewPage
              publicView
              authorized={authorized}
              onFill={job => open("task/" + job)}
              onDirtyChange={handleReviewDirtyChange}
              onNavigate={path => guardNavigation(() => open(path))}
            />
          </> : <Publish quiz={paper} refreshList={refreshList} />}
        </div>}
    </main>
    <ConfirmDialog open={!!pending} title="替换这份备用草稿？" tone="warning"
      description={pending?.discarded && <div className="max-h-[45dvh] overflow-auto">
        最多保留两份备用草稿。继续将丢弃以下草稿，原文档不受影响。
        <p>{draftLabel(pending.discarded, documents)}</p>
      </div>} confirmLabel="丢弃并继续" onCancel={() => setPending(undefined)}
      onConfirm={() => { if (pending) prepare(pending.next); }} />
    <ConfirmDialog
      open={Boolean(pendingLeave)}
      title="有未保存的编辑"
      tone="warning"
      description="当前审校页面还有未保存的题目修改，离开后将丢失这些修改。确认离开吗？"
      confirmLabel="放弃修改并离开"
      cancelLabel="留在当前页"
      onCancel={() => setPendingLeave(null)}
      onConfirm={() => {
        const action = pendingLeave;
        setPendingLeave(null);
        restoringHashRef.current = null;
        reviewDirtyRef.current = false;
        setReviewDirty(false);
        action?.();
      }}
    />
    {settings && <Settings close={() => setSettings(false)} />}
  </div>;
}
