import { useState } from "react";
import type { BlockRange, DocumentDto } from "../types/api";
import type { ScopeRow } from "./scope";

export function MaterialScope({ doc, row, change, promote, busy }: {
  doc: DocumentDto;
  row?: ScopeRow;
  change: (range: BlockRange) => void;
  promote?: () => void;
  busy: boolean;
}) {
  const blocks = doc.material ?? [];
  const count = blocks.length;
  const [cursor, setCursor] = useState(1);
  const [open, setOpen] = useState(false);
  const preview = blocks[cursor - 1];
  const first = row && blocks[row.from - 1];
  const last = row && blocks[row.end - 1];
  const included = row && !row.invalid && cursor >= row.from && cursor <= row.end;
  const rangeId = "range-" + doc.id;
  const location = first && last && (first === last ? first.locator_label :
    first.locator_label + " 至 " + last.locator_label);
  return <div className="material">
    {row && <div className="scope-line">
      <span className={row.limited || row.invalid ? "scope-alert" : ""} id={rangeId}>
        {row.invalid ? "请输入 1–" + count + " 的整数，起始块不能晚于结束块。" :
          !row.chars ? "未纳入 · 请缩小前一份范围" :
          <>{row.limited ? "本次仅用" : row.from === 1 && row.end === count ? "全部已解析内容" : "本次使用"}
            {" · "}{location} · {row.chars.toLocaleString("zh-CN")} 字符</>}
      </span>
      {promote && <button disabled={busy} onClick={promote} aria-label={"优先使用 " + doc.original_name}>优先使用</button>}
    </div>}
    {doc.truncated && <p className="scope-alert">
      仅解析至{blocks.at(-1)?.locator_label}（{doc.page_count && doc.page_count > 200 ? "最多 200 页、" : "最多 "}60,000 字符）。后文请拆分上传。
    </p>}
    <details onToggle={e => {
      setOpen(e.currentTarget.open);
      if (e.currentTarget.open && row && !row.invalid) setCursor(row.from);
    }}>
      <summary>{doc.page_count ? "共 " + doc.page_count + " 页 · " : ""}已解析 {count} 块 · {row ? "预览与调整范围" : "预览原文"}</summary>
      {open && preview && <div className="range-panel">
        {row && <div className="range-controls">
          {(["from","to"] as const).map(key => <label key={key}>{key === "from" ? "起始块" : "期望结束块"}
            <input type="number" inputMode="numeric" min={1} max={count} disabled={busy}
              aria-describedby={rangeId} aria-invalid={row.invalid} value={row[key] || ""}
              onChange={e => {
                const value = Number(e.target.value);
                change({ from: row.from, to: row.to, [key]: value });
                if (Number.isInteger(value) && value > 0 && value <= count) setCursor(value);
              }} /></label>)}
          <button disabled={busy} onClick={() => { change({ from: 1, to: count }); setCursor(1); }}>恢复默认</button>
        </div>}
        {row && row.limited && row.chars > 0 && <div className="range-nav">
          <button onClick={() => setCursor(row.end)}>本次到第 {row.end} 块</button>
          <button disabled={busy} onClick={() => {
            change({ from: row.end + 1, to: row.to });
            setCursor(row.end + 1);
          }}>改从第 {row.end + 1} 块开始</button>
        </div>}
        <div className="range-nav">
          <button disabled={cursor === 1} onClick={() => setCursor(cursor - 1)}>上一块</button>
          <span>第 {cursor} / {count} 块</span>
          <button disabled={cursor === count} onClick={() => setCursor(cursor + 1)}>下一块</button>
        </div>
        <div aria-live="polite">
          <b className={included ? "" : "scope-alert"}>{included ? "本次纳入" : "未纳入"} · {preview.locator_label}</b>
          <p key={cursor} tabIndex={0}>{preview.text}</p>
        </div>
      </div>}
    </details>
  </div>;
}
