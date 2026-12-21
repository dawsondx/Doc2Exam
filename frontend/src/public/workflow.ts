import type { BlockRange, BlockRanges, DocumentDto } from "../types/api";
import { ApiError } from "../api/client";
import { DEFAULT_CONFIG, type QuestionConfig } from "./model";
import { types } from "./selection";
import { getPublicStorageKeys } from "./storageKeys";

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
  if (!range || range.from <= 0 || range.to < range.from) return "";
  return " · 第 " + (range.from === range.to ? range.from : range.from + "–" + range.to) + " 块";
}

export interface Selection { ids: string[]; ranges?: BlockRanges; config: QuestionConfig; manual: boolean }
export interface Draft extends Selection { saved?: Selection; older?: Selection }
export const blank: Draft = { ids: [], config: DEFAULT_CONFIG, manual: false };

function rangeOf(draft: Selection, id: string, documents: DocumentDto[]): BlockRange | undefined {
  if (draft.ranges?.[id]) return draft.ranges[id];
  const count = documents.find(d => d.id === id)?.block_count ?? 0;
  return count > 0 ? { from: 1, to: count } : undefined;
}

export function sameDraft(a: Selection, b: Selection, documents: DocumentDto[]) {
  return a.manual === b.manual && types.every(t => a.config[t] === b.config[t]) &&
    a.ids.length === b.ids.length && a.ids.every((id, i) => {
      const x = rangeOf(a, id, documents), y = rangeOf(b, id, documents);
      return id === b.ids[i] && x?.from === y?.from && x?.to === y?.to;
    });
}

export function draftLabel(draft: Selection, documents: DocumentDto[]) {
  const names = draft.ids.map(id => {
    const doc = documents.find(d => d.id === id);
    return doc ? doc.original_name + describeRange(rangeOf(draft, id, documents)) : "材料已移除";
  });
  const { single_choice, true_false, fill_blank } = draft.config;
  return (names.join("、") || "未选材料") + " · 单选 " + single_choice + " / 判断 " + true_false +
    " / 填空 " + fill_blank + " · " + (draft.manual ? "先审考点" : "一键出卷");
}

// 仅保存平铺快照。调整任务时最近编辑排在前面，轮换时让另一份备用排到前面。
export function switchDraft(draft: Draft, target: Selection, documents: DocumentDto[], cycle = false) {
  const { saved, older, ...current } = draft;
  const backups: Selection[] = [];
  for (const item of cycle ? [saved, older, current] : [current, saved, older]) {
    if (!item || sameDraft(item, blank, documents) || sameDraft(item, target, documents) ||
      backups.some(other => sameDraft(item, other, documents))) continue;
    backups.push(item);
  }
  return { next: { ...target, saved: backups[0], older: backups[1] }, discarded: backups[2] };
}

export function readDraft(): Draft {
  try {
    const draft = JSON.parse(sessionStorage.getItem(getPublicStorageKeys().draft) ?? "null") as Draft | null;
    if (draft && Array.isArray(draft.ids) && types.every(type => Number.isFinite(draft.config[type]))) return draft;
  } catch { /* 受限浏览器仅保留内存草稿 */ }
  return blank;
}
