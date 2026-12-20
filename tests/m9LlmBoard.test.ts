import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as boardIntentRoute } from "../src/app/api/llm/board-intent/route";
import { POST as saveAssignmentRoute } from "../src/app/api/llm/assignments/route";
import { POST as saveProviderRoute } from "../src/app/api/llm/providers/route";
import {
  assertTacticalSummarySafe,
  parseBoardIntentResult,
  parseTacticalSummary,
  requestTacticalIntentFromSummary,
  type BoardIntentResult,
  type TacticalSummary,
} from "../src/ai/intent";
import { DEFAULT_WEIGHTS, mergeWeights } from "../src/ai/utility";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import type { Action } from "../src/engine/types";
import type { LlmProvider } from "../src/ai/llm";
import { requestBoardIntent } from "../src/server/llmBoard";
import {
  LlmSettingsError,
  LlmSettingsService,
  getDefaultLlmService,
  resetDefaultLlmServiceForTests,
} from "../src/server/llmService";
import {
  aiAutoPlay,
  aiLlmAutoPlay,
  aiLlmStep,
  beginLlmIntent,
  createInitialUiState,
  dispatchAction,
  exportSnapshotText,
  finishLlmIntent,
  importSnapshotText,
  prepareLlmIntentRequest,
  resetGame,
  sendLlmIntentRequest,
  setAiControl,
  setAiLlmEnabled,
  type BoardIntentFetch,
  type UiState,
} from "../src/ui/gameController";
import {
  boardTacticalSummary,
  legalActionsFor,
  llmIntentWindow,
  mergeLlmWeights,
  parseBoardIntentResponse,
  recordLlmWeightsForSession,
  recordLlmWeightsForTurn,
  pendingTeam,
  type AiTurnState,
} from "../src/ui/engineBridge";

/**
 * Stage 35（§40）：LLM 战术意图接管当前棋盘会话。
 *
 * 验收口径：
 * - 客户端只上送脱敏 `TacticalSummary`（不含种子/敌方 order/骰点），服务端用
 *   `parseTacticalSummary` 严格重建校验，隐藏/未知字段与越界值一律 400；
 * - 服务端接口按已保存的 `llm_assignment` 取配置；无可用提供商时不联网直接回退（N1）；
 * - 生效权重不可变写入 `ReplayLog.llmWeights[tp]` 与 `AiTurnState.tpWeights[tp]`，
 *   同种子 + 同权重记录可重放（N2）；失败/超时/非法响应都退回默认权重并记中文日志；
 * - AI 提交仍只走 `dispatchAction → applyAction → commit` 单入口；关闭 LLM 时行为与 Stage 34 一致。
 */

const tempDirs: string[] = [];
const services: LlmSettingsService[] = [];

function newService(fetchImpl?: typeof fetch): LlmSettingsService {
  const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-board-"));
  tempDirs.push(rootDir);
  const service = new LlmSettingsService({
    rootDir,
    ...(fetchImpl !== undefined ? { fetchImpl } : {}),
  });
  services.push(service);
  return service;
}

const PROVIDER = {
  id: "gateway",
  name: "Local Gateway",
  protocol: "openai_compatible" as const,
  baseUrl: "https://gateway.example/v1",
  model: "demo-model",
  timeoutMs: 2000,
};

const VALID_INTENT = JSON.stringify({
  intent: "抢占中央射界",
  weights: { objective: 2, damage: 1.5 },
});

const VALID_SUMMARY: TacticalSummary = {
  phase: "turning_point",
  tp: 1,
  turnsRemaining: 4,
  perspective: "alpha",
  teams: ["alpha", "beta"],
  vp: { alpha: 0, beta: 1 },
  cp: { alpha: 2, beta: 1 },
  myOperatives: [
    { id: "a1", position: { x: 4, y: 2 }, woundsCurrent: 14, woundsMax: 14 },
  ],
  enemyOperatives: [
    { id: "b1", position: { x: 20, y: 20 }, woundsCurrent: 10, woundsMax: 14 },
  ],
  objectives: [
    {
      id: "center",
      kind: "primary",
      center: { x: 15, y: 11 },
      controller: null,
      controlledTps: {},
    },
  ],
};

function cloneSummary(over: Partial<TacticalSummary> = {}): TacticalSummary {
  return {
    ...(JSON.parse(JSON.stringify(VALID_SUMMARY)) as TacticalSummary),
    ...over,
  };
}

function openAiResponse(content: string): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
}

function openAiResponseSpy(content: string): {
  fetchImpl: typeof fetch;
  calls: Array<{ url: string; body: Record<string, unknown> }>;
} {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function boardResponse(
  summary: TacticalSummary,
  over: Partial<BoardIntentResult> = {},
): BoardIntentResult {
  return {
    ok: true,
    intent: "抢占中央射界",
    weights: { objective: 2, damage: 1.5 },
    fallback: false,
    attempts: 1,
    llmUsed: true,
    provider: "gateway",
    chain: ["gateway"],
    skipped: [],
    tp: summary.tp,
    perspective: summary.perspective,
    elapsedMs: 7,
    ...over,
  };
}

function unavailableResponse(summary: TacticalSummary): BoardIntentResult {
  return {
    ok: false,
    intent: null,
    weights: {},
    fallback: true,
    reason: "unavailable",
    error: "未配置可用的 LLM 提供商；按 N1 使用默认权重（未发网络请求）",
    attempts: 0,
    llmUsed: false,
    provider: null,
    chain: [],
    skipped: [],
    tp: summary.tp,
    perspective: summary.perspective,
    elapsedMs: 0,
  };
}

function okFetch(
  build: (summary: TacticalSummary) => unknown,
): { fetchImpl: BoardIntentFetch; calls: Array<{ url: string; body: Record<string, unknown> }> } {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl: BoardIntentFetch = async (input, init) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ url: input, body });
    const response = build(body.summary as TacticalSummary);
    return { ok: true, status: 200, json: async () => response };
  };
  return { fetchImpl, calls };
}

/** 通过 Action 单入口推进到 TP 开场（turning_point / strategy / roll）。 */
function reachTpOpening(seed: string): UiState {
  let ui = createInitialUiState(seed);
  let guard = 0;
  while (!llmIntentWindow(ui.session.state) && guard < 120) {
    const state = ui.session.state;
    const legal = legalActionsFor(state, ui.session.params);
    let action: Action | undefined;
    if (state.phase === "setup") {
      action = legal.find((a) => a.kind === "start_deployment");
    } else if (state.phase === "deploy") {
      if (Object.keys(state.dropZones).length === 0) {
        action = legal.find((a) => a.kind === "choose_drop_zone");
      } else {
        action = legal.find((a) => a.kind === "deploy");
      }
    }
    expect(action, `推进到 TP 开场失败：${state.phase}/${state.subPhase}/${state.strategyStep}`).toBeTruthy();
    ui = dispatchAction(ui, action!);
    expect(ui.error).toBeNull();
    guard += 1;
  }
  expect(llmIntentWindow(ui.session.state)).toBe(true);
  return ui;
}

