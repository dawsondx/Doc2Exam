import { estimateTokens, splitDocxItem } from "../src/public/text";
import { buildPrompt } from "../src/public/prompts";
import { coverage } from "../src/public/selection";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as engine from "../src/public/engine";
import { clearState } from "../src/public/store";
import { EngineError, PUBLIC_PROFILE_ID, type AiTask } from "../src/public/model";
import { buildExportPreview, verifyStudentExport } from "../src/public/exportDocx";
import { validateQuestion } from "../src/public/validate";

vi.mock("../src/public/parse", () => ({}));

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("禁止网络请求"); }));
  engine.resetEngineForTests();
  await clearState();
  const state = await engine.ensureState();
  for (let i = 0; i < 8; i++) {
    state.points.push({
      id: String(i), extraction_job_id: "e", document_id: "doc", source_block_id: "s" + i,
      content: "本条规定要求及时向部门报告" + i, bloom_level: "remember", category: "职责",
      eligible_types: ["true_false", "single_choice"], selected: true, selectable: true,
      requires_source_review: true, created_at: null,
    });
  }
  const blocks = state.points.map(p => ({
    ...splitDocxItem("doc", p.content, "docx_paragraph", "段落")[0], id: p.source_block_id,
  }));
  state.documents.push({ blocks, dto: { id:"doc", original_name:"交接.docx", media_type:"docx",
    size_bytes:200, page_count:null, block_count:8, parse_status:"ready", parse_error:null, created_at:null } });
  state.jobs.push({
    id:"e", job_type:"extraction", status:"completed", stage:"已完成", current:1, total:1, error:null,
    document_id:"doc", quiz_record_id:null, ai_profile_id:PUBLIC_PROFILE_ID,
    created_at:null, updated_at:null, finished_at:null, payload:{document_ids:["doc"], auto_generate:false},
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  engine.resetEngineForTests();
});

function response(task: AiTask) {
  if (task.kind !== "question") throw new Error("非出题请求");
  return { stem: task.point_content, answer: task.target_answer ? "正确" : "错误", explanation: "规定要求及时报告。" };
}

function start(count: number, hooks: engine.EngineRuntimeHooks) {
  engine.configureEngineRuntime(hooks);
  const consent = engine.createConsent(PUBLIC_PROFILE_ID).id;
  const result = engine.createGenerationJob({
    question_config: { true_false: count, single_choice: 0, fill_blank: 0 },
    selected_point_ids: Array.from({ length: 8 }, (_, i) => String(i)), consent_id: consent,
  });
  return { job: () => engine.getJob(result.job_id), quiz: () => engine.getQuizRecord(result.quiz_record_id), consent };
}

it("默认三路并发，乱序完成仍保持题号、计数和考点唯一", async () => {
  const pending: (() => void)[] = [];
  const { job, quiz } = start(5, { aiCaller: (task) => new Promise((resolve) => pending.push(() => resolve(response(task)))) });
  expect(pending).toHaveLength(3);
  for (const n of [2, 3, 1, 4, 0]) {
    const previous = job().current;
    pending[n]();
    await vi.waitFor(() => expect(job().current).toBe(previous + 1));
  }
  expect(job()).toMatchObject({ status: "completed", current: 5, total: 5 });
  const questions = quiz().questions!;
  expect(questions.map((q) => q.slot_number)).toEqual([1, 2, 3, 4, 5]);
  expect(new Set(questions.map((q) => q.knowledge_point_id)).size).toBe(5);
});

