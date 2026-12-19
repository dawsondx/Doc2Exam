import { expect, test } from "@playwright/test";
import { Document, Packer, Paragraph } from "docx";

async function policy(name: string, lines: string[]) {
  const doc = new Document({ sections: [{ children: lines.map(text => new Paragraph(text)) }] });
  return { name, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from(await (await Packer.toBlob(doc)).arrayBuffer()) };
}

test("窄屏选材 · 范围、顺序、刷新和键盘操作，调整后只使用指定原文", async ({page}, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  const btn = (name:string|RegExp) => page.getByRole("button", {name,exact:true});
  const materials = page.locator(".doc-row");
  const long = materials.filter({hasText:"培训管理办法.docx"});
  const short = materials.filter({hasText:"访客登记.docx"});
  const lines = Array.from({length:100},(_,i) =>
    ("第" + (i+1) + "条 值班人员必须核对第" + (i+1) + "组器材记录。").padEnd(749, "核实器材登记和签字情况，") + "。");
  await page.locator("input[type=file]").setInputFiles([
    await policy("培训管理办法.docx", lines),
    await policy("访客登记.docx", ["接待人员负责核对访客证件并登记到访时间。"]),
  ]);
  await expect(long).toContainText("仅解析至段落 80");
  await expect(long).toContainText("段落 1 至 段落 32");
  await expect(short).toContainText("未纳入");
  await btn("配置 AI 服务").press("Enter");
  await btn("同意并继续").press("Enter");
  await expect(btn("一键出卷")).toBeDisabled();
  await btn(/优先使用/).press("Enter");
  await expect(materials.first()).toContainText("访客登记.docx");
  await expect(long).toContainText("段落 1 至 段落 31");
  await expect(btn("一键出卷")).toBeEnabled();
  await long.locator("summary").press("Enter");
  await btn("本次到第 31 块").press("Enter");
  await expect(long).toContainText("本次纳入 · 段落 31");
  await btn("下一块").press("Enter");
  await expect(long).toContainText("未纳入 · 段落 32");
  await btn("改从第 32 块开始").press("Enter");
  await expect(long).toContainText("本次纳入 · 段落 32");
  const end = page.getByLabel("期望结束块");
  await end.fill("31");
  await expect(btn("一键出卷")).toBeDisabled();
  await end.fill("32");
  await expect(long).toContainText("本次使用 · 段落 32");
  for (const width of [1440,768,390]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0);
    await long.locator("summary").evaluate(e => e.scrollIntoView({block:"start"}));
    await page.screenshot({path:info.outputPath("range-" + width + ".png"),animations:"disabled"});
  }
  await short.getByRole("checkbox").press("Space");
  await page.getByLabel("先审考点").press("Space");
  await page.getByLabel("单选题数量").fill("0");
  await page.getByLabel("判断题数量").fill("1");
  await page.getByLabel("填空题数量").fill("0");
  await btn("AI 配置").press("Enter");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(short.getByRole("checkbox")).not.toBeChecked();
  await expect(long).toContainText("本次使用 · 段落 32");
  await btn("抽取考点").press("Enter");
  await expect(page.locator(".point").first()).toContainText("段落 32");
  await expect(page.locator(".point summary")).toHaveText([/段落 32/, /段落 32/]);
  await btn("返回准备").press("Enter");
  await long.locator("summary").press("Enter");
  await page.getByLabel("起始块").fill("31");
  await end.fill("31");
  await btn("抽取考点").press("Enter");
  await expect(page.locator(".point summary")).toHaveText([/段落 31/, /段落 31/]);
  await btn("生成 1 题").press("Enter");
  await btn(/展开原文/).first().press("Enter");
  await expect(page.locator("blockquote").first()).toContainText("第31条");
  await expect(page.locator("blockquote").first()).not.toContainText("第32条");
  expect(errors).toEqual([]);
});
