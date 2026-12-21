import { Workbench } from "./public/Workbench";
import { useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { resumeJob } from "./api/endpoints";
import { ApiError } from "./api/client";
import { ToastProvider, useToast } from "./components/ui/toast";
import { isPublicMode } from "./demo/mode";
import { Icon } from "./components/ui/icons";
import { WorkflowProvider, useWorkflow } from "./store";
import { UploadPage } from "./pages/UploadPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ConfigPage } from "./pages/ConfigPage";
import { ExtractPage } from "./pages/ExtractPage";
import { PointsPage } from "./pages/PointsPage";
import { GeneratePage } from "./pages/GeneratePage";
import { ReviewPage } from "./pages/ReviewPage";
import { ExportPage } from "./pages/ExportPage";

function Pages() {
  const { step } = useWorkflow();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  switch (step) {
    case 0:
      return <UploadPage />;
    case 1:
      return <ProfilePage />;
    case 2:
      return <ConfigPage />;
    case 3:
      return <ExtractPage />;
    case 4:
      return <PointsPage />;
    case 5:
      return <GeneratePage />;
    case 6:
      return <ReviewPage />;
    default:
      return <ExportPage />;
  }
}

function InterruptedBanner() {
  const { activeJobs, refreshJobs, setExtractionJobId, setGenerationJobId, goto,
    step, extractionJobId, generationJobId, consentId } = useWorkflow();
  const { push } = useToast();
  const interrupted = activeJobs.filter((job) =>
    job.status === "interrupted" &&
    !(step === 3 && job.id === extractionJobId) &&
    !(step === 5 && job.id === generationJobId),
  );
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void refreshJobs();
  }, [refreshJobs]);

  if (!interrupted.length) return null;
  return (
    <div className="mb-6 border-l-2 border-[var(--color-warning)] bg-[#f7f0e1] px-4 py-3 text-[length:var(--text-sm)]">
      <p className="flex items-center gap-2 text-[var(--color-warning)]">
        <Icon name="alert" size={16} />
        有 {interrupted.length} 个任务上次被程序退出中断，已完成部分已保存。
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {interrupted
          .map((job) => (
            <button
              key={job.id}
              type="button"
              disabled={busy === job.id}
              onClick={async () => {
                setBusy(job.id);
                try {
                  await resumeJob(job.id, job.job_type === "parse" ? undefined : consentId ?? undefined);
                  await refreshJobs();
                  if (job.job_type === "extraction") {
                    setExtractionJobId(job.id);
                    goto(3);
                  } else if (job.job_type === "generation") {
                    setGenerationJobId(job.id);
                    goto(5);
                  }
                } catch (error) {
                  push({ tone: "danger", message: error instanceof ApiError
                    ? error.message + " " + error.action : "继续任务失败，请检查配置后重试" });
                } finally {
                  setBusy(null);
                }
              }}
              className="min-h-9 border border-[var(--color-rule-strong)] bg-[var(--color-paper-hi)] px-3 text-[length:var(--text-xs)] text-[var(--color-warning)] transition-colors hover:border-[var(--color-warning)]"
            >
              继续任务（{job.job_type === "parse" ? "解析" : job.job_type === "extraction" ? "抽取" : "生成"}）
            </button>
          ))}
      </div>
    </div>
  );
}

function WorkflowStage() {
  const { step } = useWorkflow();
  return (
    <div key={step} className="stage-enter">
      <Pages />
    </div>
  );
}

export default function App() {
  const [mockMode, setMockMode] = useState(false);
  useEffect(() => {
    fetch("/api/health")
      .then((response) => {
        setMockMode(response.headers.get("X-AI-Quiz-Mock") === "1");
        return response.ok ? response.json() : null;
      })
      .catch(() => undefined);
  }, []);

  return (
    <ToastProvider>
      <WorkflowProvider>
        {isPublicMode ? <Workbench /> : <AppShell mockMode={mockMode}>
          <InterruptedBanner />
          <WorkflowStage />
        </AppShell>}
      </WorkflowProvider>
    </ToastProvider>
  );
}
