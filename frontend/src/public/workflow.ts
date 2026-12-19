import type { BlockRange, BlockRanges } from "../types/api";
import { ApiError } from "../api/client";
import { DEFAULT_CONFIG, type QuestionConfig } from "./model";
import { types } from "./selection";

export function problem(error: unknown) {
  return error instanceof ApiError ? [error.message, error.action].join(" ") : "操作失败，请刷新后重试。";
}

export function navigate(target: string, replace = false) {
  if (replace) location.replace("#/" + target);
  else location.hash = "/" + target;
}

export function readRoute() {
  const match = /^#\/(task|review|export)\/([\w-]+)$/.exec(location.hash);
  if (match) return { page: match[1], id: match[2] };
  return { page: ["", "#/prepare"].includes(location.hash) ? "prepare" : "unknown", id: "" };
}

export function describeRange(range?: BlockRange) {
  if (!range) return "";
  return " · 第 " + (range.from === range.to ? range.from : range.from + "–" + range.to) + " 块";
}

interface Selection { ids: string[]; ranges?: BlockRanges; config: QuestionConfig; manual: boolean }
export interface Draft extends Selection { saved?: Selection }
export const blank: Draft = { ids: [], config: DEFAULT_CONFIG, manual: false };
export function readDraft(): Draft {
  try {
    const draft = JSON.parse(sessionStorage.getItem("tiyin-draft") ?? "null") as Draft | null;
    if (draft && Array.isArray(draft.ids) && types.every(type => Number.isFinite(draft.config[type]))) return draft;
  } catch { /* 受限浏览器仅保留内存草稿 */ }
  return blank;
}
