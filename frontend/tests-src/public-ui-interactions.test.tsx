import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/ui/toast";
import { WorkflowProvider, useWorkflow } from "../src/store";
import { PublicProfilePage } from "../src/pages/ProfilePage";
import { ReviewPage } from "../src/pages/ReviewPage";
import { byokFingerprint, resetByok, saveByokConfig } from "../src/public/aiClient";
import { PUBLIC_PROFILE_ID } from "../src/public/model";
import { Workbench } from "../src/public/Workbench";
import type { QuizRecordDto } from "../src/types/api";
import { useEffect } from "react";

function seedProbeError() {
  saveByokConfig({
    preset: "custom",
    protocol: "openai",
    base_url: "https://api.example.com/v1",
    model: "deepseek-chat",
    remember: false,
    api_key: "sk-probe-error-key-123456",
  });
  localStorage.setItem(
    "ai-quiz-byok-probe",
    JSON.stringify({
      fingerprint: byokFingerprint(),
      at: "2026-12-20T00:00:00Z",
      error: "Key 无效或已过期",
    }),
  );
}

function ReviewHarness({
  quizId,
  authorized,
  onDirtyChange,
  onFill,
}: {
  quizId: string;
  authorized: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onFill?: (jobId: string) => void;
}) {
  const { setQuizRecordId, setConsentId, refreshQuiz } = useWorkflow();
  useEffect(() => {
    setConsentId("consent-1");
    setQuizRecordId(quizId);
    void refreshQuiz(quizId);
  }, [quizId, refreshQuiz, setConsentId, setQuizRecordId]);
  return <ReviewPage publicView authorized={authorized} onDirtyChange={onDirtyChange} onFill={onFill} />;
}

function sampleQuiz(): QuizRecordDto {
  return {
    id: "quiz-ui-1",
    status: "draft",
    question_config: { single_choice: 0, true_false: 2, fill_blank: 0 },
    ai_profile_name: "测试",
    model_name: "mock",
    seed: 1,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    documents: ["制度.docx"],
    progress: {
      target: 2,
      approved: 0,
      unreviewed: 1,
      rejected: 1,
      missing: 1,
      export_ready: false,
    },
    frozen_points: [],
    questions: [
      {
        id: "q-ui-1",
        quiz_record_id: "quiz-ui-1",
        slot_number: 1,
        question_type: "true_false",
        knowledge_point_id: "pt-1",
        stem: "第一道判断题陈述句内容测试。",
        options: null,
        answer: "正确",
        acceptable_answers: null,
        explanation: "第一题解析说明内容。",
        validation_state: "passed",
        validation_issues: [],
        review_state: "unreviewed",
        attempt_count: 1,
        source: {
          document_name: "制度.docx",
          point_content: "第一道判断题",
          locator_label: "段落 1",
          block_text: "第一道判断题陈述句内容测试。",
          page_number: null,
        },
      },
      {
        id: "q-ui-2",
        quiz_record_id: "quiz-ui-1",
        slot_number: 2,
        question_type: "true_false",
        knowledge_point_id: "pt-2",
        stem: "第二道判断题陈述句内容测试。",
        options: null,
        answer: "错误",
        acceptable_answers: null,
        explanation: "第二题解析说明内容。",
        validation_state: "passed",
        validation_issues: [],
        review_state: "rejected",
        attempt_count: 1,
        source: {
          document_name: "制度.docx",
          point_content: "第二道判断题",
          locator_label: "段落 2",
          block_text: "第二道判断题陈述句内容测试。",
          page_number: null,
        },
      },
    ],
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetByok();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetByok();
});

