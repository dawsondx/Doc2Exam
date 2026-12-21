import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Document, Packer, Paragraph } from "docx";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AiTask } from "../src/public/model";
import type { Draft } from "../src/public/workflow";

// 两版均使用未压缩的 publicmock 构建。完全在浏览器路由中切换，保留同源 IndexedDB。
// 注意：76a12a9 起 publicmock 与正式版隔离为 ai-quiz-public-demo / tiyin-demo-draft；
// 下方 177e196 跨版本升级用例仍保留旧版 ai-quiz-public 库名以记录历史升级契约。
const origin = "http://127.0.0.1:49271";
test.setTimeout(60000);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact:true });
async function workspace(page: Page, legacy = false) {
  const calls: AiTask[] = [];
  const errors: string[] = [];
  const state = {legacy, hold:false, holdExtraction:false, calls, errors};
  page.context().on("page", watch);
  function watch(p: Page) {
    p.on("pageerror", e => errors.push(e.message));
    p.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  }
  watch(page);
  await page.context().exposeFunction("observeMock", (task: AiTask) => {
    calls.push(task);
    return (state.hold && task.kind === "question") || (state.holdExtraction && task.kind === "extraction");
  });
  await page.context().route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const root = state.legacy ? process.env.LEGACY_MOCK_DIR! : "../readable";
    const file = path.join(root, url.pathname === "/" ? "index.html" : url.pathname);
    if (!file.endsWith(".js")) return route.fulfill({path:file});
    const js = await readFile(file,"utf8");
    // 仅记录入参和暂停在途请求，不替换响应，不写入任务状态。
    const hook = "async function runMockAi(task) {";
    return route.fulfill({ contentType:"text/javascript", body:js.replace(hook,
      hook + " if(await window.observeMock(task)) return new Promise(()=>{});") });
  });
  await page.goto(origin);
  await button(page,"AI 配置").click();
  await button(page,"同意并继续").click();
  return state;
}

async function file(name: string, lines: string[]) {
  const doc = new Document({ sections:[{ children:lines.map(line => new Paragraph(line)) }] });
  return { name:name + ".docx", mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer:Buffer.from(await (await Packer.toBlob(doc)).arrayBuffer()) };
}

async function counts(page: Page, single: number, tf: number, blank: number) {
  await page.getByLabel("单选题数量").fill(String(single));
  await page.getByLabel("判断题数量").fill(String(tf));
  await page.getByLabel("填空题数量").fill(String(blank));
}

async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.screenshot({path:info.outputPath(name+".png"),animations:"disabled"});
}

const morning = Array.from({length:4}, (_,i) => "晨班第"+(i+1)+"组学员应当在"+(i+5)+"分钟内向蓝队提交回执。");
const boundary = Array.from({length:30}, (_,i) =>
  ("G"+(i+1)+" 负责管理第"+(i+1)+"组物资并上报。").padEnd(799,"核"));
boundary.push(("G31 负责人须在离场前清点全部出勤人员。".padEnd(30,"甲")+"OUTSIDE-31 保密模拟句。").padEnd(800,"乙"));

for (const safe of [true,false]) {
  test("177e196 首组返回前升级 " + (safe ? "晨班" : "末块前缀"), async ({page},info) => {
    const trace = await workspace(page,true);
    const lines = safe ? morning : boundary;
    await page.locator("input[type=file]").setInputFiles(await file(safe ? "晨班" : "旧版边界",lines));
    await page.getByLabel("先审考点").check();
    trace.holdExtraction = true;
    await button(page,"抽取考点").click();
    await page.waitForURL(/#\/task\//);
    expect(trace.calls).toHaveLength(1);
    trace.legacy = trace.holdExtraction = false;
    await page.reload();
    await expect(page.getByText("任务已中断",{exact:true})).toBeVisible();
    // 读真实 IndexedDB，确保断在旧版 350 ms 延迟保存之前。
    const stored = await page.evaluate(() => new Promise<number[]>((resolve,reject) => {
      const db = indexedDB.open("ai-quiz-public");
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const read = db.result.transaction("workspace").objectStore("workspace").get("state");
        read.onerror = () => reject(read.error);
        read.onsuccess = () => {
          const job = read.result.jobs[0];
          resolve([job.current,job.total,read.result.points.length]);
          db.result.close();
        };
      };
    }));
    expect(stored).toEqual([0,4,0]);
    await page.reload();
    await expect(page.getByText("任务已中断",{exact:true})).toBeVisible();
    expect(trace.calls).toHaveLength(1);
    if (safe) {
      const first = trace.calls[0];
      expect(first.kind === "extraction" && first.blocks.map(b => b.text)).toEqual(lines);
      await expect(page.locator(".task-material")).toContainText("晨班.docx · 第 1–4 块");
      await expect(page.getByText("已处理 0 / 1",{exact:true})).toBeVisible();
      await shot(page,info,"early");
      await button(page,"继续任务").click();
      await expect(button(page,"清空当前筛选")).toBeVisible();
      expect(trace.calls).toEqual([first,first]);
    } else {
      await expect(page.getByRole("alert")).toContainText("重新选材");
      await expect(button(page,"继续任务")).toHaveCount(0);
      expect(await page.evaluate(async () => (await fetch("/api/jobs/"+location.hash.split("/").at(-1)+"/resume",
        {method:"POST"})).status)).toBe(409);
      expect(trace.calls).toHaveLength(1);
    }
    expect(trace.errors).toEqual([]);
  });
}

