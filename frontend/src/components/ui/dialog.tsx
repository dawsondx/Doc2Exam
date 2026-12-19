import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";
import { Icon } from "./icons";

const IMPACT_COUNT_LABELS: Record<string, string> = {
  questions: "道题目",
  exports: "份导出记录",
  export_files: "个导出文件",
  jobs: "个关联任务",
  job_events: "条任务事件",
  job_units: "条任务单元",
  consents: "条数据授权",
  cancelled_jobs: "个将被取消的任务",
  revoked_consents: "条将被撤销的授权",
  source_blocks: "个文本块",
  parse_jobs: "个解析任务",
  extraction_jobs: "个抽取任务",
  unfrozen_knowledge_points: "个未冻结考点",
};

/** 将后端/引擎返回的影响计数字典翻译为可读中文，绝不泄漏英文内部字段名。 */
export function formatImpactCounts(counts: Record<string, number> | undefined | null): string {
  if (!counts) return "无其他关联数据";
  const entries = Object.entries(counts).filter(([, value]) => Number.isFinite(value) && value > 0);
  if (!entries.length) return "无其他关联数据";
  return entries
    .map(([key, value]) => {
      const unit = IMPACT_COUNT_LABELS[key] ?? "项关联数据";
      return `${value} ${unit}`;
    })
    .join("、");
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "warning" | "danger";
  loading?: boolean;
  showConfirm?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  tone = "default",
  loading = false,
  showConfirm = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const iconTone =
    tone === "danger"
      ? "border-[var(--color-danger)]/35 bg-[#f5e6e0] text-[var(--color-danger)]"
      : tone === "warning"
        ? "border-[var(--color-warning)]/35 bg-[#f4ead6] text-[var(--color-warning)]"
        : "border-[var(--color-accent)]/35 bg-[var(--color-accent-soft)] text-[var(--color-accent)]";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgb(27_23_17_/_0.42)] px-4 py-6 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !loading) onCancel();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className="ui-surface w-full max-w-[460px] rounded-[var(--radius-lg)] border border-[var(--color-rule-strong)] bg-[var(--color-paper)] p-6 shadow-[0_24px_60px_-24px_rgb(27_23_17_/_0.45)] focus:outline-none"
      >
        <div className="flex items-start gap-3.5">
          <span
            className={
              "mt-0.5 flex size-10 shrink-0 items-center justify-center border " + iconTone
            }
          >
            <Icon name={tone === "default" ? "check" : "alert"} size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[-0.02em] text-[var(--color-ink)]"
            >
              {title}
            </h3>
            {description && (
              <div
                id={descId}
                className="mt-2 space-y-1.5 text-[length:var(--text-sm)] leading-6 text-[var(--color-neutral)]"
              >
                {description}
              </div>
            )}
          </div>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-[var(--color-rule)] pt-4">
          <Button variant="secondary" disabled={loading} onClick={onCancel}>
            {cancelLabel}
          </Button>
          {showConfirm && (
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              loading={loading}
              onClick={() => void onConfirm()}
            >
              {confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