function finishRequest(ui: UiState) {
  const prepared = prepareLlmIntentRequest(ui);
  expect(prepared.ok).toBe(true);
  if (!prepared.ok) throw new Error(prepared.detail);
  return prepared.request;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetDefaultLlmServiceForTests();
  for (const service of services.splice(0)) {
    try {
      service.close();
    } catch {
      /* 已关闭 */
    }
  }
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. 脱敏摘要校验与响应校验
// ---------------------------------------------------------------------------

describe("Stage 35 摘要与响应校验（§40）", () => {
  it("parseTacticalSummary：合法摘要重建为纯对象；隐藏字段/未知字段/越界/超长全部拒绝", () => {
    const ok = parseTacticalSummary(VALID_SUMMARY);
    expect(ok).toEqual({ ok: true, value: VALID_SUMMARY });
    if (ok.ok) expect(ok.value).not.toBe(VALID_SUMMARY);

    // 任意层级的隐藏字段（seed/order/骰点）都拒绝
    const withSeed = { ...VALID_SUMMARY, seed: "secret-seed" };
    expect(parseTacticalSummary(withSeed)).toMatchObject({ ok: false });
    const withOrder = {
      ...VALID_SUMMARY,
      enemyOperatives: [{ ...VALID_SUMMARY.enemyOperatives[0]!, order: "conceal" }],
    };
    const orderResult = parseTacticalSummary(withOrder);
    expect(orderResult.ok).toBe(false);
    if (!orderResult.ok) expect(orderResult.error).toContain("隐藏字段");
    expect(parseTacticalSummary({ ...VALID_SUMMARY, dice: [6, 6] }).ok).toBe(false);
    // 未知字段拒绝
    const unknown = parseTacticalSummary({ ...VALID_SUMMARY, extra: 1 });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toContain("字段集合");
    // 基础类型/范围/一致性
    expect(parseTacticalSummary(null).ok).toBe(false);
    expect(parseTacticalSummary([]).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, phase: "firefight" }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, tp: -1 }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, teams: ["alpha", "alpha"] }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, perspective: "gamma" }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, vp: { alpha: 0 } }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, vp: { alpha: 0, beta: -1 } }).ok).toBe(false);
    expect(parseTacticalSummary({ ...VALID_SUMMARY, cp: { alpha: 0, beta: 1.5 } }).ok).toBe(false);
    expect(
      parseTacticalSummary({
        ...VALID_SUMMARY,
        myOperatives: [{ id: "a1", position: { x: 1, y: 2 }, woundsCurrent: 15, woundsMax: 14 }],
      }).ok,
    ).toBe(false);
    expect(
      parseTacticalSummary({
        ...VALID_SUMMARY,
        myOperatives: [{ id: "a1", position: { x: 1e9, y: 2 }, woundsCurrent: 1, woundsMax: 14 }],
      }).ok,
    ).toBe(false);
    expect(
      parseTacticalSummary({
        ...VALID_SUMMARY,
        objectives: [
          { ...VALID_SUMMARY.objectives[0]!, controller: "gamma" },
        ],
      }).ok,
    ).toBe(false);
    expect(
      parseTacticalSummary({
        ...VALID_SUMMARY,
        vp: { alpha: 0, beta: 0 },
        extra: "x".repeat(21000),
      }).ok,
    ).toBe(false);
    // 合法但可选的 controlledTps 可缺省
    expect(parseTacticalSummary(cloneSummary()).ok).toBe(true);
  });

  it("parseBoardIntentResult：严格校验成功/回退/无提供商三种响应，拒绝未知字段与自相矛盾组合", () => {
    const success = boardResponse(VALID_SUMMARY);
    expect(parseBoardIntentResult(success)).toEqual({ ok: true, value: success });

    const unavailable = unavailableResponse(VALID_SUMMARY);
    const parsedUnavailable = parseBoardIntentResult(unavailable);
    expect(parsedUnavailable).toEqual({ ok: true, value: unavailable });

    const fallback = boardResponse(VALID_SUMMARY, {
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "invalid_json",
      error: "LLM 输出不是合法 JSON",
      attempts: 2,
    });
    expect(parseBoardIntentResult(fallback)).toEqual({ ok: true, value: fallback });

    // 未知字段（含隐藏字段名）拒绝
    expect(parseBoardIntentResult({ ...success, seed: "x" }).ok).toBe(false);
    // 自相矛盾组合拒绝
    expect(parseBoardIntentResult({ ...success, fallback: true }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, intent: null }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, reason: "timeout" }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, error: "不应出现" }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, weights: { objective: 9 } }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, weights: { unknown: 1 } }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...unavailable, attempts: 1 }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...unavailable, provider: "gateway" }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, llmUsed: false, provider: null }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, tp: 1.5 }).ok).toBe(false);
    expect(parseBoardIntentResult({ ...success, reason: "bad_reason" }).ok).toBe(false);
    expect(parseBoardIntentResult(null).ok).toBe(false);
  });

  it("requestTacticalIntentFromSummary：与 Observation 入口同口径，只发脱敏摘要", async () => {
    const { fetchImpl, calls } = openAiResponseSpy(VALID_INTENT);
    const service = newService(fetchImpl);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);
    const { provider } = service.resolveAssignmentProvider("firefight");
    expect(provider).not.toBeNull();

    const result = await requestTacticalIntentFromSummary(provider!, VALID_SUMMARY, {
      timeoutMs: 500,
    });
    expect(result).toMatchObject({
      ok: true,
      fallback: false,
      intent: "抢占中央射界",
      weights: { objective: 2, damage: 1.5 },
      attempts: 1,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://gateway.example/v1/chat/completions");
    const messages = calls[0]!.body.messages as Array<{ role: string; content: string }>;
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(JSON.parse(messages[1]!.content)).toEqual(VALID_SUMMARY);
    expect(messages[1]!.content).not.toContain("secret");
    expect(messages[1]!.content).not.toContain("seed");
    expect(messages[1]!.content).not.toContain("order");
  });
});

// ---------------------------------------------------------------------------
// 2. 服务端意图服务与 HTTP 路由
// ---------------------------------------------------------------------------

