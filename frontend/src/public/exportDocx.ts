import {
  AlignmentType,
  Document,
  Packer,
  Paragraph,
  TextRun,
  UnderlineType,
  type IRunOptions,
} from "docx";
import type { QuestionDto, QuizRecordDto } from "../types/api";
import { EngineError } from "./model";
import { sanitizeXmlText } from "./text";

const BLANK = "____";
const UNDERLINE_SPACES = " ".repeat(10);
const LETTERS = "ABCD";
const SENTINEL_RE = /SENTINEL-[A-Za-z0-9_-]+/g;

const SECTION_NUMBERS = ["一", "二", "三"] as const;
const SECTION_TYPES: { type: QuestionDto["question_type"]; label: string }[] = [
  { type: "single_choice", label: "单选题" },
  { type: "true_false", label: "判断题" },
  { type: "fill_blank", label: "填空题" },
];

export interface BuildExportOptions {
  title?: string;
}

export interface ExportLine {
  role: "header" | "section" | "stem" | "option" | "answer_meta";
  text: string;
  fillBlank?: boolean;
}

export interface ExportPreview {
  title: string;
  lines: ExportLine[];
  fullText: string;
}

export function resolveExportTitle(kind: "student" | "answer", customTitle?: string): string {
  const trimmed = customTitle?.trim() ?? "";
  if (!trimmed) {
    return kind === "answer" ? "AI出题精灵 · 试题（答案版）" : "AI出题精灵 · 试题";
  }
  if (kind === "student") return trimmed;
  if (/(?:答案版[）)])$/.test(trimmed)) return trimmed;
  return `${trimmed}（答案版）`;
}

function collectSentinels(values: (string | null | undefined)[]): Set<string> {
  const result = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    for (const match of value.match(SENTINEL_RE) ?? []) {
      result.add(match);
    }
  }
  return result;
}

/**
 * 题目版防泄露校验（v2.0）：
 * 仅拦截结构化答案块段落与仅存在于答案侧字段的 SENTINEL 标记，
 * 不因来源文档名、标题或题干正常出现「解析 / 出处 / 答案」等词语误报失败。
 */
export function verifyStudentExport(
  quiz: QuizRecordDto,
  preview: ExportPreview,
): void {
  if (preview.lines.some((line) => line.role === "answer_meta")) {
    throw new EngineError(
      500,
      "EXPORT_FAILED",
      "题目版包含答案侧元数据段落，已中止导出。",
      "请重试导出",
    );
  }
  const questions = (quiz.questions ?? []).filter((q) => Boolean(q.stem));
  const studentFieldSentinels = collectSentinels([
    preview.title,
    ...(quiz.documents ?? []),
    ...questions.flatMap((q) => [q.stem, ...(q.options ?? [])]),
  ]);
  const answerFieldSentinels = collectSentinels(
    questions.flatMap((q) => [
      q.answer,
      ...(q.acceptable_answers ?? []),
      q.explanation,
      q.source?.locator_label,
      q.source?.block_text,
    ]),
  );
  const exportedTokens = collectSentinels([preview.fullText]);
  for (const token of answerFieldSentinels) {
    if (!studentFieldSentinels.has(token) && exportedTokens.has(token)) {
      throw new EngineError(
        500,
        "EXPORT_FAILED",
        "题目版包含仅属于答案侧的校验标记，已中止导出。",
        "检查题目内容后重试",
      );
    }
  }
}

function cleanLineText(value: string): string {
  return sanitizeXmlText(value).replace(/\r\n?/g, "\n");
}

function multilineRuns(
  value: string,
  options: Omit<IRunOptions, "text" | "break"> = {},
): TextRun[] {
  const lines = cleanLineText(value).split("\n");
  return lines.map((line, index) =>
    new TextRun({
      ...options,
      text: line,
      ...(index > 0 ? { break: 1 } : {}),
    }),
  );
}

function stemRuns(stem: string, fillBlank = false, size = 21): TextRun[] {
  const cleaned = cleanLineText(stem);
  if (!fillBlank || !cleaned.includes(BLANK)) {
    return multilineRuns(cleaned, { size });
  }
  const parts = cleaned.split(BLANK);
  const runs: TextRun[] = [];
  parts.forEach((part, index) => {
    if (part) {
      const subLines = part.split("\n");
      subLines.forEach((line, lineIndex) => {
        if (lineIndex === 0) {
          if (line) runs.push(new TextRun({ text: line, size }));
        } else {
          runs.push(new TextRun({ text: line, size, break: 1 }));
        }
      });
    }
    if (index < parts.length - 1) {
      runs.push(
        new TextRun({
          text: UNDERLINE_SPACES,
          size,
          underline: { type: UnderlineType.SINGLE },
          font: { eastAsia: "微软雅黑" },
        }),
      );
    }
  });
  return runs;
}

