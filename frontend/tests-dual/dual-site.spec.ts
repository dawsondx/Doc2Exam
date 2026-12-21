import { expect, test, type Page } from "@playwright/test";
import type { PublicState } from "../src/public/model";

const PROD_KEYS = {
  dbName: "ai-quiz-public",
  settings: "ai-quiz-byok-settings",
  secret: "ai-quiz-byok-key",
  probe: "ai-quiz-byok-probe",
  draft: "tiyin-draft",
} as const;

const DEMO_DB = "ai-quiz-public-demo";

async function seedProductionState(page: Page) {
  await page.evaluate(async (keys) => {
    localStorage.setItem(
      keys.settings,
      JSON.stringify({
        preset: "deepseek",
        protocol: "openai",
        base_url: "https://api.example.com/v1",
        model: "deepseek-chat",
        remember: true,
        concurrency: 3,
      }),
    );
    localStorage.setItem(keys.secret, "sk-prod-sentinel-key-987654");
    localStorage.setItem(
      keys.probe,
      JSON.stringify({
        fingerprint: "byok:openai:https://api.example.com/v1:deepseek-chat",
        at: "2026-12-20T00:00:00.000Z",
      }),
    );
    sessionStorage.setItem(
      keys.draft,
      JSON.stringify({
        ids: ["doc-prod-sentinel"],
        config: { single_choice: 5, true_false: 2, fill_blank: 1 },
        manual: true,
      }),
    );

    const state: PublicState = {
      version: 1,
      documents: [
        {
          dto: {
            id: "doc-prod-sentinel",
            original_name: "正式版保密制度.docx",
            media_type: "docx",
            size_bytes: 1024,
            page_count: null,
            block_count: 1,
            parse_status: "ready",
            parse_error: null,
            created_at: "2026-12-20T00:00:00.000Z",
            material: [
              {
                ordinal: 1,
                locator_kind: "docx_paragraph",
                locator_label: "段落 1",
                page_number: null,
                chars: 20,
                preview: "正式版保密制度示例内容，用于验证隔离。",
              },
            ],
          },
          blocks: [
            {
              id: "blk-prod-sentinel",
              document_id: "doc-prod-sentinel",
              ordinal: 1,
              locator_kind: "docx_paragraph",
              locator_label: "段落 1",
              page_number: null,
              text: "正式版保密制度示例内容，用于验证隔离。",
              normalized_text: "正式版保密制度示例内容用于验证隔离",
              estimated_tokens: 18,
            },
          ],
        },
      ],
      jobs: [],
      points: [],
      quizzes: [],
      exports: {},
      consents: {},
    };

    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(keys.dbName, 2);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("workspace")) db.createObjectStore("workspace");
        if (!db.objectStoreNames.contains("export_blobs")) db.createObjectStore("export_blobs");
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("workspace", "readwrite");
        tx.objectStore("workspace").put(state, "state");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
  }, PROD_KEYS);
}

async function readProdStorageSnapshot(page: Page) {
  return page.evaluate(async (keys) => {
    const dbDocNames = await new Promise<string[]>((resolve, reject) => {
      const open = indexedDB.open(keys.dbName, 2);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("workspace", "readonly");
        const req = tx.objectStore("workspace").get("state");
        req.onsuccess = () => {
          const state = req.result as PublicState | undefined;
          db.close();
          resolve((state?.documents ?? []).map((doc) => doc.dto.original_name));
        };
        req.onerror = () => {
          db.close();
          reject(req.error);
        };
      };
    });
    return {
      settings: localStorage.getItem(keys.settings),
      secret: localStorage.getItem(keys.secret),
      probe: localStorage.getItem(keys.probe),
      draft: sessionStorage.getItem(keys.draft),
      dbDocNames,
    };
  }, PROD_KEYS);
}

