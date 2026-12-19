// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LlmSettings } from "../src/app/llm/LlmSettings";

/**
 * LLM 设置页 UI 测试（jsdom + @testing-library/react + mock fetch；§29）：
 * - 只通过 `/api/llm/*` 读写；无定时轮询；
 * - 展示提供商卡片（协议、地址、模型、超时、密钥尾号与指纹短码、最后测试类别与时间）；
 * - 连通性测试按钮只在点击时调用 POST .../test；保存按钮只在点击时 POST；
 * - 服务端返回的脱敏视图里永远没有明文密钥；
 * - 保存/测试失败时显示错误横幅且台账不变。
 */

interface ProviderVM {
  id: string;
  name: string;
  protocol: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  secret: { tail: string; fingerprint: string; fingerprintShort: string } | null;
  lastTest: {
    category: string;
    label: string;
    ok: boolean;
    testedAt: number | null;
    elapsedMs: number | null;
    message: string | null;
  } | null;
}

interface StateVM {
  generatedAt: number;
  edition: string;
  providers: ProviderVM[];
  assignments: { purpose: string; primaryId: string | null; fallbackIds: string[] }[];
  readiness?: { purpose: string; ready: boolean; chain: string[]; skipped: string[] }[];
  notices: string[];
}

function baseState(): StateVM {
  return {
    generatedAt: 1_900_000_000_000,
    edition: "llm-settings/1",
    providers: [
      {
        id: "gateway",
        name: "Local Gateway",
        protocol: "openai_compatible",
        baseUrl: "https://gateway.example/v1",
        model: "demo-model",
        timeoutMs: 4000,
        secret: { tail: "cdef", fingerprint: "f".repeat(64), fingerprintShort: "ffffffff" },
        lastTest: null,
      },
    ],
    assignments: [],
    notices: [],
  };
}

let responses: Array<{ match: (url: string, init?: RequestInit) => boolean; body: unknown; status?: number }> = [];
let requests: Array<{ url: string; method: string }> = [];

