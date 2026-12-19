import { expect, it } from "vitest";
import { planScope } from "../src/public/scope";
import { buildPrompt } from "../src/public/prompts";
import { preSplit } from "../src/public/text";

const material = (id: string, sizes: number[]) => ({
  id, blocks: sizes.map(n => ({ text: "文".repeat(n) })),
});

it("24,000 字符精确边界不报截断，余量不足不拆块、不跳过材料", () => {
  const long = material("a", Array(30).fill(800));
  const other = material("b", [799, 2]);
  expect(planScope([long])).toMatchObject({ total: 24000, full: false, blocked: false });
  expect(planScope([long, other])).toMatchObject({ blocked: true, ranges: { a: { from: 1, to: 30 } } });
  expect(planScope([other, long])).toMatchObject({ total: 23201, full: true, blocked: false,
    ranges: { b: { from: 1, to: 2 }, a: { from: 1, to: 28 } } });
  expect(planScope([long, other], { a: { from: 2, to: 30 } })).toMatchObject({
    total: 23999, full: true, blocked: false, ranges: { b: { from: 1, to: 1 } },
  });
  for (const [from, to] of [[2,1], [1,31], [0,1], [1,2.2]]) {
    expect(planScope([long], { a: { from, to } }).blocked).toBe(true);
  }
});

it("预切分保留跨边界字符，短段落超过 12 块也可在同一组发送，过密时拒绝", () => {
  const split = preSplit("文".repeat(799) + "𠮷文");
  expect(split[1]).toBe("𠮷文");
  const blocks = Array.from({ length: 600 }, (_, i) => ({ id: "blk-" + i, text: "第" + i + "条规定要求及时交接。" }));
  expect(buildPrompt({ kind:"extraction", blocks: blocks.slice(0, 15), quota: 2 }).user).toContain("第14条");
  expect(() => buildPrompt({ kind:"extraction", blocks, quota: 2 })).toThrow("短段落过多");
});

it("抽取和生成均保留原文边缘空白，不在组装请求时静默裁剪", () => {
  const text = " 前一段切分后保留的原文片段。 ";
  const extract = buildPrompt({ kind:"extraction", blocks: [{ id:"b", text }], quota:1 });
  const question = buildPrompt({ kind:"question", question_type:"true_false", target_answer:true,
    block_text:text, point_content:"原文片段" });
  expect(extract.user).toContain(text);
  expect(question.user).toContain(text);
});
