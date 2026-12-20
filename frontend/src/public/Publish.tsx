import { useEffect, useState } from "react";
import * as api from "../api/endpoints";
import { Button } from "../components/ui/button";
import { ConfirmDialog, formatImpactCounts } from "../components/ui/dialog";
import { Progress } from "../components/ui/primitives";
import { Icon } from "../components/ui/icons";
import { useWorkflow } from "../store";
import type { QuizRecordDto } from "../types/api";
import { labels, types } from "./selection";
import { navigate, problem } from "./workflow";

export function Publish({ quiz, refreshList }: { quiz: QuizRecordDto; refreshList: () => Promise<void> }) {
  const { refreshQuiz } = useWorkflow();
  const [title, setTitle] = useState(quiz.title ?? "");
  const [batches, setBatches] = useState<Awaited<ReturnType<typeof api.listExports>>["items"]>([]);
  const [impact, setImpact] = useState<Awaited<ReturnType<typeof api.quizDeletionImpact>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setTitle(quiz.title ?? "");
  }, [quiz.id, quiz.title]);
  useEffect(() => {
    let alive = true;
    void api.listExports(quiz.id).then(result => { if (alive) setBatches(result.items); })
      .catch(e => setError(problem(e)));
    return () => { alive = false; };
  }, [quiz.id]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  const progress = quiz.progress!;
  const problems = (quiz.questions ?? []).filter(q => !q.stem || q.review_state !== "approved" || q.validation_state !== "passed");
  return <div className="paper">
    <div className="line"><h2>导出试卷</h2><strong>复核已通过 {progress.approved} / {progress.target} 题</strong></div>
    <div className="my-5"><Progress value={100 * progress.approved / progress.target} label="复核完成度" /></div>
    <p>{types.map(t => labels[t] + " " + quiz.question_config[t]).join("　·　")}</p>
    <small>{quiz.documents?.join("、")}</small>
    {!progress.export_ready && <div className="warning">
      <p>待复核 {progress.unreviewed} 题 · 缺失 {progress.missing} 题（含驳回 {progress.rejected} 题）</p>
      <p>请返回审校处理第 {problems.map(q => q.slot_number).join("、")} 题，全部通过后可导出。</p>
    </div>}
    <label className="export-name">试卷标题（可选）<input value={title} maxLength={60} placeholder="AI出题精灵 · 试题"
      onChange={e => setTitle(e.target.value)} /></label>
    {error && <div className="warning" role="alert">{error}</div>}
    <div className="line">
      <Button variant="secondary" onClick={() => navigate("review/" + quiz.id)}>返回审校</Button>
      <Button disabled={!progress.export_ready} loading={busy} onClick={() => void run(async () => {
        await api.createExports(quiz.id, { title });
        setBatches((await api.listExports(quiz.id)).items);
        await Promise.all([refreshQuiz(quiz.id), refreshList()]);
      })}><Icon name="download" size={16} />导出 Word（题目版＋答案版）</Button>
    </div>
    {batches.map(batch => <div className="downloads" key={batch.batch_id}>
      <h3>{batch.is_current ? "当前版本" : "历史版本"} · {new Date(batch.files[0].created_at ?? "").toLocaleString("zh-CN")}</h3>
      {batch.files.map(file => <a href={file.download_url} download={file.filename} key={file.id}
        aria-label={file.filename} data-label={file.kind === "student" ? "题目版.docx" : "答案版.docx"}>
        <Icon name="file" size={17} /><span>{file.filename}</span><Icon name="download" size={16} /></a>)}
    </div>)}
    <div className="rule" />
    <Button variant="ghost" disabled={busy} onClick={() => void run(async () =>
      setImpact(await api.quizDeletionImpact(quiz.id)))}>删除试卷</Button>
    <ConfirmDialog open={!!impact} title="确认删除试卷" confirmLabel="确认删除" loading={busy}
      description={impact && <p>{impact.message} {formatImpactCounts(impact.counts)}</p>}
      onCancel={() => setImpact(undefined)} onConfirm={() => run(async () => {
        if (!impact) return;
        setImpact(undefined);
        await api.deleteQuizRecord(quiz.id, impact.deletion_token);
        navigate("prepare", true);
      })} />
  </div>;
}