beforeEach(() => {
  responses = [];
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      requests.push({ url, method });
      const hit = responses.find((r) => r.match(url, init));
      if (!hit) return new Response(JSON.stringify({ error: `unexpected ${method} ${url}` }), { status: 500 });
      return new Response(JSON.stringify(hit.body), {
        status: hit.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LLM 设置页 UI（jsdom，§29）", () => {
  it("首屏只 GET 一次状态；渲染提供商卡片（含尾号与指纹短码）、协议与模型，无明文密钥", async () => {
    responses.push({ match: (url) => url === "/api/llm/providers", body: baseState() });
    const { container } = render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-provider-gateway")).toBeTruthy());

    expect(requests).toEqual([{ url: "/api/llm/providers", method: "GET" }]);
    const card = screen.getByTestId("llm-provider-gateway");
    expect(card.textContent).toContain("Local Gateway");
    expect(card.textContent).toContain("OpenAI 兼容协议");
    expect(card.textContent).toContain("https://gateway.example/v1");
    expect(card.textContent).toContain("demo-model");
    expect(card.textContent).toContain("4000ms");
    const secret = screen.getByTestId("llm-secret-gateway");
    expect(secret.textContent).toContain("cdef");
    expect(secret.textContent).toContain("ffffffff");
    expect(screen.getByTestId("llm-test-result-gateway").textContent).toContain("尚未测试连通性");
    expect(container.textContent).toContain("密钥单独存表");
    expect(container.textContent).not.toContain("sk-");
    // 无定时器：等待一段时间也不会再发请求
    await new Promise((r) => setTimeout(r, 30));
    expect(requests).toHaveLength(1);
  });

  it("点「连通性测试」才 POST .../test，并按类别显示结果与时间", async () => {
    const after = baseState();
    after.providers[0]!.lastTest = {
      category: "auth_failed",
      label: "密钥不对",
      ok: false,
      testedAt: 1_900_000_123_000,
      elapsedMs: 87,
      message: "gateway 请求失败（HTTP 401）",
    };
    after.notices = ["连通性测试：gateway → gateway 请求失败（HTTP 401）"];
    responses.push({ match: (url) => url === "/api/llm/providers", body: baseState() });
    responses.push({
      match: (url, init) => url === "/api/llm/providers/gateway/test" && init?.method === "POST",
      body: after,
    });

    render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-test-btn-gateway")).toBeTruthy());
    fireEvent.click(screen.getByTestId("llm-test-btn-gateway"));

    await waitFor(() =>
      expect(screen.getByTestId("llm-test-result-gateway").textContent).toContain("密钥不对"),
    );
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /api/llm/providers",
      "POST /api/llm/providers/gateway/test",
    ]);
    const result = screen.getByTestId("llm-test-result-gateway");
    expect(result.textContent).toContain("87ms");
    expect(result.textContent).toContain("HTTP 401");
    expect(screen.getByTestId("llm-notices").textContent).toContain("连通性测试");
  });

  it("表单保存：提交包含 apiKey（留空则不提交）的配置，成功后展示新尾号", async () => {
    const saved = baseState();
    saved.providers[0]!.secret = { tail: "9999", fingerprint: "a".repeat(64), fingerprintShort: "aaaaaaaa" };
    saved.notices = ["密钥已更新（尾号 9999）"];
    let sentBody: Record<string, unknown> | null = null;
    responses.push({ match: (url) => url === "/api/llm/providers", body: baseState() });
    // POST 用更具体的 match（method 判定）
    responses.unshift({
      match: (url, init) => url === "/api/llm/providers" && init?.method === "POST",
      body: saved,
    });
    const fetchMock = vi.mocked(globalThis.fetch);
    const originalImpl = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === "string" && init.method === "POST") sentBody = JSON.parse(init.body);
      return originalImpl(input, init);
    });

    render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-form-id")).toBeTruthy());

    fireEvent.change(screen.getByTestId("llm-form-id"), { target: { value: "gateway" } });
    fireEvent.change(screen.getByTestId("llm-form-name"), { target: { value: "Local Gateway" } });
    fireEvent.change(screen.getByTestId("llm-form-baseUrl"), { target: { value: "https://gateway.example/v1" } });
    fireEvent.change(screen.getByTestId("llm-form-model"), { target: { value: "demo-model" } });
    fireEvent.change(screen.getByTestId("llm-form-timeoutMs"), { target: { value: "4000" } });
    fireEvent.change(screen.getByTestId("llm-form-apiKey"), { target: { value: "sk-new-9999" } });
    fireEvent.click(screen.getByTestId("llm-save-btn"));

    await waitFor(() => expect(screen.getByTestId("llm-secret-gateway").textContent).toContain("9999"));
    expect(sentBody).toMatchObject({
      id: "gateway",
      name: "Local Gateway",
      protocol: "openai_compatible",
      baseUrl: "https://gateway.example/v1",
      model: "demo-model",
      timeoutMs: 4000,
      apiKey: "sk-new-9999",
    });
    // 界面上的输入框不会回显密钥到其他区域
    expect(screen.getByTestId("llm-notices").textContent).toContain("密钥已更新（尾号 9999）");
    expect(screen.getByTestId("llm-test-result-gateway").textContent).toContain("尚未测试连通性");

    // 密钥留空：提交体里不应出现 apiKey 字段
    fireEvent.change(screen.getByTestId("llm-form-apiKey"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("llm-save-btn"));
    await waitFor(() => expect(sentBody !== null && !("apiKey" in sentBody)).toBe(true));
  });

  it("服务端 400 时显示错误横幅并保留当前台账；保存任务指派走 POST /api/llm/assignments", async () => {
    const withAssign = baseState();
    withAssign.assignments = [{ purpose: "firefight", primaryId: "gateway", fallbackIds: [] }];
    responses.push({ match: (url) => url === "/api/llm/providers", body: baseState() });
    responses.unshift({
      match: (url, init) => url === "/api/llm/providers" && init?.method === "POST",
      body: { error: "protocol 取值非法：grpc", code: "BAD_INPUT" },
      status: 400,
    });
    responses.push({
      match: (url, init) => url === "/api/llm/assignments" && init?.method === "POST",
      body: withAssign,
    });

    render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-form-id")).toBeTruthy());

    fireEvent.change(screen.getByTestId("llm-form-id"), { target: { value: "gateway" } });
    fireEvent.click(screen.getByTestId("llm-save-btn"));
    await waitFor(() => expect(screen.getByTestId("llm-error")).toBeTruthy());
    expect(screen.getByTestId("llm-error").textContent).toContain("protocol 取值非法");
    // 台账不变：仍是原来的 gateway 卡片
    expect(screen.getByTestId("llm-secret-gateway").textContent).toContain("cdef");
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByTestId("llm-error")).toBeNull();

    fireEvent.change(screen.getByTestId("llm-assignment-primary"), { target: { value: "gateway" } });
    fireEvent.click(screen.getByTestId("llm-assignment-save"));
    await waitFor(() => expect(screen.getByTestId("llm-assignment-list")).toBeTruthy());
    expect(screen.getByTestId("llm-assignment-list").textContent).toContain("firefight");
    expect(screen.getByTestId("llm-assignment-list").textContent).toContain("gateway");
  });

  it("任务指派显示就绪度（可用链/跳过）；点「跑一局 AI 自演」才 POST /api/llm/ai-game 并显示摘要", async () => {
    const withAssign = baseState();
    withAssign.assignments = [{ purpose: "firefight", primaryId: "gateway", fallbackIds: ["no-key"] }];
    withAssign.readiness = [
      { purpose: "firefight", ready: true, chain: ["gateway"], skipped: ["no-key"] },
    ];
    responses.push({ match: (url) => url === "/api/llm/providers", body: withAssign });
    responses.unshift({
      match: (url, init) => url === "/api/llm/ai-game" && init?.method === "POST",
      body: {
        seed: "llm-settings-demo",
        purpose: "firefight",
        chain: ["gateway"],
        skipped: ["no-key"],
        llmUsed: true,
        hash: "a".repeat(64),
        commits: 133,
        decisions: 133,
        fallbacks: 0,
        llmFallbacks: 0,
        phase: "game_end",
        tp: 4,
        llmLog: [],
        llmWeightTps: [1, 2, 3, 4],
      },
    });

    render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-readiness-firefight")).toBeTruthy());
    expect(screen.getByTestId("llm-readiness-firefight").textContent).toContain("就绪 是");
    expect(screen.getByTestId("llm-readiness-firefight").textContent).toContain("gateway");
    expect(screen.getByTestId("llm-readiness-firefight").textContent).toContain("跳过 no-key");
    expect(screen.queryByTestId("llm-ai-result")).toBeNull();

    fireEvent.click(screen.getByTestId("llm-ai-run"));
    await waitFor(() => expect(screen.getByTestId("llm-ai-result")).toBeTruthy());
    const result = screen.getByTestId("llm-ai-result");
    expect(result.textContent).toContain("终局 game_end");
    expect(result.textContent).toContain("步数 133");
    expect(result.textContent).toContain("gateway");
    expect(result.textContent).toContain("LLM 权重 TP 1,2,3,4");
    expect(result.textContent).toContain("aaaaaaaaaaaaaaaa");
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /api/llm/providers",
      "POST /api/llm/ai-game",
    ]);
  });

  it("空列表时显示提示；点「编辑」把提供商配置回填表单（不回填密钥）；点「移除」发 DELETE", async () => {
    responses.push({ match: (url) => url === "/api/llm/providers", body: { ...baseState(), providers: [] } });
    const { unmount } = render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-empty")).toBeTruthy());
    expect(screen.getByTestId("llm-provider-count").textContent).toContain("0 个");
    unmount();
    cleanup();

    const afterDelete = { ...baseState(), providers: [], notices: ["已移除提供商 gateway"] };
    responses = [];
    requests = [];
    responses.push({ match: (url) => url === "/api/llm/providers", body: baseState() });
    responses.push({
      match: (url, init) => url === "/api/llm/providers/gateway" && init?.method === "DELETE",
      body: afterDelete,
    });

    render(<LlmSettings />);
    await waitFor(() => expect(screen.getByTestId("llm-edit-gateway")).toBeTruthy());
    fireEvent.click(screen.getByTestId("llm-edit-gateway"));
    expect((screen.getByTestId("llm-form-id") as HTMLInputElement).value).toBe("gateway");
    expect((screen.getByTestId("llm-form-baseUrl") as HTMLInputElement).value).toBe("https://gateway.example/v1");
    expect((screen.getByTestId("llm-form-apiKey") as HTMLInputElement).value).toBe("");

    fireEvent.click(screen.getByTestId("llm-delete-gateway"));
    await waitFor(() => expect(screen.getByTestId("llm-empty")).toBeTruthy());
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /api/llm/providers",
      "DELETE /api/llm/providers/gateway",
    ]);
  });
});
