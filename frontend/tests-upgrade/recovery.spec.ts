import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Document, Packer, Paragraph } from "docx";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AiTask } from "../src/public/model";

// 两版均使用未压缩的 publicmock 构建。完全在浏览器路由中切换，保留同源 IndexedDB。
const origin = "http://127.0.0.1:49271";
test.setTimeout(60000);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact:true });
async function workspace(page: Page, legacy = false) {
  const calls: AiTask[] = [];
  const errors: string[] = [];
  const state = {legacy, hold:false, calls, errors};
  page.context().on("page", watch);
  function watch(p: Page) {
    p.on("pageerror", e => errors.push(e.message));
    p.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  }
  watch(page);
  await page.context().exposeFunction("observeMock", (task: AiTask) => {
    calls.push(task);
    return state.hold && task.kind === "question";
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
for (const stage of ["points","interrupted","short","exported"]) {
  test("177e196 同源升级 " + stage, async ({page},info) => {
    await page.setViewportSize({width:1440,height:950});
    const trace = await workspace(page,true);
    const safe = stage === "short";
    const lines = Array.from({length:30}, (_,i) =>
      ("G"+(i+1)+" 负责管理第"+(i+1)+"组物资并上报。").padEnd(799,"核"));
    lines.push(("G31 负责人须在离场前清点全部出勤人员。".padEnd(30,"甲")+"OUTSIDE-31 保密模拟句。").padEnd(800,"乙"));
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
    if (stage === "exported") {
      await button(page,"批量通过待复核").click();
      await button(page,"确认通过").click();
      await button(page,"下一步:导出").click();
      await button(page,/导出 Word/).click();
      await expect(page.getByRole("link",{name:/答案版/})).toBeVisible();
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
      for (const name of ["题目版","答案版"]) {
        const download = page.waitForEvent("download");
        await page.getByRole("link",{name:new RegExp(name)}).first().click();
        await (await download).saveAs(info.outputPath("历史"+name+".docx"));
      }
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
  await btn("回到之前的草稿").click();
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
