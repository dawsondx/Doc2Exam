import type { BlockRanges } from "../types/api";
import { EngineError, PUBLIC_LIMITS, type StoredDocument } from "./model";
import { buildPrompt } from "./prompts";
import { assembleChunks, distributeQuota, estimateTokens } from "./text";

interface Material {
  id: string;
  blocks: readonly { text: string }[];
}

// 文档内的序号从 1 开始。旧数据的 ordinal 可能跨文档累加，不能用作下标。
export function planScope(materials: Material[], requested: BlockRanges = {}) {
  let total = 0;
  let full = false;
  const ranges: BlockRanges = {};
  const rows = materials.map(({ id, blocks }) => {
    const { from, to } = requested[id] ?? { from: 1, to: blocks.length };
    const invalid = !Number.isInteger(from) || !Number.isInteger(to)
      || from < 1 || to < from || to > blocks.length;
    let chars = 0;
    let end = from - 1;
    while (!invalid && !full && end < to) {
      const size = blocks[end].text.length;
      if (total + size > PUBLIC_LIMITS.maxExtractionChars) {
        full = true;
        break;
      }
      total += size;
      chars += size;
      end++;
    }
    if (chars) ranges[id] = { from, to: end };
    return { id, from, to, end, chars, invalid, limited: !invalid && end < to };
  });
  return { rows, ranges, total, full, blocked: rows.some(row => !row.chars) };
}

export type ScopeRow = ReturnType<typeof planScope>["rows"][number];

// 短段落密集时减少标记开销。编号仅在本组有效，落库仍用原始 SourceBlock ID。
export function requestBlocks(blocks: StoredDocument["blocks"]) {
  return blocks.map(({ id, text }, i) => ({ id: blocks.length > 12 ? "b" + (i + 1) : id, text }));
}

export function extractionScope(documents: StoredDocument[], requested?: BlockRanges, target = 12) {
  const plan = planScope(documents.map(d => ({ id: d.dto.id, blocks: d.blocks })), requested);
  if (plan.blocked || !plan.total || Object.keys(plan.ranges).length !== documents.length) {
    throw new EngineError(422, "INVALID_SCOPE", "部分文档没有可用的出题范围。", "请调整范围或取消勾选");
  }
  const blocks = documents.flatMap(({ dto, blocks }) => {
    const range = plan.ranges[dto.id];
    return blocks.slice(range.from - 1, range.to);
  });
  const chunks = assembleChunks(blocks, PUBLIC_LIMITS.chunkTokens);
  // 所有组在首次调用前完成同一套预检，避免部分付费后才发现后续组无法发送。
  const quotas = distributeQuota(chunks, target);
  const inputTokens = chunks.reduce((sum, chunk, i) => {
    const prompt = buildPrompt({ kind: "extraction", blocks: requestBlocks(chunk.blocks), quota: quotas[i] });
    return sum + estimateTokens(prompt.system) + estimateTokens(prompt.user);
  }, 0);
  return { ...plan, blocks, chunks, quotas, inputTokens };
}
