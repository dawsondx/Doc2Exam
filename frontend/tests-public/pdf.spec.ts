import { expect, test } from "@playwright/test";
import path from "node:path";

const fixture = (name: string) => path.resolve("../backend/tests/fixtures", name);

test("浏览器禁止启动解析组件时提示恢复步骤", async ({ page }) => {
  await page.route("/", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: {
      ...response.headers(), "content-security-policy": "worker-src 'none'; script-src 'self' 'unsafe-inline'",
    } });
  });
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles(fixture("policy_text.pdf"));
  await expect(page.locator(".doc-row")).toContainText("PDF 解析组件未能启动");
  await expect(page.locator(".doc-row")).toContainText("刷新页面");
});

test("准备页就绪后断开服务，首次选择和再次选择 PDF 均可解析", async ({ page }) => {
  await page.goto("/");
  const input = page.locator("input[type=file]");
  await input.waitFor({ state: "attached" });
  await page.context().setOffline(true);
  await input.setInputFiles(fixture("policy_text.pdf"));
  const row = page.locator(".doc-row").filter({ hasText: "policy_text.pdf" });
  await expect(row).toContainText("共 5 页 · 已解析 5 块");
  await row.locator("summary").click();
  await expect(row).toContainText("第 1 页");
  await expect(row.locator(".range-panel p")).not.toBeEmpty();
  await input.setInputFiles(fixture("bench_20p.pdf"));
  await expect(page.locator(".doc-row").filter({ hasText: "bench_20p.pdf" })).toContainText("共 20 页");
});

test("加密、无文字和无效 PDF 分别给出处理办法", async ({ page }) => {
  await page.goto("/");
  const input = page.locator("input[type=file]");
  await input.setInputFiles([fixture("encrypted.pdf"), fixture("scanned.pdf")]);
  const row = (name: string) => page.locator(".doc-row").filter({ hasText: name });
  await expect(row("encrypted.pdf")).toContainText("解除密码");
  await expect(row("scanned.pdf")).toContainText("OCR");
  await input.setInputFiles({ name: "invalid.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid") });
  await expect(row("invalid.pdf")).toContainText("重新导出");
});
