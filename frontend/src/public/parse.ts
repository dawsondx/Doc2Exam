import * as pdfjs from "pdfjs-dist";
import pdfWorkerSource from "pdfjs-dist/build/pdf.worker.min.mjs?raw";
import mammoth from "mammoth";
import { EngineError, PUBLIC_LIMITS, type SourceBlock } from "./model";
import { sanitizeXmlText, splitDocxItem, splitPdfPage } from "./text";

const PDF_IMAGE_OPS = new Set<number>(
  [
    pdfjs.OPS?.paintImageXObject,
    pdfjs.OPS?.paintInlineImageXObject,
    pdfjs.OPS?.paintImageMaskXObject,
    pdfjs.OPS?.paintImageXObjectRepeat,
    pdfjs.OPS?.paintInlineImageXObjectGroup,
    pdfjs.OPS?.paintImageMaskXObjectRepeat,
    pdfjs.OPS?.paintImageMaskXObjectGroup,
    (pdfjs.OPS as Record<string, number> | undefined)?.paintJpegXObject,
  ].filter((op): op is number => typeof op === "number"),
);

async function pdfPageHasImage(page: pdfjs.PDFPageProxy): Promise<boolean> {
  try {
    const opList = await page.getOperatorList();
    return opList.fnArray.some((fn) => PDF_IMAGE_OPS.has(fn));
  } catch {
    return false;
  }
}

export interface ParseResult {
  blocks: SourceBlock[];
  pageCount: number | null;
  truncated: boolean;
  preview: string;
}

interface DocxItem {
  text: string;
  locatorKind: string;
  label: string;
  headingPath: string[];
}

function capBlocks(blocks: SourceBlock[]): { blocks: SourceBlock[]; truncated: boolean } {
  let chars = 0;
  let truncated = false;
  const kept: SourceBlock[] = [];
  for (const block of blocks) {
    if (chars >= PUBLIC_LIMITS.maxDocumentChars) {
      truncated = true;
      break;
    }
    const remaining = PUBLIC_LIMITS.maxDocumentChars - chars;
    if (block.text.length > remaining) {
      truncated = true;
      break;
    }
    kept.push(block);
    chars += block.text.length;
  }
  return { blocks: kept, truncated };
}

async function extractPdf(documentId: string, buffer: ArrayBuffer): Promise<ParseResult> {
  let task: pdfjs.PDFDocumentLoadingTask | undefined;
  try {
    // Keep one script URL for the page. The preview server may stop before the first upload.
    pdfjs.GlobalWorkerOptions.workerSrc ||= URL.createObjectURL(
      new Blob([pdfWorkerSource], { type: "text/javascript" }),
    );
    task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
    const document = await task.promise;
    const totalPages = document.numPages;
    const pageLimit = Math.min(totalPages, PUBLIC_LIMITS.maxPdfPages);
    const blocks: SourceBlock[] = [];
    let lowTextPages = 0;
    let lowTextWithImage = 0;
    let pagesRead = 0;

    for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      pagesRead = pageNumber;
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = "";
      for (const item of content.items) {
        const textItem = item as { str?: string; hasEOL?: boolean };
        if (typeof textItem.str !== "string") continue;
        line += textItem.str;
        if (textItem.hasEOL) {
          lines.push(line);
          line = "";
        }
      }
      if (line) lines.push(line);
      const pageText = sanitizeXmlText(lines.join("\n"));
      const printable = pageText.replace(/\s/g, "").length;
      if (printable < 20) {
        lowTextPages += 1;
        if (await pdfPageHasImage(page)) lowTextWithImage += 1;
      }
      blocks.push(...splitPdfPage(documentId, pageText, pageNumber));
      if (blocks.reduce((sum, block) => sum + block.text.length, 0) >= PUBLIC_LIMITS.maxDocumentChars) break;
    }

    const capped = capBlocks(blocks);
    if (pagesRead > 0 && lowTextPages / pagesRead >= 0.8 && lowTextWithImage >= 1) {
      throw new EngineError(
        422,
        "SCANNED_PDF_UNSUPPORTED",
        "疑似扫描件，请先用可信工具完成 OCR 后再上传。",
        "先用受信任工具完成 OCR 后再上传",
      );
    }
    if (!capped.blocks.length) {
      throw new EngineError(422, "DOCUMENT_NO_TEXT", "PDF 没有可提取的文字，请先完成 OCR 或更换文件。");
    }

    return {
      blocks: capped.blocks,
      pageCount: totalPages,
      truncated: capped.truncated || totalPages > pagesRead,
      preview: capped.blocks.map((block) => block.text).join(" ").slice(0, 300),
    };
  } catch (error) {
    if (error instanceof EngineError) throw error;
    if (error instanceof Error && error.name === "PasswordException") {
      throw new EngineError(422, "DOCUMENT_ENCRYPTED", "PDF 已加密，请解除密码后再上传。");
    }
    if (error instanceof Error && error.name === "InvalidPDFException") {
      throw new EngineError(422, "DOCUMENT_PARSE_FAILED", "PDF 文件无效或不完整，请重新导出后再上传。");
    }
    if (!task || (error instanceof Error && /worker|dynamically imported module/i.test(error.message))) {
      throw new EngineError(503, "PDF_WORKER_FAILED", "PDF 解析组件未能启动。请确认服务正在运行，刷新页面或换用其他浏览器后重新选择文件。");
    }
    throw new EngineError(422, "DOCUMENT_PARSE_FAILED", "无法读取 PDF 内容，请用阅读器确认能正常打开，或重新导出后再上传。");
  } finally {
    void task?.destroy();
  }
}

