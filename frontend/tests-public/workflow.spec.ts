import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import type { PublicState } from "../src/public/model";

// 重建退出时保留在 IndexedDB 的未完成任务，刷新走真实恢复逻辑。
async function interrupt(page: Page, type: "extraction" | "generation") {
  await page.evaluate((type) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("ai-quiz-public-demo");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("workspace", "readwrite");
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore("workspace");
      const read = store.get("state");
      read.onsuccess = () => {
        const state: PublicState = read.result;
        const job = state.jobs.find((j) => j.job_type === type)!;
        job.status = "running";
        job.finished_at = null;
        if (type === "extraction") {
          state.points = [];
          job.current = 0;
        } else {
          const q = state.quizzes[0].questions!.at(-1)!;
          q.stem = null;
          q.validation_state = "pending";
          job.payload.completed_slots = job.payload.completed_slots!.filter((n) => n !== q.slot_number);
          job.current = job.total - 1;
        }
        store.put(state, "state");
      };
    };
  }), type);
  await page.reload();
  await page.getByRole("button", { name: "继续任务", exact: true }).click();
}

test("公开版 Mock · 断点恢复、编辑、补题、原位重生成和严格导出", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("AI 配置").click();
  await expect(page.getByText("本地模拟 AI 模式")).toBeVisible();
  await button("同意并继续").click();
  await expect(page.getByRole("heading", { name: "准备出卷" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(path.resolve("../backend/tests/fixtures/policy_text.docx"));
  const useDoc = page.getByLabel("用于出题");
  await expect(useDoc).toBeChecked();
  await useDoc.uncheck();
  await expect(button("一键出卷")).toBeDisabled();
  await expect(page.getByText(/请至少勾选 1 份文档/).first()).toBeVisible();
  await useDoc.check();
  await page.getByLabel("先审考点").check();
  await page.getByLabel("单选题数量").fill("2");
  await page.getByLabel("判断题数量").fill("1");
  await page.getByLabel("填空题数量").fill("1");
  await button("抽取考点").click();
  await expect(page.getByRole("heading", {name:"选择考点"})).toBeVisible();
  await interrupt(page, "extraction");
  await button("清空当前筛选").click();
  await expect(page.getByRole("alert")).toContainText("还差 4 个考点");
  await expect(button("生成 4 题")).toBeDisabled();
  await button("全选当前筛选").click();
  await button("生成 4 题").click();
  await expect(page.getByRole("heading", { name: "人工复核" })).toBeVisible();
  await interrupt(page, "generation");
  const cards = page.getByRole("list", { name: "题目列表" }).locator(":scope > li");
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toContainText("调用 1 次");
  await expect(cards.last()).toContainText("调用 2 次");
  await button("编辑").first().click();
  await page.getByRole("radio", { name: "将选项 D 设为正确答案" }).check();
  await page.getByLabel("选项 D", { exact: true }).fill("新答案");
  await button(/保存.*重新校验/).click();
  await expect(cards.first()).toContainText("D. 新答案");
  await expect(cards.first()).toContainText("校验通过");
  await button("驳回").first().click();
  await expect(button("继续补题")).toBeVisible();
  await button("继续补题").click();
  await expect(cards.first()).toContainText("调用 2 次");
  await expect(button("继续补题")).toHaveCount(0);
  await button("删除").nth(2).click();
  await button("确认删除").click();
  await button("手动填写").click();
  await expect(button(/保存.*重新校验/)).toBeDisabled();
  await page.getByLabel(/关联考点/).selectOption({ index: 1 });
  await page.getByLabel("题干", { exact: true }).fill("解析与出处均包含这条规定。");
  await page.getByLabel("解析", { exact: true }).fill("请结合原文核实具体规定。");
  await button(/保存.*重新校验/).click();
  await expect(cards.nth(2)).toContainText("展开原文");
  await cards.nth(2).click();
  await expect(page.getByLabel("原文对照")).toContainText("policy_text.docx");
  const pending = page.getByRole("group", { name: "题目状态筛选" }).getByRole("button", { name: /待复核/ });
  await pending.click();
  const regenerate = button("重新生成").nth(1);
  await regenerate.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await regenerate.click();
  await expect(cards.nth(1)).toContainText("正在重新生成");
  await expect(cards.nth(1)).toContainText("调用 2 次");
  await expect(pending).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(5);
  await button("批量通过待复核").click();
  await expect(page.getByRole("dialog")).toContainText("一次通过 4 道");
  await page.keyboard.press("Escape");
  await expect(button("下一步:导出")).toBeDisabled();
  await button("批量通过待复核").click();
  await button("确认通过").click();
  await button("下一步:导出").click();
  await button(/导出 Word/).first().click();
  for (const name of ["题目版", "答案版"]) {
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: new RegExp(name) }).first().click();
    await (await download).saveAs(info.outputPath(name + ".docx"));
  }
  await page.reload();
  await expect(page.getByRole("list", { name: "历史试卷列表" })).toContainText("policy_text");
  await expect(page.getByRole("link", { name: /题目版/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
