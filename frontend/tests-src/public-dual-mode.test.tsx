import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSampleDocumentFile, SAMPLE_DOC_NAME } from "../src/public/sampleDoc";

vi.mock("mammoth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("mammoth")>();
  return {
    ...actual,
    default: {
      ...actual,
      convertToHtml: (input: { arrayBuffer?: ArrayBuffer; buffer?: Buffer }, options?: unknown) =>
        actual.convertToHtml(
          input.arrayBuffer && !input.buffer
            ? { buffer: Buffer.from(input.arrayBuffer) }
            : input,
          options as Parameters<typeof actual.convertToHtml>[1],
        ),
    },
    convertToHtml: (input: { arrayBuffer?: ArrayBuffer; buffer?: Buffer }, options?: unknown) =>
      actual.convertToHtml(
        input.arrayBuffer && !input.buffer
          ? { buffer: Buffer.from(input.arrayBuffer) }
          : input,
        options as Parameters<typeof actual.convertToHtml>[1],
      ),
  };
});

import { parseDocumentFile } from "../src/public/parse";
import { runMockAi } from "../src/public/mockAi";
import { DEMO_ENTRY_HREF, PRODUCTION_ENTRY_HREF, getPublicStorageKeys } from "../src/public/storageKeys";
import { validateQuestion } from "../src/public/validate";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("../src/demo/mode");
  vi.unstubAllGlobals();
});

describe("双模式同源存储隔离", () => {
  it("public 与 publicmock 的 IndexedDB 和 Web Storage 键完全不重叠", () => {
    const prod = getPublicStorageKeys(false);
    const demo = getPublicStorageKeys(true);

    expect(prod.dbName).toBe("ai-quiz-public");
    expect(prod.byokSettings).toBe("ai-quiz-byok-settings");
    expect(prod.byokSecret).toBe("ai-quiz-byok-key");
    expect(prod.byokProbe).toBe("ai-quiz-byok-probe");
    expect(prod.draft).toBe("tiyin-draft");
    expect(prod.pointCountsPrefix).toBe("point-counts:");

    expect(demo.dbName).toBe("ai-quiz-public-demo");
    expect(demo.byokSettings).toBe("ai-quiz-demo-byok-settings");
    expect(demo.byokSecret).toBe("ai-quiz-demo-byok-key");
    expect(demo.byokProbe).toBe("ai-quiz-demo-byok-probe");
    expect(demo.draft).toBe("tiyin-demo-draft");
    expect(demo.pointCountsPrefix).toBe("demo-point-counts:");

    const prodValues = Object.values(prod);
    const demoValues = Object.values(demo);
    for (const key of demoValues) {
      expect(prodValues).not.toContain(key);
    }
  });

  it("publicmock 模式下 store 与 aiClient 不读写正式版存储键", async () => {
    localStorage.setItem("ai-quiz-byok-settings", JSON.stringify({ model: "prod-model" }));
    localStorage.setItem("ai-quiz-byok-key", "sk-prod-1234567890");
    localStorage.setItem("ai-quiz-byok-probe", JSON.stringify({ fingerprint: "prod", at: "2026-12-20T00:00:00Z" }));

    vi.resetModules();
    vi.doMock("../src/demo/mode", () => ({
      isDemoMode: false,
      isPublicMode: true,
      isPublicMockAi: true,
    }));

    const storeMod = await import("../src/public/store");
    const aiMod = await import("../src/public/aiClient");

    expect(storeMod.getPublicDbName()).toBe("ai-quiz-public-demo");
    aiMod.saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "https://demo.example.com/v1",
      model: "demo-model",
      remember: true,
      api_key: "sk-demo-0000000000",
    });

    expect(localStorage.getItem("ai-quiz-demo-byok-key")).toBe("sk-demo-0000000000");
    expect(localStorage.getItem("ai-quiz-byok-key")).toBe("sk-prod-1234567890");
    expect(localStorage.getItem("ai-quiz-byok-settings")).toContain("prod-model");

    aiMod.resetByok();
    expect(localStorage.getItem("ai-quiz-demo-byok-key")).toBeNull();
    expect(localStorage.getItem("ai-quiz-demo-byok-settings")).toBeNull();
    expect(localStorage.getItem("ai-quiz-byok-key")).toBe("sk-prod-1234567890");
    expect(localStorage.getItem("ai-quiz-byok-probe")).toContain("prod");
  });
});