function headingLevel(tag: string): number | null {
  const match = /^h([1-6])$/.exec(tag);
  return match ? Number(match[1]) : null;
}

async function extractDocx(documentId: string, buffer: ArrayBuffer): Promise<ParseResult> {
  let html: string;
  try {
    const result = await mammoth.convertToHtml(
      { arrayBuffer: buffer },
      { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: "" })) },
    );
    html = result.value;
  } catch {
    throw new EngineError(422, "DOCUMENT_PARSE_FAILED", "文档无法解析，可能已损坏或格式特殊。", "更换文件");
  }

  const parsed = new DOMParser().parseFromString(html, "text/html");
  const items: DocxItem[] = [];
  let headingPath: string[] = [];
  let paragraphIndex = 0;
  let tableIndex = 0;

  const textOf = (element: Element) => sanitizeXmlText(element.textContent ?? "").replace(/\s+/g, " ").trim();

  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();
      const level = headingLevel(tag);
      if (level) {
        const text = textOf(child);
        if (!text) continue;
        headingPath = headingPath.slice(0, level - 1);
        headingPath.push(text);
        items.push({
          text,
          locatorKind: "docx_paragraph",
          label: headingPath.join(" > "),
          headingPath: [...headingPath],
        });
      } else if (tag === "p") {
        const text = textOf(child);
        if (!text) continue;
        paragraphIndex += 1;
        items.push({
          text,
          locatorKind: "docx_paragraph",
          label: [...headingPath, `段落 ${paragraphIndex}`].join(" > "),
          headingPath: [...headingPath],
        });
      } else if (tag === "table") {
        tableIndex += 1;
        for (const [rowIndex, row] of Array.from(child.querySelectorAll("tr")).entries()) {
          const cells = Array.from(row.children)
            .map((cell) => textOf(cell))
            .filter(Boolean);
          const text = cells.join(" | ");
          if (!text) continue;
          items.push({
            text,
            locatorKind: "docx_table_row",
            label: `表格 ${tableIndex} > 第 ${rowIndex + 1} 行`,
            headingPath: [...headingPath],
          });
        }
      } else if (tag === "ul" || tag === "ol") {
        for (const item of Array.from(child.children)) {
          const text = textOf(item);
          if (!text) continue;
          paragraphIndex += 1;
          items.push({
            text,
            locatorKind: "docx_paragraph",
            label: [...headingPath, `段落 ${paragraphIndex}`].join(" > "),
            headingPath: [...headingPath],
          });
        }
      } else {
        walk(child);
      }
    }
  };

  walk(parsed.body);

  const blocks: SourceBlock[] = [];
  for (const item of items) {
    blocks.push(...splitDocxItem(documentId, item.text, item.locatorKind, item.label));
  }
  const capped = capBlocks(blocks);
  if (!capped.blocks.length) {
    throw new EngineError(422, "DOCUMENT_NO_TEXT", "文档没有可用于出题的文字。", "更换文件或先完成 OCR");
  }
  return {
    blocks: capped.blocks,
    pageCount: null,
    truncated: capped.truncated,
    preview: capped.blocks.map((block) => block.text).join(" ").slice(0, 300),
  };
}

export function isSupportedDocumentName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".pdf") || lower.endsWith(".docx");
}

export async function parseDocumentFile(documentId: string, file: File): Promise<ParseResult> {
  const name = file.name.toLowerCase();
  if (file.size > PUBLIC_LIMITS.maxFileBytes) {
    throw new EngineError(422, "DOCUMENT_LIMIT_EXCEEDED", "单个文件不能超过 15 MB。", "压缩或拆分文档");
  }
  if (!isSupportedDocumentName(name)) {
    throw new EngineError(422, "UNSUPPORTED_FILE_TYPE", "仅支持 PDF 与 DOCX 文件。", "更换文件");
  }
  const buffer = await file.arrayBuffer();
  return name.endsWith(".pdf")
    ? extractPdf(documentId, buffer)
    : extractDocx(documentId, buffer);
}

export function mediaTypeOf(file: File): "pdf" | "docx" {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx")) return "docx";
  throw new EngineError(422, "UNSUPPORTED_FILE_TYPE", `「${file.name}」仅支持 PDF 与 DOCX 文件。`, "更换文件");
}