for (const stage of ["points","interrupted","short","exported"]) {
  test("177e196 同源升级 " + stage, async ({page},info) => {
    await page.setViewportSize({width:1440,height:950});
    const trace = await workspace(page,true);
    const safe = stage === "short";
    const lines = boundary;
    await page.locator("input[type=file]").setInputFiles(safe ? await file("晨班",morning) : await file("旧版边界",lines));
    await page.getByLabel("先审考点").check();
    await counts(page,15,15,0);
    await button(page,"抽取考点").click();
    await button(page,"清空当前筛选").click();
    await expect(page.locator(".point input:checked")).toHaveCount(0);
    const last = trace.calls.at(-1);
    if (!safe) {
      expect(last?.kind === "extraction" && last.blocks.at(-1)?.text).toBe(lines[30].slice(0,30));
      expect(JSON.stringify(trace.calls)).not.toContain("OUTSIDE-31");
    }
    const point = page.locator(".point").filter({hasText:safe ? "晨班" : "段落 31"}).first().getByRole("checkbox");
    await point.click();
    await expect(point).toBeChecked();
    await counts(page,0,1,0);
    await expect(button(page,"生成 1 题")).toBeEnabled();
    if (stage !== "points") {
      trace.hold = stage !== "exported";
      await button(page,"生成 1 题").click();
      await expect(page).toHaveURL(/#\/task\//);
      await expect.poll(() => trace.calls.at(-1)?.kind).toBe("question");
      if (!safe) expect(JSON.stringify(trace.calls.at(-1))).toContain("OUTSIDE-31");
    }
    async function download(name: string, prefix: string) {
      const download = page.waitForEvent("download");
      await page.getByRole("link",{name:new RegExp(name)}).first().click();
      const path = info.outputPath(prefix+name+".docx");
      await (await download).saveAs(path);
      return readFile(path);
    }
    const history = new Map<string,Buffer>();
    if (stage === "exported") {
      await button(page,"批量通过待复核").click();
      await button(page,"确认通过").click();
      await button(page,"下一步:导出").click();
      await button(page,/导出 Word/).click();
      await expect(page.getByRole("link",{name:/答案版/})).toBeVisible();
      for (const name of ["题目版","答案版"]) history.set(name,await download(name,"升级前"));
    }
    const before = trace.calls.length;
    trace.legacy = trace.hold = false;
    await page.reload();
    if (safe) {
      await expect(page.locator(".task-material")).toContainText("晨班.docx · 第 1–4 块");
      await shot(page, info, "short");
      await button(page,"按原材料调整").click();
      await expect(page.getByLabel("先审考点")).toBeChecked();
      await expect(page.getByLabel("判断题数量")).toHaveValue("1");
      await expect(page.getByLabel("单选题数量")).toHaveValue("");
      await expect(page.getByLabel("填空题数量")).toHaveValue("");
      await page.goBack();
      await expect(button(page,"继续任务")).toBeEnabled();
      expect(trace.calls).toHaveLength(before);
      await button(page,"继续任务").click();
      await expect(page.getByRole("heading",{name:"人工复核"})).toBeVisible();
      expect(trace.calls).toHaveLength(before+1);
      expect(trace.calls.at(-1)).toEqual(trace.calls[before-1]);
    } else if (stage === "exported") {
      for (const [name, bytes] of history) expect((await download(name,"历史")).equals(bytes)).toBe(true);
      await button(page,/02.*审校/).click();
      await button(page,"重新生成").first().click();
      await expect(page.getByText(/无法核实原抽取边界/).first()).toBeVisible();
      await button(page,"驳回").first().click();
      await button(page,"继续补题").click();
      await expect(page.getByText(/无法核实原抽取边界/).first()).toBeVisible();
      expect(trace.calls).toHaveLength(before);
    } else {
      await expect(page.getByRole("alert")).toContainText("重新选材");
      if (stage === "points") await expect(button(page,"生成 1 题")).toBeDisabled();
      else {
        await expect(button(page,"继续任务")).toHaveCount(0);
        expect(await page.evaluate(async () => (await fetch("/api/jobs/"+location.hash.split("/").at(-1)+"/resume",
          {method:"POST"})).status)).toBe(409);
      }
      await shot(page,info,"blocked-"+stage);
      await button(page,"返回准备重新选材").first().click();
      await expect(page.getByLabel(/用于出题/)).not.toBeChecked();
      expect(trace.calls).toHaveLength(before);
    }
    expect(trace.errors).toEqual([]);
  });
}

test("390 原范围调整与当前草稿互不覆盖，重生成和补题重新打开后再继续", async ({page},info) => {
  const trace = await workspace(page);
  const weekend = Array.from({length:420}, (_,i) =>
    "周末第"+(i+1)+"组学员在星河馆完成演练后，必须在"+(i+5)+"分钟内向蓝队提交回执。");
  const expected = [...weekend.slice(300,320), ...morning];
  await page.locator("input[type=file]").setInputFiles([await file("周末",weekend),await file("晨班",morning)]);
  const first = page.locator(".doc-row").filter({hasText:"周末.docx"});
  await first.locator("summary").click();
  await first.getByLabel("起始块").fill("301");
  await first.getByLabel("期望结束块").fill("320");
  await counts(page,2,1,1);
  trace.hold = true;
  await button(page,"一键出卷").click();
  await expect.poll(() => trace.calls.length).toBe(4);
  const firstCall = trace.calls[0];
  expect(firstCall.kind === "extraction" && firstCall.blocks.map(b => b.text)).toEqual(expected);
  await page.reload();
  await expect(page.getByText("任务已中断",{exact:true})).toBeVisible();
  const url = page.url();
  const tab = await page.context().newPage();
  await tab.setViewportSize({width:390,height:844});
  await tab.goto(url);
  const btn = (name: string | RegExp) => button(tab,name);
  async function verifyTask(title: string) {
    await expect(tab.locator("h1")).toHaveText(title);
    await expect(tab.locator(".task-material p")).toHaveText(["周末.docx · 第 301–320 块","晨班.docx · 第 1–4 块"]);
    await expect(btn("继续任务")).toBeEnabled();
  }
  async function verifyDraft() {
    const checked = tab.locator(".doc-row").filter({has:tab.locator("input:checked")});
    await expect(checked).toHaveCount(2);
    await expect(checked.nth(0)).toContainText("段落 301 至 段落 320");
    await expect(checked.nth(1)).toContainText("晨班.docx");
    await expect(tab.getByLabel("先审考点")).not.toBeChecked();
    await expect(tab.getByLabel("单选题数量")).toHaveValue("2");
    await expect(tab.getByLabel("判断题数量")).toHaveValue("1");
    await expect(tab.getByLabel("填空题数量")).toHaveValue("1");
  }
  await verifyTask("生成题目");
  await btn("返回准备").click();
  await verifyDraft();
  await btn("文档与历史").click();
  await btn("新建试卷").click();
  await tab.locator("input[type=file]").setInputFiles(await file("备用",["备用材料不可混入本次考试。"]));
  await expect(tab.getByLabel(/备用.docx 用于出题/)).toBeChecked();
  await tab.getByLabel("先审考点").check();
  await btn("文档与历史").click();
  await btn(/任务中断/).first().click();
  await verifyTask("生成题目");
  await shot(tab,info,"task-390");
  await btn("按原材料调整").click();
  await tab.reload();
  await verifyDraft();
  await shot(tab,info,"adjust-390");
  await btn("切换到此草稿").click();
  await expect(tab.getByLabel(/备用.docx 用于出题/)).toBeChecked();
  await expect(tab.getByLabel("先审考点")).toBeChecked();
  await tab.goto(url);
  await btn("按原材料调整").click();
  await verifyDraft();
  expect(trace.calls).toHaveLength(4);
  trace.hold = false;
  await btn("一键出卷").click();
  await expect(tab.getByRole("heading",{name:"人工复核"})).toBeVisible();
  expect(trace.calls[4]).toEqual(firstCall);
  for (const operation of ["单题重新生成","补题"]) {
    trace.hold = true;
    const before = trace.calls.length;
    if (operation === "补题") {
      await btn("驳回").first().click();
      await btn("继续补题").click();
    } else await btn("重新生成").first().click();
    await expect.poll(() => trace.calls.length).toBe(before+1);
    await tab.reload();
    await verifyTask(operation);
    await shot(tab,info,operation);
    expect(trace.calls).toHaveLength(before+1);
    trace.hold = false;
    await btn("继续任务").click();
    await expect(tab.getByRole("heading",{name:"人工复核"})).toBeVisible();
    expect(trace.calls).toHaveLength(before+2);
    expect(trace.calls.at(-1)).toEqual(trace.calls[before]);
  }
  for (const task of trace.calls) if (task.kind === "question") expect(expected).toContain(task.block_text);
  await btn("批量通过待复核").click();
  await btn("确认通过").click();
  await btn("下一步:导出").click();
  await btn(/导出 Word/).click();
  await expect(tab.getByRole("link",{name:/答案版/})).toBeVisible();
  await tab.reload();
  for (const name of ["题目版","答案版"]) {
    const download = tab.waitForEvent("download");
    await tab.getByRole("link",{name:new RegExp(name)}).first().click();
    await (await download).saveAs(info.outputPath(name+".docx"));
  }
  await shot(tab,info,"export-390");
  expect(trace.errors).toEqual([]);
});

for (const width of [390,1440]) {
  test(width + " 连续按原材料调整、轮换草稿、仅配置草稿和容量确认", async ({page},info) => {
    const viewport = {width,height:width === 390 ? 844 : 950};
    await page.setViewportSize(viewport);
    const trace = await workspace(page);
    const weekend = Array.from({length:360}, (_,i) => "周末第"+(i+1)+"组学员应当在"+(i+5)+"分钟内向蓝队提交回执。");
    await page.locator("input[type=file]").setInputFiles([await file("周末",weekend),await file("晨班",morning)]);
    const first = page.locator(".doc-row").filter({hasText:"周末.docx"});
    async function range(from: string, to: string) {
      await first.locator("summary").click();
      await first.getByLabel("起始块").fill(from);
      await first.getByLabel("期望结束块").fill(to);
    }
    async function shelf(name: string | RegExp) {
      if (width === 390 && !(await page.locator(".shelf").isVisible())) await button(page,"文档与历史").click();
      await button(page,name).click();
    }
    const read = (p: Page): Promise<Draft> => p.evaluate(() => JSON.parse(sessionStorage.getItem("tiyin-demo-draft")!));
    const snapshots: Record<string,Draft> = {};
    async function verify(p: Page, name: string, ids: string[], values: number[], manual: boolean) {
      await p.reload();
      const checked = p.locator(".doc-row").filter({has:p.locator("input:checked")});
      await expect(checked).toHaveCount(ids.length);
      for (const [i,id] of ids.entries()) await expect(checked.nth(i)).toContainText(id);
      for (const [i,type] of ["单选","判断","填空"].entries())
        await expect(p.getByLabel(type+"题数量")).toHaveValue(String(values[i] || ""));
      await expect(p.getByLabel("先审考点")).toBeChecked({checked:manual});
      const data = snapshots[name] = await read(p);
      expect(data.ids).toHaveLength(ids.length);
      expect(data.manual).toBe(manual);
      expect(data.config).toEqual({single_choice:values[0], true_false:values[1], fill_blank:values[2]});
      await shot(p,info,name+"-"+width);
      return data;
    }
    await range("301","320");
    trace.hold = true;
    await button(page,"一键出卷").click();
    await expect.poll(() => trace.calls.at(-1)?.kind).toBe("question");
    await page.reload();
    await expect(page.getByText("任务已中断",{exact:true})).toBeVisible();
    const before = trace.calls.length, task = page.url();
    await shelf("新建试卷");
    await page.locator("input[type=file]").setInputFiles(await file("备用",["备用材料不可混入本次考试。"]));
    await expect(page.getByLabel(/备用.docx 用于出题/)).toBeChecked();
    await counts(page,0,1,0);
    await page.getByLabel("先审考点").check();
    const spare = await read(page);
    await shelf(/任务中断/);
    await button(page,"按原材料调整").click();
    await range("303","311");
    await counts(page,1,2,0);
    const edited = await read(page);
    expect(edited.ranges?.[edited.ids[0]]).toEqual({from:303,to:311});
    await shelf(/任务中断/);
    await button(page,"按原材料调整").click();
    const original = await verify(page,"original",["段落 301 至 段落 320","晨班.docx"],[6,3,3],false);
    expect(original.ranges?.[original.ids[0]]).toEqual({from:301,to:320});
    expect(original.ranges?.[original.ids[1]]).toEqual({from:1,to:4});
    expect(original.saved).toEqual({...edited,saved:undefined});
    expect(original.older).toEqual({...spare,saved:undefined});
    const switches = button(page,"切换到此草稿");
    await expect(switches).toHaveCount(2);
    await expect(switches.first()).toHaveAccessibleDescription(/303–311/);
    await expect(switches.last()).toHaveAccessibleDescription(/备用.docx/);
    await switches.last().click();
    await expect(page.getByLabel(/备用.docx 用于出题/)).toBeChecked();
    await switches.last().click();
    expect(await read(page)).toEqual(original);
    await switches.first().click();
    const recent = await verify(page,"edited",["段落 303 至 段落 311","晨班.docx"],[1,2,0],false);
    expect(recent).toEqual({...edited,saved:original.older,older:{...original,saved:undefined,older:undefined}});
    await switches.first().click();
    const backup = await verify(page,"spare",["备用.docx"],[0,1,0],true);
    expect(backup).toEqual({...spare,saved:recent.older,older:original.saved});
    await shelf("新建试卷");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("周末.docx · 第 303–311 块");
    await expect(dialog).toContainText("单选 1 / 判断 2 / 填空 0");
    await shot(page,info,"confirm-"+width);
    await button(page,"取消").click();
    expect(await read(page)).toEqual(backup);
    await shelf("新建试卷");
    await button(page,"丢弃并继续").click();
    const empty = await verify(page,"new",[],[6,3,3],false);
    expect(empty.saved).toEqual(original.older);
    expect(empty.older).toEqual(recent.older);

    const tab = await page.context().newPage();
    await tab.setViewportSize(viewport);
    await tab.goto(origin);
    await counts(tab,3,1,2);
    await tab.getByLabel("先审考点").check();
    const settings = await read(tab);
    await tab.goto(task);
    await expect(button(tab,"回到当前草稿")).toBeVisible();
    await button(tab,"按原材料调整").click();
    await expect(tab.getByText(/未选材料 · 单选 3/)).toBeVisible();
    expect((await read(tab)).saved).toEqual(settings);
    await tab.reload();
    await button(tab,"切换到此草稿").click();
    const restored = await verify(tab,"settings",[],[3,1,2],true);
    expect(restored).toEqual({...settings,saved:recent.older});
    await writeFile(info.outputPath("sessionStorage.json"),JSON.stringify(snapshots,null,2));
    expect(trace.calls).toHaveLength(before);
    expect(trace.errors).toEqual([]);
  });
}

test("只改模式或只改题量也能换回", async ({page}) => {
  const trace = await workspace(page);
  trace.holdExtraction = true;
  await page.locator("input[type=file]").setInputFiles(await file("晨班",morning));
  await button(page,"一键出卷").click();
  await page.waitForURL(/#\/task\//);
  await page.reload();
  await expect(button(page,"继续任务")).toBeVisible();
  for (const manual of [true,false]) {
    const tab = await page.context().newPage();
    await tab.goto(origin);
    if (manual) await tab.getByLabel("先审考点").check();
    else await counts(tab,3,1,2);
    await tab.goto(page.url());
    await button(tab,"按原材料调整").click();
    await button(tab,"切换到此草稿").click();
    await tab.reload();
    await expect(tab.getByLabel("先审考点")).toBeChecked({checked:manual});
    await expect(tab.getByLabel("单选题数量")).toHaveValue(manual ? "6" : "3");
    await expect(tab.getByLabel(/用于出题/)).not.toBeChecked();
    await tab.close();
  }
  expect(trace.calls).toHaveLength(1);
  expect(trace.errors).toEqual([]);
});

for (const width of [390,1440]) {
  test(width + " 页底草稿保存失败，保留旧记录并可重试最新修改", async ({page},info) => {
    await page.setViewportSize({width,height:844});
    const trace = await workspace(page);
    const weekend = Array.from({length:420}, (_,i) => "周末第"+(i+1)+"组学员应向蓝队提交回执。");
    await page.locator("input[type=file]").setInputFiles([
      await file("周末",weekend),await file("晨班",morning),await file("备用",morning),
    ]);
    const summary = page.getByText(/已解析 420/);
    await summary.click();
    await page.getByLabel("起始块").fill("301");
    await page.getByLabel("期望结束块").fill("320");
    await summary.click();
    const count = page.getByLabel("判断题数量");
    const alert = page.getByRole("alert");
    const retry = button(page,"重试保存");
    const read = () => page.evaluate(() => sessionStorage.getItem("tiyin-demo-draft"));
    await expect(count).toHaveValue("3");
    const previous = await read();
    for (const recover of [false,true]) {
      await expect(count).toHaveValue("3");
      await expect(retry).toHaveCount(0);
      await page.evaluate(() => {
        window.scrollTo(0,document.body.scrollHeight);
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key,value) {
          if (key === "tiyin-demo-draft" && !document.body.dataset.restored)
            throw new DOMException("full","QuotaExceededError");
          write.call(this,key,value);
        };
      });
      await shot(page,info,"normal");
      await count.fill("7");
      await expect(count).toBeFocused();
      await expect(alert).toContainText("草稿未保存，刷新会丢失本次修改");
      for (const item of [alert,retry,count,button(page,"一键出卷")]) {
        await expect(item).toBeInViewport({ratio:1});
        expect(await item.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })).toBe(true);
      }
      await shot(page,info,"failed");
      await retry.click();
      await expect(alert).toContainText("重试失败");
      await expect(count).toHaveValue("7");
      expect(await read()).toBe(previous);
      await shot(page,info,"retry-failed");
      if (recover) {
        await count.fill("8");
        await page.evaluate(() => { document.body.dataset.restored = "yes"; });
        await expect(alert).toHaveCount(1);
        expect(await read()).toBe(previous);
        await retry.click();
        await expect(alert).toHaveCount(0);
        const saved = JSON.parse(previous!);
        saved.config.true_false = 8;
        expect(JSON.parse((await read())!)).toEqual(saved);
        await shot(page,info,"recovered");
      }
      await page.reload();
      await expect(count).toHaveValue(recover ? "8" : "3");
      await page.evaluate(() => window.scrollTo(0,document.body.scrollHeight));
      await shot(page,info,recover ? "restored" : "previous");
    }
    expect(trace.calls).toHaveLength(0);
    expect(trace.errors).toEqual([]);
  });
}

test("密集短段落按真实抽取提示词估算，超限不发请求", async ({page},info) => {
  const trace = await workspace(page);
  const rows = Array.from({length:450},(_,i) => "R"+String(i+1).padStart(4,"0")+" Confirm pass.");
  await page.locator("input[type=file]").setInputFiles(await file("逐条登记",rows));
  await counts(page,0,1,0);
  await expect(page.getByRole("alert")).toContainText("短段落过多");
  await expect(button(page,"一键出卷")).toBeDisabled();
  await page.locator(".doc-row summary").click();
  await page.getByLabel("期望结束块").fill("350");
  await page.locator(".doc-row summary").click();
  await expect(page.locator(".launch")).toContainText("抽取 5731");
  await shot(page,info,"dense");
  expect(trace.calls).toHaveLength(0);
  await button(page,"一键出卷").click();
  await expect(page.getByRole("heading",{name:"人工复核"})).toBeVisible();
  expect(trace.calls).toHaveLength(2);
  const [first] = trace.calls;
  expect(first.kind === "extraction" && first.blocks.map(b => b.text)).toEqual(rows.slice(0,350));
  expect(trace.errors).toEqual([]);
});