test("site-dist 双入口联调 · 双向跳转、示例全流程与正式版存储零污染", async ({ page }) => {
  const errors: string[] = [];
  const failedRequests: string[] = [];

  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 400 && new URL(res.url()).hostname === "127.0.0.1") {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );

  // 1. 打开根路径自带 Key 正式版，写入哨兵数据，确认无溢出并检查入口链接
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "准备出卷" })).toBeVisible();
  const headerDemoLink = page.locator("header").getByRole("link", { name: "免 Key 模拟体验" });
  await expect(headerDemoLink).toHaveAttribute("href", "./demo/#/prepare");
  await expect(page.getByRole("button", { name: "载入内置示例文档" })).toHaveCount(0);

  await seedProductionState(page);
  await page.reload();
  await expect(page.getByRole("main").getByText("正式版保密制度.docx")).toBeVisible();
  const beforeSnapshot = await readProdStorageSnapshot(page);
  expect(beforeSnapshot.dbDocNames).toEqual(["正式版保密制度.docx"]);
  expect(beforeSnapshot.secret).toBe("sk-prod-sentinel-key-987654");

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 960 });

  // 2. 从正式版一键跳转到免 Key 模拟体验版 /demo/
  await headerDemoLink.click();
  await expect(page).toHaveURL(/\/demo\/#\/prepare$/);
  await expect(page.locator("header").getByText("免 Key 模拟体验版")).toBeVisible();
  const backToProdLink = page.locator("header").getByRole("link", { name: "使用自带 Key 正式版" });
  await expect(backToProdLink).toHaveAttribute("href", "../#/prepare");

  // 验证 /demo/ 看不到正式版文档，也不继承正式版 Key/草稿
  await expect(page.getByText("正式版保密制度.docx")).toHaveCount(0);
  await expect(page.getByLabel("单选题数量")).toHaveValue("6");

  // 3. 在 /demo/ 一键载入内置示例文档，走通出题 -> 审校 -> 导出双 Word 全流程
  await page.getByRole("button", { name: "载入内置示例文档" }).click();
  await expect(page.getByLabel("展具借用管理办法（示例）.docx 用于出题")).toBeChecked();
  await page.getByLabel("单选题数量").fill("2");
  await page.getByLabel("判断题数量").fill("1");
  await page.getByLabel("填空题数量").fill("1");

  await page.getByRole("button", { name: "配置 AI 服务" }).click();
  await expect(page.getByText("本地模拟 AI 模式")).toBeVisible();
  await page.getByRole("button", { name: "同意并继续" }).click();

  await page.getByRole("button", { name: "一键出卷", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/#\/review\//);
  const cards = page.getByRole("list", { name: "题目列表" }).locator(":scope > li");
  await expect(cards).toHaveCount(4);

  await page.getByRole("button", { name: "批量通过待复核", exact: true }).click();
  await page.getByRole("button", { name: "确认通过", exact: true }).click();
  await page.getByRole("button", { name: "下一步:导出", exact: true }).click();
  await page.getByLabel("试卷标题").fill("示例双入口体验卷");
  await page.getByRole("button", { name: /导出 Word/ }).click();
  await expect(page.getByRole("link", { name: /题目版/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /答案版/ })).toBeVisible();

  // 检查三档宽度零横向溢出
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 960 });

  // 验证数据库列表已物理分离
  const dbNames = await page.evaluate(async () => {
    const list = await indexedDB.databases();
    return list.map((db) => db.name).filter(Boolean);
  });
  expect(dbNames).toContain(PROD_KEYS.dbName);
  expect(dbNames).toContain(DEMO_DB);

  // 4. 从 /demo/ 一键切回正式版 /，验证零污染
  await backToProdLink.click();
  await expect(page).toHaveURL(/\/#\/prepare$/);
  await expect(page.locator("header").getByRole("link", { name: "免 Key 模拟体验" })).toBeVisible();
  await expect(page.locator("header").getByText("免 Key 模拟体验版")).toHaveCount(0);
  await expect(page.getByRole("main").getByText("正式版保密制度.docx")).toBeVisible();
  await expect(page.getByText("展具借用管理办法（示例）.docx")).toHaveCount(0);
  await expect(page.getByText("示例双入口体验卷")).toHaveCount(0);

  const afterSnapshot = await readProdStorageSnapshot(page);
  expect(afterSnapshot).toEqual(beforeSnapshot);

  // 5. 验证 /demo（无尾斜杠）也能重定向并正常加载
  await page.goto("/demo");
  await expect(page).toHaveURL(/\/demo\/$/);
  await expect(page.locator("header").getByText("免 Key 模拟体验版")).toBeVisible();

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});
