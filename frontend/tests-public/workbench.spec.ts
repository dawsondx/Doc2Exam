import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

async function prepare(page: Page) {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(path.resolve("../backend/tests/fixtures/policy_text.docx"));
  await expect(page.getByLabel(/用于出题/)).toBeChecked();
  await page.getByLabel("单选题数量").fill("2");
  await page.getByLabel("判断题数量").fill("1");
  await page.getByLabel("填空题数量").fill("1");
  await page.getByRole("button", {name:"配置 AI 服务"}).click();
  await expect(page.getByRole("dialog")).toContainText("数据发送确认");
  await page.getByRole("button", {name:"同意并继续"}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("单选题数量")).toHaveValue("2");
  await expect(page.getByLabel(/用于出题/)).toBeChecked();
}

for (const width of [1440,768,390]) {
  test("一键出卷 · 复核原文与静态导航 " + width, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    const button = (name: string | RegExp) => page.getByRole("button",{name,exact:true});
    async function inspect(stage: string) {
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await page.screenshot({ path: info.outputPath(stage + "-" + width + ".png"), animations: "disabled" });
    }
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await prepare(page);
    await page.reload();
    await expect(button("一键出卷")).toBeEnabled();
    await inspect("prepare");
    await button("一键出卷").click();
    const cards = page.getByRole("list",{name:"题目列表"}).locator(":scope > li");
    await expect(cards).toHaveCount(4);
    const review = page.url();
    expect(review).toContain("#/review/");
    if (width === 1440) {
      const panel = page.getByLabel("原文对照");
      await expect(panel).toContainText("policy_text.docx");
      await expect(panel.locator("mark")).toBeVisible();
      await page.keyboard.press("j");
      await expect(panel).toContainText("第 2 题");
      await page.keyboard.press("k");
      await expect(panel).toContainText("第 1 题");
      await page.evaluate(() => scrollTo(0,0));
    } else {
      await button(/展开原文/).first().click();
      await expect(cards.first().locator("blockquote")).toBeVisible();
      await expect(cards.first().locator("blockquote mark")).toBeVisible();
    }
    await inspect("review");
    await button(/03.*导出/).click();
    await expect(button(/导出 Word/)).toBeDisabled();
    await expect(page.getByText(/请返回审校处理/)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(review);
    await button("批量通过待复核").click();
    await button("确认通过").click();
    await button("下一步:导出").click();
    await page.getByLabel("试卷标题").fill("制度培训测试");
    await button(/导出 Word/).click();
    await expect(page.getByRole("link",{name:/答案版/})).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link",{name:/题目版/})).toBeVisible();
    await inspect("export");
    if (width < 1151) await button("文档与历史").click();
    await expect(page.getByRole("list",{name:"历史试卷列表"}).getByRole("button")).toHaveCount(1);
    await expect(page.getByRole("list",{name:"历史试卷列表"})).toContainText("制度培训测试");
    await button("新建试卷").click();
    await page.reload();
    await expect(page.getByLabel(/用于出题/)).not.toBeChecked();
    await expect(button("一键出卷")).toBeDisabled();
    await page.getByLabel(/用于出题/).check();
    await page.getByLabel("先审考点").check();
    await page.getByLabel("单选题数量").fill("1");
    await page.getByLabel("判断题数量").fill("1");
    await page.getByLabel("填空题数量").fill("1");
    await button("抽取考点").click();
    await expect(button("生成 3 题")).toBeEnabled();
    await page.reload();
    await expect(button("生成 3 题")).toBeEnabled();
    await inspect("points");
    await button("生成 3 题").click();
    await expect(cards).toHaveCount(3);
    expect(page.url()).not.toBe(review);
    await button("批量通过待复核").click();
    await button("确认通过").click();
    await button("下一步:导出").click();
    await button(/导出 Word/).click();
    await expect(page.getByRole("link",{name:/题目版/})).toBeVisible();
    await page.goto(review);
    await page.reload();
    await expect(cards).toHaveCount(4);
    await expect(page.getByRole("heading",{name:"制度培训测试"})).toBeVisible();
    await page.goto("/#/review/missing");
    await expect(page.getByRole("alert")).toContainText("试卷不存在");
    await page.goto("/");
    await expect(page.getByRole("heading",{name:"准备出卷"})).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("考点不足直接调整，授权撤销与恢复不重抽", async ({page}) => {
  await prepare(page);
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.getByLabel("单选题数量").fill("15");
  await page.getByLabel("判断题数量").fill("15");
  await expect(button("一键出卷")).toBeDisabled();
  await page.getByLabel("填空题数量").fill("0");
  await button("一键出卷").click();
  await expect(page.getByRole("alert")).toContainText(/还差 \d+ 个考点/);
  await page.getByLabel("单选题数量").fill("2");
  await page.getByLabel("判断题数量").fill("1");
  await button("AI 配置").click();
  await button("撤销授权").click();
  await expect(button("同意并继续")).toBeVisible();
  await button("关闭配置").click();
  await button("配置 AI 服务").click();
  await button("同意并继续").click();
  await button("生成 3 题").click();
  await expect(page.getByRole("list",{name:"题目列表"}).locator(":scope > li")).toHaveCount(3);
  const tasks = await page.evaluate(async () => (await (await fetch("/api/jobs")).json()).items);
  expect(tasks).toHaveLength(2);
});