function answerLine(question: QuestionDto): string {
  if (question.question_type === "single_choice") {
    const index = LETTERS.indexOf((question.answer ?? "").toUpperCase());
    const content = index >= 0 ? question.options?.[index] ?? "" : "";
    return `${question.answer ?? ""}. ${content}`;
  }
  if (question.question_type === "fill_blank" && question.acceptable_answers?.length) {
    return `${question.answer ?? ""}（可接受：${question.acceptable_answers.join("、")}）`;
  }
  return question.answer ?? "";
}

export function buildExportPreview(
  quiz: QuizRecordDto,
  kind: "student" | "answer",
  options?: BuildExportOptions,
): ExportPreview {
  const answer = kind === "answer";
  const title = cleanLineText(resolveExportTitle(kind, options?.title ?? quiz.title ?? undefined));
  const questions = [...(quiz.questions ?? [])].sort((a, b) => a.slot_number - b.slot_number);
  const date = new Date();
  const dateText = `${date.getFullYear()}年${String(date.getMonth() + 1).padStart(2, "0")}月${String(
    date.getDate(),
  ).padStart(2, "0")}日`;

  const lines: ExportLine[] = [
    { role: "header", text: title },
    { role: "header", text: cleanLineText(`来源：${(quiz.documents ?? []).join("、") || "上传文档"} · ${dateText}`) },
    { role: "header", text: "姓名：____________　　部门：____________　　得分：________" },
  ];

  let number = 0;
  let sectionIndex = 0;
  for (const section of SECTION_TYPES) {
    const items = questions.filter((question) => question.question_type === section.type && question.stem);
    if (!items.length) continue;
    lines.push({ role: "section", text: `${SECTION_NUMBERS[sectionIndex]}、${section.label}` });
    sectionIndex += 1;
    for (const question of items) {
      number += 1;
      lines.push({ role: "stem", fillBlank: question.question_type === "fill_blank", text: cleanLineText(`${number}. ${question.stem ?? ""}`) });
      if (question.question_type === "single_choice") {
        for (const [index, option] of (question.options ?? []).entries()) {
          lines.push({ role: "option", text: cleanLineText(`${LETTERS[index]}. ${option}`) });
        }
      }
      if (answer) {
        lines.push({ role: "answer_meta", text: cleanLineText(`答案：${answerLine(question)}`) });
        lines.push({ role: "answer_meta", text: cleanLineText(`解析：${question.explanation ?? ""}`) });
        const locator = [question.source?.document_name, question.source?.locator_label].filter(Boolean).join(" · ");
        lines.push({ role: "answer_meta", text: cleanLineText(`出处：${locator}`) });
        lines.push({ role: "answer_meta", text: cleanLineText(`原文：${question.source?.block_text ?? ""}`) });
      }
    }
  }

  return {
    title,
    lines,
    fullText: lines.map((line) => line.text).join("\n"),
  };
}

export async function buildExportBlob(
  quiz: QuizRecordDto,
  kind: "student" | "answer",
  options?: BuildExportOptions,
): Promise<Blob> {
  const preview = buildExportPreview(quiz, kind, options);
  if (kind === "student") verifyStudentExport(quiz, preview);

  // 用通过校验的段落直接排版，避免另建一份未经校验的正文。
  const children = preview.lines.map(({ role, text, fillBlank }, index) => {
    if (role === "header") {
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: [120, 60, 320][index] },
        children: multilineRuns(text, {
          bold: index === 0,
          size: [44, 20, 21][index],
          color: index === 1 ? "666666" : undefined,
        }),
      });
    }
    if (role === "section") {
      return new Paragraph({
        keepNext: true,
        spacing: { before: 240, after: 120 },
        children: multilineRuns(text, { bold: true, size: 28 }),
      });
    }
    if (role === "stem") {
      const split = text.indexOf(" ") + 1;
      return new Paragraph({
        spacing: { before: 80, after: 40 },
        children: [
          new TextRun({ text: cleanLineText(text.slice(0, split)), bold: true, size: 21 }),
          ...stemRuns(text.slice(split), fillBlank),
        ],
      });
    }
    if (role === "option") {
      return new Paragraph({
        indent: { left: 480 },
        spacing: { after: 20 },
        children: multilineRuns(text, { size: 21 }),
      });
    }
    const source = text.startsWith("原文：");
    return new Paragraph({
      indent: { left: 240 },
      spacing: { before: text.startsWith("答案：") ? 40 : 0, after: source ? 80 : 20 },
      children: [
        new TextRun({ text: cleanLineText(text.slice(0, 3)), bold: true, size: 21 }),
        ...multilineRuns(text.slice(3), {
          size: source ? 20 : 21,
          color: source ? "555555" : undefined,
        }),
      ],
    });
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: "Times New Roman", eastAsia: "微软雅黑" },
            size: 21,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}
