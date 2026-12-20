import { inflateRawSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuizRecordDto } from "../src/types/api";
import { buildExportBlob, buildExportPreview } from "../src/public/exportDocx";
import { sanitizeXmlText } from "../src/public/text";

const pdfMocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  OPS: {
    paintImageXObject: 85,
    paintInlineImageXObject: 86,
  },
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "mock-worker.js" },
  OPS: pdfMocks.OPS,
  getDocument: pdfMocks.getDocument,
}));

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?raw", () => ({
  default: "// mock worker",
}));

import { parseDocumentFile } from "../src/public/parse";

/** 轻量级 ZIP 读取器：从真实 .docx Blob 中解压指定条目文本。 */
async function extractZipEntryUtf8(blob: Blob, targetName: string): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // 定位 End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是合法 ZIP/DOCX 文件");
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");

  let offset = cdOffset;
  while (offset < cdOffset + cdSize) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    if (name === targetName) {
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);
      const raw = method === 0 ? slice : inflateRawSync(slice);
      return decoder.decode(raw);
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`ZIP 中未找到条目：${targetName}`);
}

function hasIllegalXmlChar(xml: string): boolean {
  for (let i = 0; i < xml.length; i += 1) {
    const code = xml.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = xml.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function makeQuiz(overrides: Partial<QuizRecordDto> = {}): QuizRecordDto {
  return {
    id: "quiz-1",
    title: "旧自定义标题",
    status: "ready",
    question_config: { single_choice: 0, true_false: 1, fill_blank: 1 },
    ai_profile_name: "测试",
    model_name: "mock",
    seed: 1,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    documents: ["制度\u0001规范\u000c.pdf"],
    questions: [
      {
        id: "q-1",
        quiz_record_id: "quiz-1",
        slot_number: 1,
        question_type: "true_false",
        knowledge_point_id: "p-1",
        stem: "接报后应在\u000130分钟\u000b内完成核实\n并按流程上报\u001f。",
        options: null,
        answer: "正确",
        acceptable_answers: null,
        explanation: "原文\u0002规定\uD800明确为30分钟\n第二行说明。",
        validation_state: "passed",
        validation_issues: [],
        review_state: "approved",
        attempt_count: 1,
        source: {
          document_name: "制度规范.pdf",
          point_content: "30分钟内上报",
          locator_label: "第 1 页",
          block_text: "原始条款\u0000\u0008\u000B\u000C\u001F\uFFFE内容\n第二行原文😀",
          page_number: 1,
        },
      },
      {
        id: "q-2",
        quiz_record_id: "quiz-1",
        slot_number: 2,
        question_type: "fill_blank",
        knowledge_point_id: "p-2",
        stem: "值班员应在____内完成交接\n并签字确认。",
        options: null,
        answer: "15分钟",
        acceptable_answers: ["一刻钟"],
        explanation: "交接时限为15分钟。",
        validation_state: "passed",
        validation_issues: [],
        review_state: "approved",
        attempt_count: 1,
        source: {
          document_name: "制度规范.pdf",
          point_content: "15分钟交接",
          locator_label: "第 2 页",
          block_text: "值班员应在15分钟内完成交接并签字确认。",
          page_number: 2,
        },
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  pdfMocks.getDocument.mockReset();
});

describe("exportDocx XML 1.0 合法性、动态序号与标题重置", () => {
  it("真实生成的题目版与答案版 .docx 解压后 word/document.xml 无非法控制字符且合法可解析", async () => {
    const quiz = makeQuiz();
    for (const kind of ["student", "answer"] as const) {
      const blob = await buildExportBlob(quiz, kind);
      const xml = await extractZipEntryUtf8(blob, "word/document.xml");
      expect(hasIllegalXmlChar(xml)).toBe(false);
      // 合法的 UTF-16 代理对（emoji）应保留，孤立代理项应移除
      if (kind === "answer") {
        expect(xml).toContain("😀");
        expect(xml).toContain("原始条款内容");
      }
      // 多行文本应转为 <w:br/>
      expect(xml).toContain("<w:br/>");
      // 使用 XML 解析器校验无 parsererror
      const parsed = new DOMParser().parseFromString(xml, "application/xml");
      expect(parsed.querySelector("parsererror")).toBeNull();
    }
  });

  it("缺少某题型时大标题动态按「一、二」连续编号，不跳号也不以「二、」开头", async () => {
    const noSingle = makeQuiz();
    const preview1 = buildExportPreview(noSingle, "student");
    expect(preview1.lines.filter((l) => l.role === "section").map((l) => l.text)).toEqual([
      "一、判断题",
      "二、填空题",
    ]);

    const blob = await buildExportBlob(noSingle, "student");
    const xml = await extractZipEntryUtf8(blob, "word/document.xml");
    expect(xml).toContain("一、判断题");
    expect(xml).toContain("二、填空题");
    expect(xml).not.toContain("三、填空题");

    // 缺少判断题：单选 + 填空 -> 一、单选题 / 二、填空题
    const noTf = makeQuiz({
      question_config: { single_choice: 1, true_false: 0, fill_blank: 1 },
      questions: [
        {
          ...noSingle.questions![0],
          question_type: "single_choice",
          stem: "值班接报应在多长时间内上报？",
          options: ["10分钟", "30分钟", "1小时", "2小时"],
          answer: "B",
        },
        noSingle.questions![1],
      ],
    });
    const preview2 = buildExportPreview(noTf, "student");
    expect(preview2.lines.filter((l) => l.role === "section").map((l) => l.text)).toEqual([
      "一、单选题",
      "二、填空题",
    ]);
  });

  it("显式传入空标题清空自定义标题并恢复默认标题", () => {
    const quiz = makeQuiz({ title: "制度培训测试" });
    expect(buildExportPreview(quiz, "student").title).toBe("制度培训测试");
    expect(buildExportPreview(quiz, "student", { title: "" }).title).toBe("AI出题精灵 · 试题");
    expect(buildExportPreview(quiz, "answer", { title: "" }).title).toBe(
      "AI出题精灵 · 试题（答案版）",
    );
  });

  it("sanitizeXmlText 保留合法换行制表符和代理对，剥离控制字符与孤立代理项", () => {
    const dirty = "A\u0000\u0001\u0008\t\n\r\u000B\u000C\u001F\uFFFE\uFFFF\uD800\uDC00\uD800B\uDC00C";
    expect(sanitizeXmlText(dirty)).toBe("A\t\n\r\uD800\uDC00BC");
  });
});

describe("parseDocumentFile PDF 扫描件判定与控制字符清洗", () => {
  function mockPdf(pages: { text: string; fnArray: number[] }[]) {
    pdfMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: pages.length,
        getPage: async (pageNum: number) => ({
          getTextContent: async () => ({
            items: [{ str: pages[pageNum - 1].text, hasEOL: true }],
          }),
          getOperatorList: async () => ({
            fnArray: pages[pageNum - 1].fnArray,
          }),
        }),
      }),
      destroy: vi.fn(),
    });
  }

  it("纯文字短 PDF（无图像绘制指令）不被误判为扫描件，且控制字符在入口清洗", async () => {
    mockPdf([
      { text: "第一章\u0001总则\u000B\u000C", fnArray: [1, 2, 3] },
      { text: "第二章\u001F职责", fnArray: [1, 2] },
    ]);
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "short.pdf", {
      type: "application/pdf",
    });
    const result = await parseDocumentFile("doc-short", file);
    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[0].text).toBe("第一章总则");
    expect(result.blocks[1].text).toBe("第二章职责");
  });

  it("低文本且包含图像对象的 PDF 正确识别为扫描件", async () => {
    mockPdf([
      { text: "", fnArray: [pdfMocks.OPS.paintImageXObject] },
      { text: "1", fnArray: [pdfMocks.OPS.paintInlineImageXObject] },
    ]);
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "scan.pdf", {
      type: "application/pdf",
    });
    await expect(parseDocumentFile("doc-scan", file)).rejects.toMatchObject({
      code: "SCANNED_PDF_UNSUPPORTED",
    });
  });

  it("不支持的扩展名返回 UNSUPPORTED_FILE_TYPE", async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    await expect(parseDocumentFile("doc-txt", file)).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE_TYPE",
    });
  });
});