describe("PublicProfilePage 与 ReviewPage 交互修复（P2-4 / P2-5）", () => {
  it("存在 probe_error 时配置页默认展开编辑表单且不展示就绪的返回工作台主按钮", async () => {
    seedProbeError();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/ai-profiles")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                items: [{ id: PUBLIC_PROFILE_ID, compatible: true, probe_error: "Key 无效或已过期" }],
                total: 1,
                page: 1,
                page_size: 20,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        if (url.includes("/api/data-sharing-consents")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ai_profile_id: PUBLIC_PROFILE_ID,
                profile_fingerprint: byokFingerprint(),
                consent: {
                  id: "consent-1",
                  profile_fingerprint: byokFingerprint(),
                  consented_at: "2026-12-20T00:00:00Z",
                  revoked_at: null,
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }),
    );

    render(
      <ToastProvider>
        <WorkflowProvider>
          <PublicProfilePage close={vi.fn()} />
        </WorkflowProvider>
      </ToastProvider>,
    );

    expect(await screen.findByLabelText(/API 地址/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /保存并测试连接/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "返回工作台" })).not.toBeInTheDocument();
  });

  it("ReviewPage 未授权时禁用重新生成与继续补题；单题重生成期间禁用同卷他题写操作", async () => {
    const quiz = sampleQuiz();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/quiz-records/quiz-ui-1")) {
        return Promise.resolve(
          new Response(JSON.stringify(quiz), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      if (url.includes("/regenerate") && init?.method === "POST") {
        return Promise.resolve(
          new Response(JSON.stringify({ job_id: "regen-job-1" }), {
            status: 202,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      if (url.includes("/api/jobs/regen-job-1")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: "regen-job-1",
              job_type: "generation",
              status: "running",
              stage: "重新生成",
              current: 0,
              total: 1,
              document_id: null,
              quiz_record_id: "quiz-ui-1",
              ai_profile_id: PUBLIC_PROFILE_ID,
              error: null,
              created_at: null,
              updated_at: null,
              finished_at: null,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. 未授权时：重新生成与继续补题全部禁用
    const { rerender } = render(
      <ToastProvider>
        <WorkflowProvider>
          <ReviewHarness quizId="quiz-ui-1" authorized={false} />
        </WorkflowProvider>
      </ToastProvider>,
    );

    expect(await screen.findByText("第一道判断题陈述句内容测试。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "继续补题" })).toBeDisabled();
    for (const btn of screen.getAllByRole("button", { name: /重新生成/ })) {
      expect(btn).toBeDisabled();
    }

    // 2. 授权后先验证真实编辑触发 onDirtyChange(true/false)
    const dirtySpy = vi.fn();
    rerender(
      <ToastProvider>
        <WorkflowProvider>
          <ReviewHarness quizId="quiz-ui-1" authorized={true} onDirtyChange={dirtySpy} />
        </WorkflowProvider>
      </ToastProvider>,
    );

    const editButtons = screen.getAllByRole("button", { name: /编辑/ });
    fireEvent.click(editButtons[0]);
    const stemInput = screen.getByLabelText("题干");
    fireEvent.change(stemInput, { target: { value: "修改后的第一道判断题题干内容。" } });
    await waitFor(() => expect(dirtySpy).toHaveBeenCalledWith(true));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(dirtySpy).toHaveBeenLastCalledWith(false));

    // 3. 授权后触发第 1 题重新生成：同卷第 2 题的编辑/通过/驳回/删除全部禁用
    const regenButtons = screen.getAllByRole("button", { name: /重新生成/ });
    expect(regenButtons[0]).toBeEnabled();
    fireEvent.click(regenButtons[0]);

    await waitFor(() => {
      for (const editBtn of screen.getAllByRole("button", { name: /编辑/ })) {
        expect(editBtn).toBeDisabled();
      }
      for (const approveBtn of screen.getAllByRole("button", { name: "通过" })) {
        expect(approveBtn).toBeDisabled();
      }
      for (const rejectBtn of screen.getAllByRole("button", { name: "驳回" })) {
        expect(rejectBtn).toBeDisabled();
      }
      for (const deleteBtn of screen.getAllByRole("button", { name: "删除" })) {
        expect(deleteBtn).toBeDisabled();
      }
    });
  });

  it("ReviewPage 未保存编辑时切换筛选与点击继续补题均弹窗确认，取消保留原状，确认才执行（P2-R1）", async () => {
    const quiz = sampleQuiz();
    const fillRequests: string[] = [];
    const onFill = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/quiz-records/quiz-ui-1/fill-missing") && init?.method === "POST") {
          fillRequests.push(url);
          return Promise.resolve(
            new Response(JSON.stringify({ job_id: "fill-job-1" }), {
              status: 202,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        if (url.includes("/api/quiz-records/quiz-ui-1")) {
          return Promise.resolve(
            new Response(JSON.stringify(quiz), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }),
    );

    const dirtySpy = vi.fn();
    render(
      <ToastProvider>
        <WorkflowProvider>
          <ReviewHarness quizId="quiz-ui-1" authorized={true} onDirtyChange={dirtySpy} onFill={onFill} />
        </WorkflowProvider>
      </ToastProvider>,
    );

    expect(await screen.findByText("第一道判断题陈述句内容测试。")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /编辑/ })[0]);
    fireEvent.change(screen.getByLabelText("题干"), { target: { value: "尚未保存的新题干内容。" } });
    await waitFor(() => expect(dirtySpy).toHaveBeenCalledWith(true));

    // 1. 切换筛选标签：弹出未保存确认框，点击「留在当前页」保持原筛选与编辑内容
    const approvedTab = screen.getByRole("button", { name: /已通过/ });
    fireEvent.click(approvedTab);
    const filterDialog = await screen.findByRole("dialog");
    expect(within(filterDialog).getByText("有未保存的编辑")).toBeInTheDocument();
    fireEvent.click(within(filterDialog).getByRole("button", { name: "留在当前页" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("题干")).toHaveValue("尚未保存的新题干内容。");

    // 2. 点击「继续补题」：在确认前不得发出 fill-missing 请求；取消后仍停留在编辑态
    fireEvent.click(screen.getByRole("button", { name: "继续补题" }));
    const fillDialog = await screen.findByRole("dialog");
    expect(fillRequests).toHaveLength(0);
    fireEvent.click(within(fillDialog).getByRole("button", { name: "留在当前页" }));
    expect(fillRequests).toHaveLength(0);
    expect(screen.getByLabelText("题干")).toHaveValue("尚未保存的新题干内容。");

    // 3. 再次点击「继续补题」并确认：发出 fill-missing 请求并回调 onFill
    fireEvent.click(screen.getByRole("button", { name: "继续补题" }));
    const confirmFillDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmFillDialog).getByRole("button", { name: "放弃修改并继续补题" }));
    await waitFor(() => {
      expect(fillRequests).toHaveLength(1);
      expect(onFill).toHaveBeenCalledWith("fill-job-1");
    });

    // 4. 筛选切换确认：再次编辑后切换至「缺失」并确认，编辑态退出且切换生效
    fireEvent.click(screen.getAllByRole("button", { name: /编辑/ })[0]);
    fireEvent.change(screen.getByLabelText("题干"), { target: { value: "第二次未保存修改。" } });
    await waitFor(() => expect(dirtySpy).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByRole("button", { name: /缺失/ }));
    const confirmFilterDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmFilterDialog).getByRole("button", { name: "放弃修改并切换" }));
    await waitFor(() => {
      expect(screen.queryByLabelText("题干")).not.toBeInTheDocument();
      expect(screen.getByText("第二道判断题陈述句内容测试。")).toBeInTheDocument();
    });
  });

  it("Workbench 审校页存在未保存编辑时，浏览器前进/后退 hashchange 恢复原 hash 并弹确认框（P2-R1）", async () => {
    const quiz = sampleQuiz();
    window.history.replaceState(null, "", "#/review/quiz-ui-1");
    window.scrollTo = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/quiz-records/quiz-ui-1")) {
          return Promise.resolve(
            new Response(JSON.stringify(quiz), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        if (url.includes("/api/ai-profiles")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                items: [{ id: PUBLIC_PROFILE_ID, compatible: true, probe_error: null }],
                total: 1,
                page: 1,
                page_size: 20,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        if (url.includes("/api/data-sharing-consents")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ai_profile_id: PUBLIC_PROFILE_ID,
                profile_fingerprint: byokFingerprint(),
                consent: {
                  id: "consent-1",
                  profile_fingerprint: byokFingerprint(),
                  consented_at: "2026-12-20T00:00:00Z",
                  revoked_at: null,
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }),
    );

    render(
      <ToastProvider>
        <WorkflowProvider>
          <Workbench />
        </WorkflowProvider>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("第一道判断题陈述句内容测试。").length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /编辑/ })[0]);
    fireEvent.change(screen.getByLabelText("题干"), { target: { value: "浏览器返回前未保存的题干。" } });

    // 模拟浏览器后退到 #/prepare
    window.history.replaceState(null, "", "#/prepare");
    window.dispatchEvent(new HashChangeEvent("hashchange"));

    // 原 hash 被立即恢复且弹出确认框
    const dialog = await screen.findByRole("dialog");
    expect(window.location.hash).toBe("#/review/quiz-ui-1");
    expect(within(dialog).getByText("有未保存的编辑")).toBeInTheDocument();

    // 取消留在当前页，未保存编辑完整保留
    fireEvent.click(within(dialog).getByRole("button", { name: "留在当前页" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("题干")).toHaveValue("浏览器返回前未保存的题干。");

    // 再次模拟浏览器后退并确认离开，放行跳转到 #/prepare
    window.history.replaceState(null, "", "#/prepare");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "放弃修改并离开" }));
    await waitFor(() => {
      expect(window.location.hash).toBe("#/prepare");
    });
    window.history.replaceState(null, "", "/");
  });
});