it("限流按 Retry-After 或指数退避，重试有界且其他题继续完成", async () => {
  vi.useFakeTimers();
  let calls = 0;
  const sleep = vi.fn(async (ms: number) => { vi.advanceTimersByTime(ms); });
  const { job, quiz } = start(2, {
    concurrency: 1, sleep,
    aiCaller: async (task) => {
      if (++calls <= 5) throw new EngineError(429, "AI_UPSTREAM_BUSY", "限流", "", calls === 1 ? 60000 : undefined);
      return response(task);
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(sleep.mock.calls.map(([ms]) => Math.floor(ms / 1000))).toEqual([30, 2, 4, 8, 16]);
  expect(calls).toBe(6);
  expect(job()).toMatchObject({ status: "partial", current: 2, failed_count: 1 });
  expect(quiz().progress).toMatchObject({ missing: 1, unreviewed: 1, export_ready: false });
});

it("取消后不再调度且丢弃在途结果", async () => {
  const pending: (() => void)[] = [];
  const { job, quiz } = start(5, { concurrency: 2, aiCaller: (task) => new Promise((resolve) => pending.push(() => resolve(response(task)))) });
  expect(pending).toHaveLength(2);
  engine.cancelJob(job().id);
  pending.forEach((resolve) => resolve());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(pending).toHaveLength(2);
  expect(job()).toMatchObject({ status: "cancelled", current: 0 });
  expect(quiz().questions!.every((q) => !q.stem)).toBe(true);
});

it("人工修改判断答案、驳回、补题和批量确认不绕过复核", async () => {
  const { job, quiz, consent } = start(3, { aiCaller: async (task) => response(task) });
  await vi.waitFor(() => expect(job().status).toBe("completed"));
  const [first, second, third] = quiz().questions!;
  const answer = first.answer === "正确" ? "错误" : "正确";
  expect(engine.patchQuestion(first.id, { answer })).toMatchObject({ answer, validation_state: "passed" });
  engine.reviewQuestion(second.id, "reject");
  expect(quiz().progress?.missing).toBe(1);
  expect(() => engine.bulkReview(quiz().id, [first.id, second.id])).toThrow();
  expect(quiz().progress?.approved).toBe(0);
  await expect(engine.createExports(quiz().id)).rejects.toMatchObject({ code: "EXPORT_NOT_READY" });
  const fill = engine.fillMissing(quiz().id, consent);
  await vi.waitFor(() => expect(engine.getJob(fill.job_id).status).toBe("completed"));
  expect(quiz().questions!.map((q) => q.attempt_count)).toEqual([1, 2, 1]);
  expect(new Set(quiz().questions!.map((q) => q.knowledge_point_id)).size).toBe(3);
  engine.bulkReview(quiz().id, [first.id, second.id, third.id]);
  expect(quiz().progress?.export_ready).toBe(true);
  engine.deleteQuestion(first.id);
  expect(quiz().progress?.export_ready).toBe(false);
  expect(() => engine.patchQuestion(first.id, { stem: "手填" })).toThrow();
  expect(() => engine.patchQuestion(first.id, { knowledge_point_id: "外部" })).toThrow();
});

it("中英文问句均拦截，单选长度只警告，未指定答案不能默认匹配 A", () => {
  const base = { stem: "员工应按规定及时向部门报告", explanation: "规定要求及时报告。",
    point_content: "", block_text: "", acceptable_answers: null };
  for (const ending of ["?", "？"]) {
    const result = validateQuestion({ ...base, question_type: "true_false", stem: base.stem + ending,
      answer: "正确", options: null });
    expect(result.issues.map((i) => i.code)).toContain("STEM_NOT_STATEMENT");
  }
  const single = { ...base, question_type: "single_choice" as const,
    options: ["甲", "乙", "丙", "应当向主管部门及时报告"], answer: null };
  const result = validateQuestion({ ...single, answer_content: "乙" });
  expect(result.passed).toBe(true);
  expect(result.warnings).toContainEqual(expect.objectContaining({ code: "OPTIONS_LENGTH_IMBALANCE", severity: "warning" }));
  expect(validateQuestion(single).passed).toBe(false);
});

it("标题和正文可以含答案侧词语，答案专属段落或标记不能混入题目版", async () => {
  const { job, quiz } = start(1, { aiCaller: async (task) => response(task) });
  await vi.waitFor(() => expect(job().status).toBe("completed"));
  const record = quiz();
  record.documents = ["答案及出处解析.docx"];
  record.questions![0].stem = "解析和出处应当如何填写？";
  record.questions![0].explanation = "SENTINEL-PRIVATE";
  const student = buildExportPreview(record, "student", { title: "解析训练" });
  expect(student.title).toBe("解析训练");
  expect(buildExportPreview(record, "answer").title).toBe("AI出题精灵 · 试题（答案版）");
  expect(() => verifyStudentExport(record, student)).not.toThrow();
  expect(() => verifyStudentExport(record, buildExportPreview(record, "answer"))).toThrow();
  expect(() => verifyStudentExport(record, { ...student, fullText: student.fullText + "SENTINEL-PRIVATE" })).toThrow();
});

async function automaticInput() {
  const state = await engine.ensureState();
  const blocks = splitDocxItem("policy", "工作人员必须按规定及时向部门报告。", "docx_paragraph", "段落 1");
  state.documents.unshift({ blocks, dto: { id:"policy", original_name:"制度.docx", media_type:"docx",
    size_bytes:100, page_count:null, block_count:1, parse_status:"ready", parse_error:null, created_at:null } });
  const body = {
    document_ids:["policy"], consent_id:engine.createConsent(PUBLIC_PROFILE_ID).id,
    question_config:{single_choice:0,true_false:1,fill_blank:0}, target_question_count:1, auto_generate:true,
  };
  const extracted = { points:[{ source_block_id:blocks[0].id, content:blocks[0].text,
    eligible_types:["true_false"], bloom_level:"remember", category:"职责" }] };
  return { body, extracted, state };
}

it("优选一对一覆盖，报告共享考点造成的实际缺口", async () => {
  const { points } = await engine.ensureState();
  const config = {single_choice:1, true_false:1, fill_blank:1};
  const pool = [points[0], ...points.slice(1,3).map(p => ({...p, eligible_types:["fill_blank"]}))];
  expect(coverage(config,pool).gap).toBe(1);
  const exact = { ...points[3], requires_source_review:false, eligible_types:["true_false"] };
  const matched = coverage(config,[...pool,exact]);
  expect(matched.gap).toBe(0);
  expect(matched.ids.has(exact.id)).toBe(true);
  const heading = { ...exact, id:"0-heading", content:"第二章 组织机构与职责" };
  expect(coverage({...config,single_choice:0,fill_blank:0},[heading,exact]).ids).toEqual(new Set([exact.id]));
  expect(coverage({...config,single_choice:0,fill_blank:0},[points[0], exact]).ids).toEqual(new Set([exact.id]));
});

it("重复触发与轮询不会多建卷或多调用，真实原文随题返回", async () => {
  const { body, extracted, state } = await automaticInput();
  const caller = vi.fn(async (task:AiTask) => task.kind === "extraction" ? extracted : response(task));
  engine.configureEngineRuntime({aiCaller:caller});
  const { job_id } = engine.createExtractionJob(body);
  expect(engine.createExtractionJob(body).job_id).toBe(job_id);
  await vi.waitFor(() => expect(state.quizzes[0]?.progress?.unreviewed).toBe(1));
  const generated = engine.getJob(job_id).generation_id;
  expect(engine.createGenerationJob({...body, extraction_job_id:job_id}).job_id).toBe(generated);
  expect(engine.createGenerationJob({...body, selected_point_ids:state.quizzes[0].frozen_points!.map(p => p.id)}).job_id).toBe(generated);
  expect(caller).toHaveBeenCalledTimes(2);
  expect(state.quizzes).toHaveLength(1);
  expect(state.quizzes[0].questions![0].source).toMatchObject({document_name:"制度.docx",
    locator_label:"段落 1",block_text:state.documents[0].blocks[0].text});
});

it("取消抽取后即使返回有效考点也不生成", async () => {
  const { body, extracted, state } = await automaticInput();
  let complete!: () => void;
  engine.configureEngineRuntime({aiCaller:() => new Promise(resolve => {complete = () => resolve(extracted);})});
  const {job_id} = engine.createExtractionJob(body);
  engine.cancelJob(job_id);
  complete();
  await new Promise(resolve => setTimeout(resolve,0));
  expect(engine.getJob(job_id).status).toBe("cancelled");
  expect(state.quizzes).toHaveLength(0);
});

it("抽取期间撤销授权会阻止自动生成，重新授权后只生成未完成部分", async () => {
  const { body, extracted, state } = await automaticInput();
  const caller = vi.fn(async (task:AiTask) => task.kind === "extraction" ? extracted : response(task));
  engine.configureEngineRuntime({aiCaller:caller});
  const {job_id} = engine.createExtractionJob(body);
  engine.revokeConsent(body.consent_id);
  await vi.waitFor(() => expect(engine.getJob(job_id).status).toBe("interrupted"));
  expect(state.quizzes).toHaveLength(0);
  expect(() => engine.resumeJob(job_id)).toThrow();
  engine.resumeJob(job_id,engine.createConsent(PUBLIC_PROFILE_ID).id);
  await vi.waitFor(() => expect(state.quizzes[0]?.progress?.unreviewed).toBe(1));
  expect(caller).toHaveBeenCalledTimes(2);
});

it("无有效抽取结果时有界失败，不能自动生成或把程序摘录当作成功", async () => {
  const { body, state } = await automaticInput();
  const caller = vi.fn(async () => ({points:[null]}));
  engine.configureEngineRuntime({aiCaller:caller});
  const {job_id} = engine.createExtractionJob(body);
  await vi.waitFor(() => expect(engine.getJob(job_id).status).toBe("failed"));
  expect(caller).toHaveBeenCalledTimes(3);
  expect(state.quizzes).toHaveLength(0);
});

it("同一材料换范围不复用旧考点，出题与出处逐字相同", async () => {
  const { body, state } = await automaticInput();
  const blocks = state.documents[0].blocks;
  blocks.push(...splitDocxItem("policy", "值班主管交接时必须核对记录并签字。", "docx_paragraph", "段落 2"));
  state.documents[0].dto.block_count = blocks.length;
  const input = (from:number) => ({...body, ranges:{ policy:{ from, to:from } }});
  const old = input(1);
  const next = input(2);
  const calls: AiTask[] = [];
  engine.configureEngineRuntime({aiCaller:async task => {
    calls.push(task);
    if (task.kind === "question") return response(task);
    if (task.kind !== "extraction") throw new Error("不应发起连接测试");
    const [block] = task.blocks;
    return { points: [{ content:block.text, source_block_id:block.id, category:"职责",
      bloom_level:"remember", eligible_types:["true_false"] }] };
  }});
  expect(() => engine.createExtractionJob(input(3))).toThrow("范围");
  const a = engine.createExtractionJob(old);
  const b = engine.createExtractionJob(next);
  expect(b.job_id).not.toBe(a.job_id);
  engine.cancelJob(a.job_id);
  await vi.waitFor(() => expect(state.quizzes[0]?.progress?.unreviewed).toBe(1));
  expect(calls).toHaveLength(3);
  expect(calls[1]).toMatchObject({ kind:"extraction", blocks:[{id:blocks[1].id,text:blocks[1].text}] });
  expect(calls[2]).toMatchObject({ kind:"question", block_text:blocks[1].text });
  expect(state.quizzes[0].questions![0].source).toMatchObject({ locator_label:"段落 2", block_text:blocks[1].text });
  expect(engine.getJob(b.job_id).ranges).toEqual(next.ranges);
  expect(engine.estimate(next).estimated_input_tokens).toBeLessThan(engine.estimate(body).estimated_input_tokens);
});

it("只有无进度的旧版初始化快照可重算分组，继续前不改原记录，继续落盘前同步冻结实际组数", async () => {
  const { state, body } = await automaticInput();
  const caller = vi.fn((_task: AiTask) => new Promise<unknown>(() => {}));
  engine.configureEngineRuntime({ aiCaller:caller });
  const {job_id} = engine.createExtractionJob({...body, target_question_count:12,
    question_config:{single_choice:6,true_false:3,fill_blank:3}, auto_generate:false});
  let job = state.jobs[0];
  job.status = "interrupted";
  job.total = 4;
  delete job.payload.ranges;
  const ranges = {policy:{from:1,to:1}};
  const pristine = structuredClone(state);
  let doc = state.documents[0];
  const conflicts = [
    () => { job.current = 1; },
    () => { job.status = "completed"; job.current = 4; },
    () => { job.payload.ranges = ranges; },
    () => { job.total = 3; },
    () => { job.payload.target_question_count = 11; },
    () => { job.payload.generation_id = "other"; },
    () => { state.points.push({...state.points[0], extraction_job_id:job_id}); },
    () => { state.documents.shift(); },
    () => { doc.blocks.pop(); },
    () => { doc.blocks[0].estimated_tokens = 0; },
    () => { doc.blocks[0].ordinal = 0; },
    () => { doc.blocks[0].text += " "; },
    () => { doc.blocks[0].text += "补充内容"; },
  ];
  for (const conflict of conflicts) {
    conflict();
    expect(engine.getJob(job_id).scope_error).toContain("重新选材");
    expect(() => engine.resumeJob(job_id)).toThrow(job.status === "completed" ? "当前任务状态不能继续" : "原抽取边界");
    expect(caller).toHaveBeenCalledTimes(1);
    Object.assign(state, structuredClone(pristine));
    job = state.jobs[0];
    doc = state.documents[0];
  }
  expect(engine.getJob(job_id)).toMatchObject({current:0, total:1, ranges});
  expect(job.total).toBe(4);
  expect(job.payload.ranges).toBeUndefined();
  engine.resumeJob(job_id);
  expect(job).toMatchObject({current:0,total:1,payload:{ranges}});
  expect(caller).toHaveBeenCalledTimes(2);
  expect(caller.mock.calls[1][0]).toEqual(caller.mock.calls[0][0]);
});

it("旧任务范围越界时停止恢复，不能把局部段落扩大到全文", async () => {
  const { state, body } = await automaticInput();
  const repeated = Array.from({ length:31 }, () => splitDocxItem("policy", "文".repeat(800), "docx_paragraph", "正文")[0]);
  state.documents[0].blocks = repeated;
  state.documents[0].dto.block_count = repeated.length;
  const caller = vi.fn(() => new Promise<unknown>(() => {}));
  engine.configureEngineRuntime({ aiCaller:caller });
  const {job_id} = engine.createExtractionJob(body);
  const job = state.jobs.find(j => j.id === job_id)!;
  expect(job.payload.ranges).toEqual({policy:{from:1,to:30}});
  job.status = "interrupted";
  delete job.payload.ranges;
  expect(() => engine.resumeJob(job_id)).toThrow("原抽取边界");
  expect(caller).toHaveBeenCalledTimes(1);
});

it("密集短段落只用一组，拒绝越界编号并把合法编号还原到真实来源", async () => {
  const { state, body } = await automaticInput();
  const doc = state.documents[0];
  doc.blocks = Array.from({ length:200 }, (_, i) =>
    splitDocxItem("policy", i === 199 ? "培训负责人须在活动结束前核对签到表。" :
      "Training record " + (i+1) + " requires two signatures before filing.",
      "pdf_page", "第 " + (i+1) + " 页")[0]);
  doc.dto.block_count = doc.blocks.length;
  const calls: AiTask[] = [];
  engine.configureEngineRuntime({ aiCaller:async task => {
    calls.push(task);
    if (task.kind === "question") return response(task);
    return { points: ["b201","b200"].map(source_block_id => ({ source_block_id,
      content:source_block_id === "b200" ? doc.blocks[199].text : "这个编号不存在且不得写入考点池。",
      bloom_level:"remember", category:"职责", eligible_types:["true_false"] })) };
  }});
  const {job_id} = engine.createExtractionJob(body);
  await vi.waitFor(() => expect(state.quizzes[0]?.progress?.unreviewed).toBe(1));
  expect(calls).toHaveLength(2);
  expect(calls[0].kind === "extraction" && calls[0].blocks.at(-1)?.id).toBe("b200");
  const points = engine.listPoints(job_id).items.filter(p => p.category === "职责");
  expect(points).toHaveLength(1);
  expect(points[0]).toMatchObject({source_block_id:doc.blocks[199].id, locator_label:"第 200 页"});
});

it("不传抽取 ID 也要核验所有考点，拒绝越界备选与缺失的抽取记录", async () => {
  const state = await engine.ensureState();
  const caller = vi.fn(async (task: AiTask) => response(task));
  state.jobs[0].payload.ranges = {doc:{from:1,to:7}};
  expect(() => start(1, {aiCaller:caller})).toThrow("重新选材");
  state.jobs.length = 0;
  expect(() => start(1, {aiCaller:caller})).toThrow("重新选材");
  expect(caller).not.toHaveBeenCalled();
  expect(state.quizzes).toHaveLength(0);
});

it("旧版只抽过末块前缀时，转生成、恢复、补题和重生成均不能重新发送原文", async () => {
  const state = await engine.ensureState();
  const caller = vi.fn(async (task: AiTask) => response(task));
  const {job, quiz, consent} = start(1, {aiCaller:caller});
  await vi.waitFor(() => expect(job().status).toBe("completed"));
  const q = quiz().questions![0];
  engine.reviewQuestion(q.id, "reject");
  const [generation, extraction] = state.jobs;
  // 模拟旧快照：生成也没有 ranges，考点的 source_text 却保存了整块。
  const blocks = Array.from({length:31}, (_, i) => splitDocxItem("doc", i < 30 ? "文".repeat(799) :
    "文".repeat(30) + "OUTSIDE-31".padEnd(770,"文"), "docx_paragraph", "段落")[0]);
  state.documents[0].blocks = blocks;
  state.documents[0].dto.block_count = blocks.length;
  for (const point of state.points) {
    point.source_block_id = blocks[30].id;
    point.source_text = blocks[30].text;
  }
  delete generation.payload.ranges;
  generation.status = "interrupted";
  generation.payload.completed_slots = [];
  expect(engine.getJob(generation.id).scope_error).toContain("重新选材");
  expect(() => engine.resumeJob(generation.id)).toThrow("重新选材");
  expect(() => engine.fillMissing(quiz().id,consent)).toThrow("重新选材");
  expect(() => engine.regenerateQuestion(q.id,consent)).toThrow("重新选材");
  delete extraction.payload.generation_id;
  expect(() => engine.createGenerationJob({extraction_job_id:extraction.id, document_ids:["doc"],
    question_config:quiz().question_config,selected_point_ids:["0"],consent_id:consent})).toThrow("重新选材");
  expect(caller).toHaveBeenCalledTimes(1);
  expect(quiz().questions![0].stem).toBe(q.stem);
  expect(generation.status).toBe("interrupted");
});

it("旧短文补题与单题重做可从关联抽取还原范围，丢失原记录则不继续", async () => {
  const state = await engine.ensureState();
  const caller = vi.fn(async (task: AiTask) => response(task));
  const {job,quiz,consent} = start(1,{aiCaller:caller});
  await vi.waitFor(() => expect(job().status).toBe("completed"));
  const q = quiz().questions![0];
  for (const mode of ["regenerate","fill"]) {
    if (mode === "fill") engine.reviewQuestion(q.id,"reject");
    const result = mode === "fill" ? engine.fillMissing(quiz().id,consent) : engine.regenerateQuestion(q.id,consent);
    await vi.waitFor(() => expect(engine.getJob(result.job_id).status).toBe("completed"));
    const task = state.jobs[0];
    task.status = "interrupted";
    delete task.payload.ranges;
    delete task.payload.document_ids;
    delete task.payload.auto_generate;
    expect(engine.getJob(task.id)).toMatchObject({mode,document_ids:["doc"],auto_generate:false,
      ranges:{doc:{from:1,to:8}}});
    const source = state.jobs.pop()!;
    expect(() => engine.resumeJob(task.id)).toThrow("重新选材");
    state.jobs.push(source);
    engine.cancelJob(task.id);
  }
  expect(caller).toHaveBeenCalledTimes(3);
});

it("等字数密集段落按实际请求的完整提示词计入块标记和额度", async () => {
  const { state, body } = await automaticInput();
  const doc = state.documents[0];
  const lines = Array.from({ length:350 }, (_, i) => "R" + String(i+1).padStart(4,"0") + " Confirm pass.");
  doc.blocks = splitDocxItem("policy", lines.join(""), "docx_paragraph", "长段");
  const compact = engine.estimate(body);
  doc.blocks = lines.map(line => splitDocxItem("policy", line, "docx_paragraph", "短段")[0]);
  const dense = engine.estimate(body);
  const calls: AiTask[] = [];
  engine.configureEngineRuntime({aiCaller:task => { calls.push(task); return new Promise(() => {}); }});
  const job = engine.createExtractionJob(body);
  const {system,user} = buildPrompt(calls[0]);
  expect(dense.extraction_input_tokens).toBe(estimateTokens(system) + estimateTokens(user));
  expect(dense.extraction_input_tokens!).toBeGreaterThan(compact.extraction_input_tokens! + 3000);
  expect(dense.estimated_input_tokens).toBe(dense.extraction_input_tokens! + dense.generation_input_tokens!);
  engine.cancelJob(job.job_id);
});