describe("免 Key 模拟版内置示例文档", () => {
  it("实时生成合法 DOCX，解析后包含正文与表格行且模拟出题校验通过", async () => {
    const file = await createSampleDocumentFile();
    expect(file.name).toBe(SAMPLE_DOC_NAME);
    expect(file.size).toBeGreaterThan(1000);

    const parsed = await parseDocumentFile("doc-sample", file);
    expect(parsed.blocks.length).toBeGreaterThanOrEqual(12);
    expect(parsed.blocks.some((b) => b.locator_kind === "docx_table_row")).toBe(true);
    expect(parsed.blocks.some((b) => b.locator_label.includes("一、适用范围与申请时限"))).toBe(true);

    const extraction = (await runMockAi({
      kind: "extraction",
      blocks: parsed.blocks.map((b) => ({ id: b.id, text: b.text })),
      quota: 12,
    })) as { points: { source_block_id: string; content: string }[] };
    expect(extraction.points.length).toBeGreaterThanOrEqual(12);

    const byId = new Map(parsed.blocks.map((b) => [b.id, b.text]));
    const first = extraction.points[0];
    const blockText = byId.get(first.source_block_id)!;
    for (const questionType of ["single_choice", "true_false", "fill_blank"] as const) {
      const raw = (await runMockAi({
        kind: "question",
        question_type: questionType,
        point_content: first.content,
        block_text: blockText,
        target_answer: questionType === "true_false" ? true : null,
      })) as {
        stem: string;
        options?: string[];
        answer?: string;
        answer_content?: string;
        acceptable_answers?: string[];
        explanation: string;
      };
      const validated = validateQuestion({
        question_type: questionType,
        stem: raw.stem,
        options: raw.options ?? null,
        answer: questionType === "single_choice" ? "A" : raw.answer ?? null,
        answer_content: raw.answer_content ?? null,
        acceptable_answers: raw.acceptable_answers ?? null,
        explanation: raw.explanation,
        target_answer: questionType === "true_false" ? true : null,
        point_content: first.content,
        block_text: blockText,
      });
      expect(validated.passed, `${questionType}: ${JSON.stringify(validated.issues)}`).toBe(true);
    }
  });
});

describe("双向入口渲染与桌面端隔离", () => {
  function stubWorkbenchFetch() {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      ),
    );
  }

  it("正式版渲染免 Key 模拟体验入口，不渲染内置示例按钮", async () => {
    window.history.replaceState(null, "", "#/prepare");
    window.scrollTo = vi.fn();
    stubWorkbenchFetch();

    vi.resetModules();
    vi.doMock("../src/demo/mode", () => ({
      isDemoMode: false,
      isPublicMode: true,
      isPublicMockAi: false,
    }));

    const { ToastProvider } = await import("../src/components/ui/toast");
    const { WorkflowProvider } = await import("../src/store");
    const { Workbench } = await import("../src/public/Workbench");

    render(
      <ToastProvider>
        <WorkflowProvider>
          <Workbench />
        </WorkflowProvider>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "准备出卷" })).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "免 Key 模拟体验" })).toHaveAttribute("href", DEMO_ENTRY_HREF);
    expect(screen.getByRole("link", { name: "先免 Key 体验完整流程" })).toHaveAttribute("href", DEMO_ENTRY_HREF);
    expect(screen.queryByRole("button", { name: "载入内置示例文档" })).not.toBeInTheDocument();
    expect(screen.queryByText("免 Key 模拟体验版")).not.toBeInTheDocument();
  });

  it("模拟体验版渲染身份标识、返回正式版链接和内置示例按钮", async () => {
    window.history.replaceState(null, "", "#/prepare");
    window.scrollTo = vi.fn();
    stubWorkbenchFetch();

    vi.resetModules();
    vi.doMock("../src/demo/mode", () => ({
      isDemoMode: false,
      isPublicMode: true,
      isPublicMockAi: true,
    }));

    const { ToastProvider } = await import("../src/components/ui/toast");
    const { WorkflowProvider } = await import("../src/store");
    const { Workbench } = await import("../src/public/Workbench");

    render(
      <ToastProvider>
        <WorkflowProvider>
          <Workbench />
        </WorkflowProvider>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "准备出卷" })).toBeInTheDocument();
    });
    expect(screen.getAllByText("免 Key 模拟体验版").length).toBeGreaterThanOrEqual(1);
    for (const link of screen.getAllByRole("link", { name: "使用自带 Key 正式版" })) {
      expect(link).toHaveAttribute("href", PRODUCTION_ENTRY_HREF);
    }
    expect(screen.getByRole("button", { name: "载入内置示例文档" })).toBeInTheDocument();
  });

  it("桌面端模式不渲染任何公开站双模式跳转或内置示例入口", async () => {
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/health")) {
          return Promise.resolve(
            new Response(JSON.stringify({ status: "ok", app: "AI出题精灵", version: "1.1.0", database: "ok" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }),
    );

    vi.resetModules();
    vi.doMock("../src/demo/mode", () => ({
      isDemoMode: false,
      isPublicMode: false,
      isPublicMockAi: false,
    }));

    const { default: App } = await import("../src/App");
    render(<App />);

    await waitFor(() => {
      expect(screen.queryByRole("link", { name: /免 Key/ })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: /自带 Key 正式版/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "载入内置示例文档" })).not.toBeInTheDocument();
  });
});