describe("Stage 35 服务端棋盘意图（§40）", () => {
  it("无可用提供商：不联网直接 llmUsed=false / fallback=true，TP 与视角来自已校验摘要", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}")) as unknown as typeof fetch;
    const service = newService(fetchSpy);
    const result = await requestBoardIntent({ service, summary: VALID_SUMMARY });
    expect(result).toMatchObject({
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "unavailable",
      attempts: 0,
      llmUsed: false,
      provider: null,
      chain: [],
      skipped: [],
      tp: 1,
      perspective: "alpha",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(parseBoardIntentResult(result).ok).toBe(true);
  });

  it("有已保存配置：按 llm_assignment 取主模型并走备选链；只发摘要、返回意图与原始权重", async () => {
    const spy = openAiResponseSpy(VALID_INTENT);
    const service = newService(spy.fetchImpl);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveProvider({ ...PROVIDER, id: "backup", name: "Backup", apiKey: "sk-key-2222" });
    service.saveAssignment("firefight", "gateway", ["backup"]);

    const result = await requestBoardIntent({ service, summary: VALID_SUMMARY });
    expect(result).toMatchObject({
      ok: true,
      intent: "抢占中央射界",
      weights: { objective: 2, damage: 1.5 },
      fallback: false,
      attempts: 1,
      llmUsed: true,
      chain: ["gateway", "backup"],
      skipped: [],
      tp: 1,
      perspective: "alpha",
    });
    expect(result.provider ?? "").toContain("chain(");
    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]!.url).toBe("https://gateway.example/v1/chat/completions");
    const messages = spy.calls[0]!.body.messages as Array<{ content: string }>;
    expect(JSON.parse(messages[1]!.content)).toEqual(VALID_SUMMARY);
  });

  it("自定义 purpose 走对应任务指派；未配置该 purpose 则回退不联网", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}")) as unknown as typeof fetch;
    const service = newService(fetchSpy);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);
    const other = await requestBoardIntent({ service, summary: VALID_SUMMARY, purpose: "other" });
    expect(other.llmUsed).toBe(false);
    expect(other.reason).toBe("unavailable");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("非法摘要（隐藏字段）在服务端直接 400 语义拒绝，不调用提供商", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}")) as unknown as typeof fetch;
    const service = newService(fetchSpy);
    await expect(
      requestBoardIntent({ service, summary: { ...VALID_SUMMARY, seed: "hidden" } }),
    ).rejects.toMatchObject({ code: "BAD_INPUT" });
    await expect(
      requestBoardIntent({
        service,
        summary: {
          ...VALID_SUMMARY,
          enemyOperatives: [{ ...VALID_SUMMARY.enemyOperatives[0]!, order: "engage" }],
        },
      }),
    ).rejects.toBeInstanceOf(LlmSettingsError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("输出格式错误重试一次；仍失败则 fallback=true、weights 为空且 attempts=2", async () => {
    const spy = openAiResponseSpy("这不是合法 JSON");
    const service = newService(spy.fetchImpl);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);

    const result = await requestBoardIntent({ service, summary: VALID_SUMMARY, timeoutMs: 500 });
    expect(result).toMatchObject({
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "invalid_json",
      attempts: 2,
      llmUsed: true,
    });
    expect(spy.calls).toHaveLength(2);
    expect(parseBoardIntentResult(result).ok).toBe(true);
  });

  it("超时不重试：fallback=true、reason=timeout、attempts=1", async () => {
    let calls = 0;
    const hanging = (async () => {
      calls += 1;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const service = newService(hanging);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);

    const result = await requestBoardIntent({ service, summary: VALID_SUMMARY, timeoutMs: 20 });
    expect(result).toMatchObject({
      ok: false,
      fallback: true,
      reason: "timeout",
      attempts: 1,
      llmUsed: true,
    });
    expect(calls).toBe(1);
  });

  it("Stage 38：requestTacticalIntentFromSummary 接入 signal：预先取消/进行中取消都立刻返回 cancelled 且不重试", async () => {
    const provider = (calls: { complete: number; aborted: boolean[] }): LlmProvider => ({
      name: "slow",
      complete(request) {
        calls.complete += 1;
        calls.aborted.push(request.signal.aborted);
        return new Promise<string>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
    });

    // 预先已取消：不发任何提供商调用
    const pre = new AbortController();
    pre.abort();
    const preCalls = { complete: 0, aborted: [] as boolean[] };
    const preResult = await requestTacticalIntentFromSummary(provider(preCalls), VALID_SUMMARY, {
      signal: pre.signal,
    });
    expect(preCalls.complete).toBe(0);
    expect(preResult).toMatchObject({
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "cancelled",
      attempts: 0,
    });
    expect(parseBoardIntentResult({ ...unavailableResponse(VALID_SUMMARY), reason: "cancelled", llmUsed: true, provider: "x", attempts: 0 }).ok).toBe(true);

    // 进行中取消：提供商 signal 被 abort，结果 cancelled 且只尝试 1 次（不重试）
    const mid = new AbortController();
    const midCalls = { complete: 0, aborted: [] as boolean[] };
    const pending = requestTacticalIntentFromSummary(provider(midCalls), VALID_SUMMARY, {
      signal: mid.signal,
      timeoutMs: 5000,
      maxAttempts: 2,
    });
    await Promise.resolve();
    mid.abort();
    const midResult = await pending;
    expect(midCalls.complete).toBe(1);
    expect(midResult).toMatchObject({
      ok: false,
      fallback: true,
      reason: "cancelled",
      attempts: 1,
    });
    expect(midCalls.aborted).toEqual([false]);

    // 没有 signal 时超时仍归为 timeout（旧口径不变）
    const timeoutResult = await requestTacticalIntentFromSummary(
      provider({ complete: 0, aborted: [] }),
      VALID_SUMMARY,
      { timeoutMs: 15 },
    );
    expect(timeoutResult).toMatchObject({ ok: false, fallback: true, reason: "timeout", attempts: 1 });
  });

  it("Stage 38：requestBoardIntent 透传 signal（取消返回 cancelled，不抛错）", async () => {
    const service = newService();
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);
    const controller = new AbortController();
    controller.abort();
    const result = await requestBoardIntent({
      service,
      summary: VALID_SUMMARY,
      signal: controller.signal,
    });
    expect(result).toMatchObject({
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "cancelled",
      llmUsed: true,
      attempts: 0,
    });
    expect(parseBoardIntentResult(result).ok).toBe(true);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it("Stage 38：POST /api/llm/board-intent 把 request.signal 透传到提供商调用（客户端断开即中止）", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-board-abort-"));
    tempDirs.push(rootDir);
    const oldEnv = process.env.KZ_DATA_DIR;
    process.env.KZ_DATA_DIR = rootDir;
    resetDefaultLlmServiceForTests();
    try {
      const service = getDefaultLlmService();
      service.saveProvider({ ...PROVIDER, apiKey: "sk-api-key-1234" });
      service.saveAssignment("firefight", "gateway", []);

      let providerSignal: AbortSignal | undefined;
      vi.stubGlobal("fetch", ((_url: string | URL | Request, init?: RequestInit) => {
        providerSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      }) as unknown as typeof fetch);

      const controller = new AbortController();
      const request = new Request("http://localhost/api/llm/board-intent", {
        method: "POST",
        body: JSON.stringify({ summary: VALID_SUMMARY, timeoutMs: 5000 }),
        signal: controller.signal,
      });
      const pending = boardIntentRoute(request);
      await new Promise((r) => setTimeout(r, 10));
      expect(providerSignal).toBeDefined();
      expect(providerSignal!.aborted).toBe(false);
      controller.abort();
      const res = await pending;
      expect(providerSignal!.aborted).toBe(true);
      expect(res.status).toBe(200);
      const parsed = parseBoardIntentResult(await res.json());
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.value).toMatchObject({
          ok: false,
          fallback: true,
          reason: "cancelled",
          llmUsed: true,
          provider: "openai:demo-model",
          attempts: 1,
        });
      }
    } finally {
      if (oldEnv === undefined) delete process.env.KZ_DATA_DIR;
      else process.env.KZ_DATA_DIR = oldEnv;
      resetDefaultLlmServiceForTests();
    }
  });

  it("POST /api/llm/board-intent：输入校验 400；无配置 200 回退；保存配置后 200 使用已存配置", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-board-api-"));
    tempDirs.push(rootDir);
    const oldEnv = process.env.KZ_DATA_DIR;
    process.env.KZ_DATA_DIR = rootDir;
    resetDefaultLlmServiceForTests();
    try {
      const post = (body: unknown) =>
        boardIntentRoute(
          new Request("http://localhost/api/llm/board-intent", {
            method: "POST",
            body: typeof body === "string" ? body : JSON.stringify(body),
          }),
        );

      // 非法 JSON / 缺 summary / 隐藏字段 / 未知字段 / 非法 purpose
      expect((await post("{")).status).toBe(400);
      expect((await post({})).status).toBe(400);
      const withSeed = await post({ summary: { ...VALID_SUMMARY, seed: "secret" } });
      expect(withSeed.status).toBe(400);
      const seedBody = (await withSeed.json()) as { code?: string; error?: string };
      expect(seedBody.code).toBe("BAD_INPUT");
      expect(seedBody.error ?? "").toContain("隐藏字段");
      expect((await post({ summary: { ...VALID_SUMMARY, extra: true } })).status).toBe(400);
      expect((await post({ summary: VALID_SUMMARY, purpose: "" })).status).toBe(400);
      expect((await post({ summary: VALID_SUMMARY, timeoutMs: 0 })).status).toBe(400);
      expect((await post({ summary: VALID_SUMMARY, maxAttempts: 9 })).status).toBe(400);

      // 未配置任何提供商：200 + 回退（不发网络请求）
      const networkSpy = vi.fn(async () => new Response("{}")) as unknown as typeof fetch;
      vi.stubGlobal("fetch", networkSpy);
      const offlineRes = await post({ summary: VALID_SUMMARY });
      expect(offlineRes.status).toBe(200);
      const offlineRaw = (await offlineRes.json()) as unknown;
      const offline = parseBoardIntentResult(offlineRaw);
      expect(offline.ok).toBe(true);
      if (offline.ok) {
        expect(offline.value).toMatchObject({
          ok: false,
          fallback: true,
          reason: "unavailable",
          llmUsed: false,
          attempts: 0,
          tp: 1,
          perspective: "alpha",
          weights: {},
        });
      }
      expect(networkSpy).not.toHaveBeenCalled();

      // 通过路由保存提供商 + 指派（密钥存表）；再请求时使用已保存配置调用主模型
      const saveRes = await saveProviderRoute(
        new Request("http://localhost/api/llm/providers", {
          method: "POST",
          body: JSON.stringify({ ...PROVIDER, apiKey: "sk-api-key-1234" }),
        }),
      );
      expect(saveRes.status).toBe(200);
      const assignRes = await saveAssignmentRoute(
        new Request("http://localhost/api/llm/assignments", {
          method: "POST",
          body: JSON.stringify({ purpose: "firefight", primaryId: "gateway", fallbackIds: [] }),
        }),
      );
      expect(assignRes.status).toBe(200);

      const providerCalls: Array<{ url: string; auth: string | null }> = [];
      vi.stubGlobal("fetch", (async (url: string | URL | Request, init?: RequestInit) => {
        providerCalls.push({
          url: String(url),
          auth: (init?.headers as Record<string, string> | undefined)?.authorization ?? null,
        });
        return new Response(
          JSON.stringify({ choices: [{ message: { content: VALID_INTENT } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as unknown as typeof fetch);

      const onlineRes = await post({ summary: VALID_SUMMARY, timeoutMs: 500 });
      expect(onlineRes.status).toBe(200);
      const onlineRaw = (await onlineRes.json()) as unknown;
      // 响应里只含意图与脱敏元数据，不含密钥/密文/请求摘要本身
      expect(JSON.stringify(onlineRaw)).not.toContain("sk-");
      expect(JSON.stringify(onlineRaw)).not.toContain("ciphertext");
      const online = parseBoardIntentResult(onlineRaw);
      expect(online.ok).toBe(true);
      if (online.ok) {
        expect(online.value).toMatchObject({
          ok: true,
          intent: "抢占中央射界",
          weights: { objective: 2, damage: 1.5 },
          fallback: false,
          llmUsed: true,
          provider: "openai:demo-model",
          chain: ["gateway"],
          tp: 1,
          perspective: "alpha",
          attempts: 1,
        });
      }
      expect(providerCalls).toEqual([
        { url: "https://gateway.example/v1/chat/completions", auth: "Bearer sk-api-key-1234" },
      ]);
    } finally {
      if (oldEnv === undefined) delete process.env.KZ_DATA_DIR;
      else process.env.KZ_DATA_DIR = oldEnv;
      resetDefaultLlmServiceForTests();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. 棋盘会话摘要、权重合并与不可变记录
// ---------------------------------------------------------------------------

describe("Stage 35 棋盘摘要与权重记录（§40）", () => {
  it("boardTacticalSummary：来自脱敏 Observation，只含公开字段，不含种子/order/骰点", () => {
    const seed = "m9-llm-board-summary";
    const ui = reachTpOpening(seed);
    const summary = boardTacticalSummary(ui.session, ui.ai, "off");
    expect(summary.phase).toBe("turning_point");
    expect(summary.tp).toBe(1);
    expect(summary.turnsRemaining).toBe(KT3_PARAMS.turningPoints);
    expect(summary.teams).toEqual(["alpha", "beta"]);
    expect(summary.perspective).toBe("alpha");
    expect(summary.myOperatives.length).toBeGreaterThan(0);
    expect(summary.enemyOperatives.length).toBeGreaterThan(0);
    // 明确不含隐藏信息
    const text = JSON.stringify(summary);
    expect(text).not.toContain(seed);
    expect(text).not.toContain("\"order\"");
    expect(text).not.toContain("\"seed\"");
    expect(text).not.toContain("\"dice\"");
    expect(text).not.toContain("\"rng\"");
    expect(() => assertTacticalSummarySafe(summary)).not.toThrow();
    // 服务端校验器接受客户端构造的摘要并重建
    const parsed = parseTacticalSummary(summary);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toEqual(summary);

    // 视角跟随接管阵营
    const betaSummary = boardTacticalSummary(ui.session, ui.ai, "beta");
    expect(betaSummary.perspective).toBe("beta");
    expect(betaSummary.myOperatives.map((o) => o.id).every((id) => id.startsWith("b-"))).toBe(true);
    expect(() => assertTacticalSummarySafe(betaSummary)).not.toThrow();
  });

  it("mergeLlmWeights：白名单键 + 0..5 有限数字，合并默认值且不污染 DEFAULT_WEIGHTS", () => {
    const before = { ...DEFAULT_WEIGHTS };
    const merged = mergeLlmWeights({
      objective: 3,
      damage: 0,
      unknown: 99,
      kill: -1,
      stun: 6,
      guard: Number.NaN,
    } as unknown as Record<string, number>);
    expect(merged).toEqual({ ...DEFAULT_WEIGHTS, objective: 3, damage: 0 });
    expect(DEFAULT_WEIGHTS).toEqual(before);
    expect(mergeLlmWeights()).toEqual(mergeWeights());
    expect(mergeLlmWeights()).not.toBe(DEFAULT_WEIGHTS);
    expect(mergeLlmWeights({})).toEqual(mergeWeights());
    // 返回对象可变不影响默认权重
    merged.objective = 99;
    expect(DEFAULT_WEIGHTS.objective).toBe(before.objective);
  });

  it("recordLlmWeightsForSession / ForTurn：不可变复制，只写权重不改状态/历史/回放步骤", () => {
    const ui = reachTpOpening("m9-llm-board-record");
    const weights = mergeWeights({ objective: 3 });
    const beforeHash = stateHash(ui.session.state);
    const beforeSteps = ui.session.replay.steps;

    const nextSession = recordLlmWeightsForSession(ui.session, 1, weights);
    expect(nextSession).not.toBe(ui.session);
    expect(nextSession.replay).not.toBe(ui.session.replay);
    expect(ui.session.replay.llmWeights).toEqual({});
    expect(nextSession.replay.llmWeights).toEqual({ 1: weights });
    expect(nextSession.replay.steps).toBe(beforeSteps);
    expect(nextSession.state).toBe(ui.session.state);
    expect(stateHash(nextSession.state)).toBe(beforeHash);
    // 不共享 llmWeights 对象
    expect(nextSession.replay.llmWeights).not.toBe(weights);
    expect(nextSession.replay.llmWeights[1]).not.toBe(weights);

    const second = recordLlmWeightsForSession(nextSession, 2, mergeWeights({ damage: 2 }));
    expect(second.replay.llmWeights[1]).toEqual(weights);
    expect(second.replay.llmWeights[2]).toEqual(mergeWeights({ damage: 2 }));
    expect(nextSession.replay.llmWeights[2]).toBeUndefined();

    const turn: AiTurnState = { tpWeights: {}, history: [{ actorId: "system", kind: "start_deployment", tp: 0 }] };
    const nextTurn = recordLlmWeightsForTurn(turn, 1, weights);
    expect(nextTurn).not.toBe(turn);
    expect(turn.tpWeights).toEqual({});
    expect(nextTurn.tpWeights[1]).toEqual(weights);
    expect(nextTurn.history).toBe(turn.history);
    expect(nextTurn.tpWeights[1]).not.toBe(weights);
  });

  it("parseBoardIntentResponse 与 ai 层共用同一校验器", () => {
    expect(parseBoardIntentResponse(boardResponse(VALID_SUMMARY)).ok).toBe(true);
    expect(parseBoardIntentResponse({ ...boardResponse(VALID_SUMMARY), seed: "x" }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 4. 控制器：请求准备、传输与应用（N1/N2）
// ---------------------------------------------------------------------------

describe("Stage 35 棋盘 LLM 意图控制器（§40）", () => {
  it("prepareLlmIntentRequest：关闭拒绝；不在 TP 开场拒绝；TP 开场生成脱敏请求；已记录拒绝", () => {
    let ui = createInitialUiState("m9-llm-board-prepare");
    const disabled = prepareLlmIntentRequest(ui);
    expect(disabled).toMatchObject({ ok: false, code: "disabled" });

    ui = setAiLlmEnabled(ui, true);
    expect(ui.aiLlmEnabled).toBe(true);
    expect(ui.log.at(-1)?.text).toBe("切换 LLM 意图接管");
    expect(setAiLlmEnabled(ui, true)).toBe(ui);
    const setup = prepareLlmIntentRequest(ui);
    expect(setup).toMatchObject({ ok: false, code: "not_window" });

    const atTp = setAiLlmEnabled(reachTpOpening("m9-llm-board-prepare"), true);
    const prepared = prepareLlmIntentRequest(atTp);
    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      expect(prepared.request.tp).toBe(1);
      expect(prepared.request.perspective).toBe(prepared.request.summary.perspective);
      expect(prepared.request.baseSeed).toBe(atTp.session.seed);
      expect(prepared.request.baseSteps).toBe(atTp.session.replay.steps.length);
      expect(parseTacticalSummary(prepared.request.summary).ok).toBe(true);
    }
    // 已有 PENDING 时拒绝新请求
    const pending: UiState = { ...atTp, aiLlmPendingTp: 1 };
    expect(prepareLlmIntentRequest(pending)).toMatchObject({ ok: false, code: "pending" });
    // 已记录权重后拒绝重复请求
    const recorded = finishLlmIntent(
      beginLlmIntent(atTp, finishRequest(atTp)),
      finishRequest(atTp),
      { ok: true, response: boardResponse(prepared.ok ? prepared.request.summary : VALID_SUMMARY) },
    );
    expect(prepareLlmIntentRequest(recorded)).toMatchObject({ ok: false, code: "already_recorded" });
  });

  it("sendLlmIntentRequest：POST /api/llm/board-intent 只发 { summary }；HTTP 错误与非 JSON 明确失败", async () => {
    const atTp = setAiLlmEnabled(reachTpOpening("m9-llm-board-send"), true);
    const request = finishRequest(atTp);
    const seen: Array<{ input: string; init: { method: string; headers: Record<string, string>; body: string } }> = [];
    const transport = await sendLlmIntentRequest(request, async (input, init) => {
      seen.push({ input, init });
      return { ok: true, status: 200, json: async () => boardResponse(request.summary) };
    });
    expect(transport.ok).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.input).toBe("/api/llm/board-intent");
    expect(seen[0]!.init.method).toBe("POST");
    expect(seen[0]!.init.headers["content-type"]).toBe("application/json");
    const sent = JSON.parse(seen[0]!.init.body) as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["summary"]);
    expect(sent.summary).toEqual(request.summary);
    const sentText = seen[0]!.init.body;
    expect(sentText).not.toContain(atTp.session.seed);
    expect(sentText).not.toContain("\"seed\"");
    expect(sentText).not.toContain("\"order\"");
    expect(sentText).not.toContain("\"dice\"");

    const http400 = await sendLlmIntentRequest(request, async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "摘要校验失败：隐藏字段", code: "BAD_INPUT" }),
    }));
    expect(http400).toMatchObject({ ok: false, reason: "provider_error" });
    if (!http400.ok) expect(http400.error).toContain("HTTP 400");

    const thrown = await sendLlmIntentRequest(request, async () => {
      throw new Error("offline");
    });
    expect(thrown).toMatchObject({ ok: false, reason: "provider_error" });
    if (!thrown.ok) expect(thrown.error).toContain("offline");

    const badJson = await sendLlmIntentRequest(request, async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("not json");
      },
    }));
    expect(badJson).toMatchObject({ ok: false, reason: "invalid_schema" });
  });

  it("finishLlmIntent 成功：写 ReplayLog.llmWeights 与 ai.tpWeights，不改状态/步骤，可导出快照恢复（N2）", () => {
    const start = setAiLlmEnabled(reachTpOpening("m9-llm-board-finish"), true);
    const request = finishRequest(start);
    const requested = beginLlmIntent(start, request);
    expect(requested.aiLlmPendingTp).toBe(1);
    expect(requested.notice ?? "").toContain("正在请求 LLM 战术意图");
    const beforeHash = stateHash(start.session.state);
    const beforeSteps = start.session.replay.steps.length;

    const done = finishLlmIntent(requested, request, {
      ok: true,
      response: boardResponse(request.summary),
    });
    expect(done.error).toBeNull();
    expect(done.aiLlmPendingTp).toBeNull();
    const expected = mergeWeights({ objective: 2, damage: 1.5 });
    expect(done.session.replay.llmWeights[1]).toEqual(expected);
    expect(done.ai.tpWeights[1]).toEqual(expected);
    expect(done.session.replay.steps).toHaveLength(beforeSteps);
    expect(stateHash(done.session.state)).toBe(beforeHash);
    expect(done.aiLlmLast).toMatchObject({
      tp: 1,
      perspective: request.perspective,
      ok: true,
      fallback: false,
      intent: "抢占中央射界",
      reason: null,
      error: null,
      provider: "gateway",
      llmUsed: true,
      weights: expected,
    });
    expect(done.log.some((e) => e.text === "请求 LLM 战术意图")).toBe(true);
    const lastLog = done.log.at(-1)!;
    expect(lastLog.kind).toBe("info");
    expect(lastLog.text).toBe("LLM 战术意图生效");
    expect(lastLog.detail ?? "").toContain("fallback=false");
    expect(lastLog.detail ?? "").toContain("ReplayLog.llmWeights");
    expect(lastLog.detail ?? "").toContain("gateway");
    expect(done.notice ?? "").toContain("抢占中央射界");

    // 导出/导入快照保留 llmWeights，并恢复 AI 权重；导入后不会重复请求
    const exported = exportSnapshotText(done);
    expect(exported.report.snapshotText).toBeTruthy();
    const imported = importSnapshotText(createInitialUiState(start.session.seed), exported.report.snapshotText!);
    expect(imported.error).toBeNull();
    expect(imported.session.replay.llmWeights[1]).toEqual(expected);
    expect(imported.ai.tpWeights[1]).toEqual(expected);
    expect(imported.aiLlmEnabled).toBe(false);
    expect(imported.aiLlmPendingTp).toBeNull();
    expect(imported.aiLlmLast).toBeNull();
    // 导入后同样认定该 TP 已记录
    const importedEnabled = setAiLlmEnabled(imported, true);
    expect(prepareLlmIntentRequest(importedEnabled)).toMatchObject({
      ok: false,
      code: "already_recorded",
    });
  });

  it("finishLlmIntent 回退：无提供商/非法响应/不一致/传输错误/过期都按 N1 处理并写中文日志", () => {
    const make = (seed: string) => {
      const start = setAiLlmEnabled(reachTpOpening(seed), true);
      const request = finishRequest(start);
      return { start, request, requested: beginLlmIntent(start, request) };
    };
    const defaults = mergeWeights();

    // 无可用提供商（未发网络）
    const a = make("m9-llm-board-unavailable");
    const unavailable = finishLlmIntent(a.requested, a.request, {
      ok: true,
      response: unavailableResponse(a.request.summary),
    });
    expect(unavailable.error).toBeNull();
    expect(unavailable.session.replay.llmWeights[1]).toEqual(defaults);
    expect(unavailable.ai.tpWeights[1]).toEqual(defaults);
    expect(unavailable.aiLlmLast).toMatchObject({
      ok: false,
      fallback: true,
      reason: "unavailable",
      llmUsed: false,
      provider: null,
      weights: defaults,
    });
    expect(unavailable.log.at(-1)?.text).toBe("LLM 战术意图回退默认权重");
    expect(unavailable.log.at(-1)?.detail ?? "").toContain("无可用 LLM 提供商");
    expect(unavailable.log.at(-1)?.detail ?? "").toContain("已按 N1 退回默认权重");
    expect(unavailable.notice ?? "").toContain("回退默认权重");

    // 非法响应（含隐藏字段 seed）
    const b = make("m9-llm-board-badschema");
    const badSchema = finishLlmIntent(b.requested, b.request, {
      ok: true,
      response: { ...boardResponse(b.request.summary), seed: "leak" },
    });
    expect(badSchema.aiLlmLast).toMatchObject({
      ok: false,
      fallback: true,
      reason: "invalid_schema",
    });
    expect(badSchema.log.at(-1)?.text).toBe("LLM 战术意图回退默认权重");
    expect(badSchema.session.replay.llmWeights[1]).toEqual(defaults);

    // tp 不一致（响应被错配）
    const c = make("m9-llm-board-mismatch");
    const mismatch = finishLlmIntent(c.requested, c.request, {
      ok: true,
      response: boardResponse(c.request.summary, { tp: c.request.tp + 1 }),
    });
    expect(mismatch.aiLlmLast).toMatchObject({
      ok: false,
      fallback: true,
      reason: "provider_error",
    });
    if (mismatch.aiLlmLast?.error) expect(mismatch.aiLlmLast.error).toContain("不一致");

    // 传输失败（网络）
    const d = make("m9-llm-board-transport");
    const transportFail = finishLlmIntent(d.requested, d.request, {
      ok: false,
      reason: "provider_error",
      error: "HTTP 500",
    });
    expect(transportFail.aiLlmLast).toMatchObject({
      ok: false,
      fallback: true,
      reason: "provider_error",
      error: "HTTP 500",
    });
    expect(transportFail.ai.tpWeights[1]).toEqual(defaults);
    expect(transportFail.error).toBeNull();

    // 过期：等待期间对局推进（经 Action 单入口），结果被丢弃且不写 llmWeights
    const e = make("m9-llm-board-stale");
    const legal = legalActionsFor(e.start.session.state, e.start.session.params);
    const action = legal.find((x) => x.kind === "roll_initiative");
    expect(action).toBeTruthy();
    const advanced = dispatchAction(e.requested, action!);
    expect(advanced.error).toBeNull();
    const stale = finishLlmIntent(advanced, e.request, {
      ok: true,
      response: boardResponse(e.request.summary),
    });
    expect(stale.aiLlmPendingTp).toBeNull();
    expect(stale.session.replay.llmWeights).toEqual({});
    expect(stale.ai.tpWeights).toEqual({});
    expect(stale.aiLlmLast).toBeNull();
    expect(stale.log.at(-1)?.text).toBe("LLM 意图结果已过期");
    expect(stale.error).toBeNull();
  });

  it("setAiLlmEnabled / resetGame / importSnapshotText：开关只改界面状态；新开一局关闭并清空权重", () => {
    let ui = reachTpOpening("m9-llm-board-toggle");
    expect(ui.aiLlmEnabled).toBe(false);
    const enabled = setAiLlmEnabled(ui, true);
    expect(enabled.session).toBe(ui.session);
    expect(enabled.ai).toBe(ui.ai);
    expect(enabled.aiLlmEnabled).toBe(true);
    expect(enabled.error).toBeNull();
    expect(enabled.notice ?? "").toContain("LLM 战术意图接管已开启");
    const disabled = setAiLlmEnabled(enabled, false);
    expect(disabled.aiLlmEnabled).toBe(false);
    expect(disabled.notice ?? "").toContain("LLM 战术意图接管已关闭");
    // 关闭等待标记
    const pending = { ...enabled, aiLlmPendingTp: 1 };
    expect(setAiLlmEnabled(pending, false).aiLlmPendingTp).toBeNull();

    // 记录权重后导出、导入保留开关，新开一局归零
    const request = finishRequest(enabled);
    const done = finishLlmIntent(beginLlmIntent(enabled, request), request, {
      ok: true,
      response: boardResponse(request.summary),
    });
    const exported = exportSnapshotText(done);
    const imported = importSnapshotText(enabled, exported.report.snapshotText!);
    expect(imported.aiLlmEnabled).toBe(true);
    expect(imported.aiLlmPendingTp).toBeNull();
    expect(imported.aiLlmLast).toBeNull();
    expect(imported.session.replay.llmWeights[1]).toEqual(mergeWeights({ objective: 2, damage: 1.5 }));
    expect(imported.ai.tpWeights[1]).toEqual(imported.session.replay.llmWeights[1]);

    const reset = resetGame(imported, "m9-llm-board-reset");
    expect(reset.aiLlmEnabled).toBe(false);
    expect(reset.aiLlmPendingTp).toBeNull();
    expect(reset.aiLlmLast).toBeNull();
    expect(reset.session.replay.llmWeights).toEqual({});
    expect(reset.ai.tpWeights).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// 5. LLM 接管下推演一步 / 自动推演（N1/N2）
// ---------------------------------------------------------------------------

describe("Stage 35 LLM 接管下的 AI 推演（§40）", () => {
  it("aiLlmStep：TP 开场先取意图再经 Action 单入口推一步；生效权重已记录，同种子可回放（N2）", async () => {
    const seed = "m9-llm-board-step";
    const ui = setAiLlmEnabled(reachTpOpening(seed), true);
    const beforeSteps = ui.session.replay.steps.length;
    const { fetchImpl, calls } = okFetch((summary) => boardResponse(summary));

    const stepped = await aiLlmStep(ui, fetchImpl);
    expect(stepped.error).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/api/llm/board-intent");
    expect(Object.keys(calls[0]!.body)).toEqual(["summary"]);
    const sentSummary = calls[0]!.body.summary as TacticalSummary;
    expect(sentSummary.tp).toBe(1);
    expect(JSON.stringify(sentSummary)).not.toContain(seed);
    expect(JSON.stringify(sentSummary)).not.toContain("\"seed\"");
    const expected = mergeWeights({ objective: 2, damage: 1.5 });
    expect(stepped.session.replay.llmWeights[1]).toEqual(expected);
    expect(stepped.ai.tpWeights[1]).toEqual(expected);
    expect(stepped.aiLlmPendingTp).toBeNull();
    expect(stepped.aiLlmLast?.ok).toBe(true);
    expect(stepped.session.replay.steps).toHaveLength(beforeSteps + 1);
    expect(stepped.ai.history).toHaveLength(stepped.session.replay.steps.length);
    expect(stepped.session.state).not.toBe(ui.session.state);
    expect(stepped.log.some((e) => e.text === "请求 LLM 战术意图")).toBe(true);
    expect(stepped.log.some((e) => e.text === "LLM 战术意图生效")).toBe(true);
    expect(stepped.log.some((e) => e.text === "AI 推演")).toBe(true);

    // N2：同初始状态 + 同动作序列 + 同权重记录 ⇒ 重放终局哈希一致
    const replayed = replayGame(stepped.session.initial!, stepped.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(stepped.session.state));
    expect(stepped.session.replay.llmWeights[1]).toEqual(expected);
  });

  it("aiLlmStep：无提供商/网络失败按 N1 退回默认权重并继续推进；开 LLM 但不在 TP 开场不联网", async () => {
    const defaults = mergeWeights();

    // 无提供商响应
    const a = setAiLlmEnabled(reachTpOpening("m9-llm-board-step-offline"), true);
    const noProvider = okFetch((summary) => unavailableResponse(summary));
    const fallback = await aiLlmStep(a, noProvider.fetchImpl);
    expect(fallback.error).toBeNull();
    expect(noProvider.calls).toHaveLength(1);
    expect(fallback.session.replay.llmWeights[1]).toEqual(defaults);
    expect(fallback.ai.tpWeights[1]).toEqual(defaults);
    expect(fallback.aiLlmLast).toMatchObject({ ok: false, fallback: true, reason: "unavailable" });
    expect(fallback.session.replay.steps).toHaveLength(a.session.replay.steps.length + 1);
    expect(fallback.log.at(-1)?.text).toBe("AI 推演");
    expect(fallback.log.some((e) => e.text === "LLM 战术意图回退默认权重")).toBe(true);

    // fetch 直接抛错（浏览器/网络层失败）
    const b = setAiLlmEnabled(reachTpOpening("m9-llm-board-step-throw"), true);
    let thrownCalls = 0;
    const thrown = await aiLlmStep(b, async () => {
      thrownCalls += 1;
      throw new Error("network down");
    });
    expect(thrownCalls).toBe(1);
    expect(thrown.error).toBeNull();
    expect(thrown.session.replay.llmWeights[1]).toEqual(defaults);
    expect(thrown.aiLlmLast).toMatchObject({ ok: false, fallback: true, reason: "provider_error" });
    expect(thrown.aiLlmLast?.error ?? "").toContain("network down");
    expect(thrown.session.replay.steps).toHaveLength(b.session.replay.steps.length + 1);

    // 开启 LLM 但当前不在 TP 开场：不发网络请求，按既有行为推一步
    const c = setAiLlmEnabled(createInitialUiState("m9-llm-board-step-notwindow"), true);
    let notWindowCalls = 0;
    const notWindow = await aiLlmStep(c, async () => {
      notWindowCalls += 1;
      throw new Error("不该联网");
    });
    expect(notWindowCalls).toBe(0);
    expect(notWindow.error).toBeNull();
    expect(notWindow.session.state.phase).toBe("deploy");
    expect(notWindow.session.replay.llmWeights).toEqual({});
  });

  it("aiLlmStep 关闭开关：行为与 Stage 34 逐字一致（不发网络请求）", async () => {
    const ui = reachTpOpening("m9-llm-board-step-disabled");
    let calls = 0;
    const stepped = await aiLlmStep(ui, async () => {
      calls += 1;
      throw new Error("关闭时不应联网");
    });
    expect(calls).toBe(0);
    expect(stepped.session.replay.llmWeights).toEqual({});
    expect(stepped.ai.tpWeights).toEqual({});
    expect(stepped.aiLlmLast).toBeNull();
  });

  it("aiLlmAutoPlay：每个 TP 开场各请求一次，4 个 TP 权重全部写入并打到终局（N2 可重放）", async () => {
    const seed = "m9-llm-board-auto";
    const ui = setAiLlmEnabled(reachTpOpening(seed), true);
    const { fetchImpl, calls } = okFetch((summary) =>
      boardResponse(summary, {
        intent: `TP${summary.tp}：抢占中央射界`,
        weights: { objective: 2 + summary.tp * 0.1, damage: 1.5 },
      }),
    );

    const done = await aiLlmAutoPlay(ui, fetchImpl);
    expect(done.error).toBeNull();
    expect(done.session.state.phase).toBe("game_end");
    expect(done.session.state.result).not.toBeNull();
    expect(done.aiLlmPendingTp).toBeNull();
    expect(done.session.replay.llmWeights[1]).toEqual(
      mergeWeights({ objective: 2.1, damage: 1.5 }),
    );
    expect(done.session.replay.llmWeights[2]).toEqual(
      mergeWeights({ objective: 2.2, damage: 1.5 }),
    );
    expect(done.session.replay.llmWeights[3]).toEqual(
      mergeWeights({ objective: 2.3, damage: 1.5 }),
    );
    expect(done.session.replay.llmWeights[4]).toEqual(
      mergeWeights({ objective: 2.4, damage: 1.5 }),
    );
    expect(Object.keys(done.ai.tpWeights).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    // 每个 TP 开场只请求一次
    expect(calls).toHaveLength(4);
    expect(calls.map((c) => (c.body.summary as TacticalSummary).tp)).toEqual([1, 2, 3, 4]);
    for (const call of calls) {
      expect(Object.keys(call.body)).toEqual(["summary"]);
      expect(call.url).toBe("/api/llm/board-intent");
      expect(JSON.stringify(call.body)).not.toContain(seed);
    }
    expect(done.log.filter((e) => e.text === "LLM 战术意图生效")).toHaveLength(4);
    expect(done.log.some((e) => e.text === "AI 自动推演完成")).toBe(true);
    expect(done.aiLlmLast).toMatchObject({ tp: 4, ok: true, intent: "TP4：抢占中央射界" });

    // 回放校验：同种子 + 动作序列 + 权重记录
    const replayed = replayGame(done.session.initial!, done.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(done.session.state));

    // N2：同种子 + 同确定性提供商响应 ⇒ 同动作序列、同权重、同终局哈希
    const ui2 = setAiLlmEnabled(reachTpOpening(seed), true);
    const { fetchImpl: fetch2 } = okFetch((summary) =>
      boardResponse(summary, {
        intent: `TP${summary.tp}：抢占中央射界`,
        weights: { objective: 2 + summary.tp * 0.1, damage: 1.5 },
      }),
    );
    const again = await aiLlmAutoPlay(ui2, fetch2);
    expect(again.session.replay.steps.map((s) => s.actionId)).toEqual(
      done.session.replay.steps.map((s) => s.actionId),
    );
    expect(again.session.replay.llmWeights).toEqual(done.session.replay.llmWeights);
    expect(stateHash(again.session.state)).toBe(stateHash(done.session.state));
  }, 60_000);

  it("aiLlmAutoPlay 无提供商回退：默认权重与关闭 LLM 的自动推演终局哈希一致（N1）", async () => {
    const seed = "m9-llm-board-auto-fallback";
    const start = reachTpOpening(seed);
    const offline = aiAutoPlay(start);
    expect(offline.error).toBeNull();
    expect(offline.session.state.phase).toBe("game_end");
    expect(offline.session.replay.llmWeights).toEqual({});

    const enabled = setAiLlmEnabled(reachTpOpening(seed), true);
    const { fetchImpl, calls } = okFetch((summary) => unavailableResponse(summary));
    const fallback = await aiLlmAutoPlay(enabled, fetchImpl);
    expect(fallback.error).toBeNull();
    expect(fallback.session.state.phase).toBe("game_end");
    expect(calls).toHaveLength(4);
    expect(Object.keys(fallback.session.replay.llmWeights).map(Number).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4,
    ]);
    for (const tp of [1, 2, 3, 4]) {
      expect(fallback.session.replay.llmWeights[tp]).toEqual(mergeWeights());
      expect(fallback.ai.tpWeights[tp]).toEqual(mergeWeights());
    }
    expect(fallback.log.filter((e) => e.text === "LLM 战术意图回退默认权重")).toHaveLength(4);
    // 默认权重下与关闭 LLM 的自动推演走出同一局（N1：LLM 不可用不改变对局）
    expect(fallback.session.replay.steps.map((s) => s.actionId)).toEqual(
      offline.session.replay.steps.map((s) => s.actionId),
    );
    expect(stateHash(fallback.session.state)).toBe(stateHash(offline.session.state));
  }, 60_000);

  it("aiLlmAutoPlay 与单阵营接管：只在 TP 开场取一次意图，停在人类阵营回合", async () => {
    const seed = "m9-llm-board-auto-takeover";
    const start = setAiControl(setAiLlmEnabled(reachTpOpening(seed), true), "alpha");
    const { fetchImpl, calls } = okFetch((summary) => boardResponse(summary));

    const done = await aiLlmAutoPlay(start, fetchImpl);
    expect(done.error).toBeNull();
    expect(done.aiControl).toBe("alpha");
    expect(done.session.state.phase).not.toBe("game_end");
    expect(pendingTeam(done.session.state)).toBe("beta");
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(calls[0]!.url).toBe("/api/llm/board-intent");
    expect(done.session.replay.llmWeights[1]).toEqual(mergeWeights({ objective: 2, damage: 1.5 }));
    expect(done.log.some((e) => e.text === "AI 自动推演暂停")).toBe(true);
    expect(done.notice ?? "").toContain("AI 接管 Alpha");
  }, 60_000);

  it("Stage 37：sendLlmIntentRequest 把 AbortSignal 传给 fetch；已中止/中止后返回 aborted 标记（不归类为提供商错误）", async () => {
    const atTp = setAiLlmEnabled(reachTpOpening("m9-llm-board-abort"), true);
    const request = finishRequest(atTp);
    const seen: Array<{ input: string; init: { method: string; signal?: AbortSignal } }> = [];
    const transport = await sendLlmIntentRequest(
      request,
      async (input, init) => {
        seen.push({ input, init });
        return { ok: true, status: 200, json: async () => boardResponse(request.summary) };
      },
      new AbortController().signal,
    );
    expect(transport.ok).toBe(true);
    expect(seen[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(seen[0]!.init.signal!.aborted).toBe(false);

    // 预先中止：不发网络请求，直接返回 aborted
    const pre = new AbortController();
    pre.abort();
    let called = 0;
    const preAborted = await sendLlmIntentRequest(
      request,
      async () => {
        called += 1;
        throw new Error("不应发起");
      },
      pre.signal,
    );
    expect(called).toBe(0);
    expect(preAborted).toMatchObject({
      ok: false,
      reason: "provider_error",
      aborted: true,
    });

    // 请求进行中被中止：底层 fetch 抛 AbortError ⇒ 同样标记 aborted
    const mid = new AbortController();
    const midPromise = sendLlmIntentRequest(
      request,
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
      mid.signal,
    );
    mid.abort();
    const midAborted = await midPromise;
    expect(midAborted).toMatchObject({ ok: false, aborted: true });

    // 没有 signal 时行为不变（向后兼容）
    const noSignal = await sendLlmIntentRequest(request, async () => {
      throw new Error("offline");
    });
    expect(noSignal).toMatchObject({ ok: false, reason: "provider_error" });
    expect(noSignal.ok || noSignal.aborted).toBeFalsy();
  });

  it("Stage 37：AbortSignal 取消后 finishLlmIntent 记「LLM 意图请求已取消」，不写权重/不更新 aiLlmLast；aiLlmStep / aiLlmAutoPlay 停止推演", async () => {
    const start = setAiLlmEnabled(reachTpOpening("m9-llm-board-abort-step"), true);
    const request = finishRequest(start);
    const requested = beginLlmIntent(start, request);
    const cancelled = finishLlmIntent(requested, request, {
      ok: false,
      reason: "provider_error",
      error: "LLM 意图请求已被调用方取消（AbortSignal）",
      aborted: true,
    });
    expect(cancelled.error).toBeNull();
    expect(cancelled.aiLlmPendingTp).toBeNull();
    expect(cancelled.session.replay.llmWeights).toEqual({});
    expect(cancelled.ai.tpWeights).toEqual({});
    expect(cancelled.aiLlmLast).toBeNull();
    expect(cancelled.log.at(-1)?.text).toBe("LLM 意图请求已取消");
    expect(cancelled.log.at(-1)?.detail ?? "").toContain("AbortSignal");

    // aiLlmStep：signal 在中途被中止 ⇒ 记取消、不写权重、也不替该 TP 推演一步
    const beforeSteps = start.session.replay.steps.length;
    const controller = new AbortController();
    const stepped = await aiLlmStep(
      start,
      async (_input, init) => {
        controller.abort();
        expect(init.signal?.aborted).toBe(true);
        throw new DOMException("Aborted", "AbortError");
      },
      undefined,
      undefined,
      controller.signal,
    );
    expect(stepped.error).toBeNull();
    expect(stepped.aiLlmPendingTp).toBeNull();
    expect(stepped.session.replay.steps).toHaveLength(beforeSteps);
    expect(stepped.session.replay.llmWeights).toEqual({});
    expect(stepped.log.at(-1)?.text).toBe("LLM 意图请求已取消");

    // aiLlmAutoPlay：取消后立即停止（不再发起后续 TP 请求/推演）
    const autoController = new AbortController();
    let autoCalls = 0;
    const auto = await aiLlmAutoPlay(
      start,
      async () => {
        autoCalls += 1;
        autoController.abort();
        throw new DOMException("Aborted", "AbortError");
      },
      undefined,
      undefined,
      undefined,
      autoController.signal,
    );
    expect(autoCalls).toBe(1);
    expect(auto.error).toBeNull();
    expect(auto.session.replay.steps).toHaveLength(beforeSteps);
    expect(auto.session.replay.llmWeights).toEqual({});
    expect(auto.log.at(-1)?.text).toBe("LLM 意图请求已取消");
  });

  it("等待中的请求：aiLlmStep / aiLlmAutoPlay 拒绝并记录中文错误，不覆盖等待状态", async () => {
    const start = setAiLlmEnabled(reachTpOpening("m9-llm-board-pending"), true);
    const pending: UiState = { ...start, aiLlmPendingTp: 1 };
    const calls: string[] = [];
    const step = await aiLlmStep(pending, async () => {
      calls.push("step");
      throw new Error("不应发起");
    });
    expect(calls).toEqual([]);
    expect(step.aiLlmPendingTp).toBe(1);
    expect(step.error ?? "").toContain("正在等待 TP 1");
    expect(step.log.at(-1)?.text).toBe("LLM 意图请求被拒绝");

    const auto = await aiLlmAutoPlay(pending, async () => {
      calls.push("auto");
      throw new Error("不应发起");
    });
    expect(calls).toEqual([]);
    expect(auto.aiLlmPendingTp).toBe(1);
    expect(auto.error ?? "").toContain("正在等待 TP 1");
  });
});
