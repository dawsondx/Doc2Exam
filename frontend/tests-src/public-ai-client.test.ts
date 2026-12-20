import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  byokFingerprint,
  callAi,
  normalizeBaseUrl,
  redact,
  resetByok,
  saveByokConfig,
  sleepWithSignal,
} from "../src/public/aiClient";
import { parseLooseJson } from "../src/public/prompts";

beforeEach(() => {
  resetByok();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetByok();
});

describe("aiClient URL 规范化、指纹与跨路径隔离", () => {
  it("normalizeBaseUrl 小写 scheme/host、移除默认端口与末尾斜杠并保留路径", () => {
    expect(normalizeBaseUrl("HTTPS://API.Example.COM:443/Team-A/v1///")).toBe(
      "https://api.example.com/Team-A/v1",
    );
    expect(normalizeBaseUrl("http://LOCALHOST:80/v1/")).toBe("http://localhost/v1");
    expect(normalizeBaseUrl("http://127.0.0.1:8080/proxy/")).toBe("http://127.0.0.1:8080/proxy");
    expect(normalizeBaseUrl("https://api.deepseek.com/")).toBe("https://api.deepseek.com");
  });

  it("normalizeBaseUrl 显式拒绝 query、fragment、非 https 远端及凭据", () => {
    expect(() => normalizeBaseUrl("https://api.example.com/v1?api-version=2024-02-01")).toThrow(
      /查询参数/,
    );
    expect(() => normalizeBaseUrl("https://api.example.com/v1#docs")).toThrow(/锚点/);
    expect(() => normalizeBaseUrl("https://api.example.com/v1?")).toThrow(/查询参数/);
    expect(() => normalizeBaseUrl("http://api.example.com/v1")).toThrow(/https:\/\//);
    expect(() => normalizeBaseUrl("https://user:pass@api.example.com/v1")).toThrow(/账号密码/);
  });

  it("byokFingerprint 与 sameEndpoint 保留 URL 路径，同域不同路径不复用旧 Key", () => {
    saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "https://gateway.example.com/team-a/v1/",
      model: "deepseek-chat",
      remember: false,
      api_key: "sk-team-a-secret-key-123456",
    });
    const fpA = byokFingerprint();
    expect(fpA).toContain("https://gateway.example.com/team-a/v1");

    // 同端点（大小写/默认端口/末尾斜杠不同）留空 Key 可沿用
    const reused = saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "HTTPS://GATEWAY.EXAMPLE.COM:443/team-a/v1",
      model: "deepseek-chat",
      remember: false,
      api_key: "",
    });
    expect(reused.has_key).toBe(true);
    expect(byokFingerprint()).toBe(fpA);

    // 同域不同路径必须拒绝沿用旧 Key，且指纹不同
    expect(() =>
      saveByokConfig({
        preset: "custom",
        protocol: "openai",
        base_url: "https://gateway.example.com/team-b/v1",
        model: "deepseek-chat",
        remember: false,
        api_key: "",
      }),
    ).toThrow(/API Key/);

    saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "https://gateway.example.com/team-b/v1",
      model: "deepseek-chat",
      remember: false,
      api_key: "sk-team-b-secret-key-999999",
    });
    expect(byokFingerprint()).not.toBe(fpA);
    expect(byokFingerprint()).toContain("https://gateway.example.com/team-b/v1");
  });
});

describe("redact 脱敏与截断顺序", () => {
  it("API Key 跨越 240 字符边界时先完整脱敏再截断，绝不泄漏前缀", () => {
    const secret = "sk-live-secret-token-ABCDEF1234567890";
    const prefix = "E".repeat(215);
    const message = `${prefix} invalid key ${secret} rejected by upstream`;
    expect(message.indexOf(secret)).toBeLessThan(240);
    expect(message.indexOf(secret) + secret.length).toBeGreaterThan(240);
    const output = redact(message, secret);
    expect(output.length).toBeLessThanOrEqual(240);
    expect(output).not.toContain("sk-live");
    expect(output).not.toContain(secret.slice(0, 8));
    expect(output).toContain("[已隐藏]");
  });

  it("Bearer 凭据跨越截断边界同样在截断前隐藏", () => {
    const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload-cross-240-boundary";
    const message = `${"X".repeat(200)} Authorization: Bearer ${token}`;
    expect(message.indexOf(token)).toBeLessThan(240);
    expect(message.indexOf(token) + token.length).toBeGreaterThan(240);
    const output = redact(message, "");
    expect(output.length).toBeLessThanOrEqual(240);
    expect(output).not.toContain("eyJhbG");
    expect(output).toContain("Bearer [已隐藏]");
  });
});

describe("parseLooseJson 平衡大括号扫描器", () => {
  it("跳过前置说明中的无效大括号与尾注大括号，提取首个完整 JSON 对象", () => {
    const raw = `按 {points:[...]} 格式返回如下：
\`\`\`json
{"points":[{"source_block_id":"b1","content":"含转义引号\\"和花括号}的文本"}]}
\`\`\`
注：变量 {x} 来自原文第 2 条。`;
    const parsed = parseLooseJson(raw);
    expect(parsed).toEqual({
      points: [{ source_block_id: "b1", content: '含转义引号"和花括号}的文本' }],
    });
  });

  it("跳过前置未闭合大括号并提取后续合法 JSON 对象", () => {
    const raw = '说明：{未闭合前缀\n{"stem":"这是题干内容测试","answer":"正确","explanation":"这是解析说明"}\n尾注：{y}';
    expect(parseLooseJson(raw)).toEqual({
      stem: "这是题干内容测试",
      answer: "正确",
      explanation: "这是解析说明",
    });
  });

  it("遇到数组或无合法对象时返回 null", () => {
    expect(parseLooseJson('["not-an-object"]')).toBeNull();
    expect(parseLooseJson("没有任何 JSON 内容 {not valid}")).toBeNull();
  });
});

describe("AbortSignal 中止在途请求与退避睡眠", () => {
  it("sleepWithSignal 在中止信号触发时立即拒绝", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const wait = sleepWithSignal(30_000, controller.signal);
    controller.abort();
    await expect(wait).rejects.toMatchObject({ code: "CANCELLED" });
  });

  it("callAi 中止信号会立即中止在途 fetch 请求", async () => {
    saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "https://api.example.com/v1",
      model: "gpt-4o-mini",
      remember: false,
      api_key: "sk-test-abort-key-123456",
    });
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }),
    );

    const controller = new AbortController();
    const pending = callAi(
      { kind: "extraction", blocks: [{ id: "b1", text: "测试原文块内容。" }], quota: 2 },
      undefined,
      controller.signal,
    );
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);
    controller.abort();
    expect(capturedSignal?.aborted).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  });

  it("callAi 在 429 退避等待期间收到中止信号立即退出而不发起后续重试", async () => {
    vi.useFakeTimers();
    saveByokConfig({
      preset: "custom",
      protocol: "openai",
      base_url: "https://api.example.com/v1",
      model: "gpt-4o-mini",
      remember: false,
      api_key: "sk-test-retry-abort-123456",
    });
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: "rate limited" } }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "20" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const pending = callAi(
      { kind: "extraction", blocks: [{ id: "b1", text: "测试原文块内容。" }], quota: 2 },
      undefined,
      controller.signal,
    );
    const assertion = expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
