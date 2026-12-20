import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/ui/toast";
import { WorkflowProvider, useWorkflow } from "../src/store";
import { PublicProfilePage } from "../src/pages/ProfilePage";
import { ReviewPage } from "../src/pages/ReviewPage";
import { byokFingerprint, resetByok, saveByokConfig } from "../src/public/aiClient";
import { PUBLIC_PROFILE_ID } from "../src/public/model";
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
}: {
  quizId: string;
  authorized: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { setQuizRecordId, setConsentId, refreshQuiz } = useWorkflow();
  useEffect(() => {
    setConsentId("consent-1");
    setQuizRecordId(quizId);
    void refreshQuiz(quizId);
  }, [quizId, refreshQuiz, setConsentId, setQuizRecordId]);
  return <ReviewPage publicView authorized={authorized} onDirtyChange={onDirtyChange} />;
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

    // 2. 授权后触发第 1 题重新生成：同卷第 2 题的编辑/通过/驳回/删除全部禁用
    const dirtySpy = vi.fn();
    rerender(
      <ToastProvider>
        <WorkflowProvider>
          <ReviewHarness quizId="quiz-ui-1" authorized={true} onDirtyChange={dirtySpy} />
        </WorkflowProvider>
      </ToastProvider>,
    );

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
});
