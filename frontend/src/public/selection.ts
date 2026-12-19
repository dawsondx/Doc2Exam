import type { KnowledgePointDto } from "../types/api";
import type { QuestionConfig } from "./model";
import { buildSlots, maximumMatching, type SlotPlan } from "./text";

export const types = ["single_choice", "true_false", "fill_blank"] as const;
export const labels = { single_choice: "单选题", true_false: "判断题", fill_blank: "填空题" };

// 章节标题通常缺少可命题事实。仅降序，不删除用户可选的候选。
export function priority(point: KnowledgePointDto) {
  const heading = /^第[一二三四五六七八九十百零〇两0-9]+[章节编篇][^。，；！？]{0,24}$/.test(point.content.trim());
  return (heading ? 4 : 0) + (point.category === "程序摘录" ? 2 : 0) + (point.requires_source_review ? 1 : 0);
}

export function matchPoints(slots: SlotPlan[], points: KnowledgePointDto[], seed: number) {
  const candidates: Record<number, string[]> = {};
  // 优先有文本依据的模型考点，程序摘录留作补位。相同优先级沿用生成器的排序。
  const rank = new Map(points.map(p => [p.id, priority(p)]));
  for (const slot of slots) {
    candidates[slot.slot_number] = points.filter(p => p.eligible_types.includes(slot.question_type)).map(p => p.id);
  }
  return maximumMatching(slots.map(s => s.slot_number), candidates, seed, rank);
}

export function coverage(config: QuestionConfig, points: KnowledgePointDto[]) {
  const slots = buildSlots(config, 0);
  const assignment = matchPoints(slots, points, 0);
  const missing = { single_choice: 0, true_false: 0, fill_blank: 0 };
  for (const slot of slots) {
    if (!assignment[slot.slot_number]) missing[slot.question_type]++;
  }
  const ids = new Set(Object.values(assignment));
  return { ids, missing, gap: slots.length - ids.size };
}
