// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GameShell as Page } from "../src/ui/GameShell";
import type { TacticalSummary } from "../src/ai/intent";
import type { Action } from "../src/engine/types";
import {
  createInitialUiState,
  dispatchAction,
  setAiLlmEnabled,
  type UiState,
} from "../src/ui/gameController";
import {
  legalActionsFor,
  llmIntentWindow,
  mergeLlmWeights,
} from "../src/ui/engineBridge";
import { useGameStore } from "../src/ui/gameStore";

/**
 * Stage 35（§40）：棋盘 AI 面板的 LLM 战术意图接管 UI（jsdom + mock fetch）。
 *
 * - 默认关闭：开关本身不联网；开启后仍需在 TP 开场请求/推演时才 POST；
 * - 显式请求走 `POST /api/llm/board-intent`，请求体只有脱敏摘要 `{ summary }`
 *   （不含种子/敌方 order/骰点）；响应生效后权重写入 ReplayLog.llmWeights 与 AI 运行时；
 * - 等待中显示「请求中…」并禁用推演按钮；失败/无提供商按 N1 退回默认权重；
 * - 关闭开关可取消等待；从正常开局自动推演时，到达 TP 开场才联网。
 */

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventPolyfill extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, params: PointerEventInit = {}) {
        super(type, params);
        this.pointerId = params.pointerId ?? 0;
        this.pointerType = params.pointerType ?? "mouse";
      }
    }
    window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
  }
});

interface FetchCall {
  url: string;
  method: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
}

function boardOk(
  summary: TacticalSummary,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ok: true,
    intent: `TP${summary.tp}：抢占中央射界`,
    weights: { objective: 2 + summary.tp * 0.1, damage: 1.5 },
    fallback: false,
    attempts: 1,
    llmUsed: true,
    provider: "gateway",
    chain: ["gateway"],
    skipped: [],
    tp: summary.tp,
    perspective: summary.perspective,
    elapsedMs: 6,
    ...over,
  };
}

function boardUnavailable(summary: TacticalSummary): Record<string, unknown> {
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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(
  handler: (summary: TacticalSummary, call: FetchCall) => Response | Promise<Response>,
): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const call: FetchCall = {
        url,
        method,
        body,
        ...(init?.signal !== undefined && init.signal !== null ? { signal: init.signal } : {}),
      };
      calls.push(call);
      return handler(body.summary as TacticalSummary, call);
    }),
  );
  return calls;
}

/** 通过控制器层 Action 单入口推进到 TP 开场（turning_point / strategy / roll）。 */
function reachTpOpening(seed: string): UiState {
  let ui = createInitialUiState(seed);
  let guard = 0;
  while (!llmIntentWindow(ui.session.state) && guard < 120) {
    const state = ui.session.state;
    const legal = legalActionsFor(state, ui.session.params);
    let action: Action | undefined;
    if (state.phase === "setup") action = legal.find((a) => a.kind === "start_deployment");
    else if (state.phase === "deploy") {
      action =
        Object.keys(state.dropZones).length === 0
          ? legal.find((a) => a.kind === "choose_drop_zone")
          : legal.find((a) => a.kind === "deploy");
    }
    expect(action).toBeTruthy();
    ui = dispatchAction(ui, action!);
    guard += 1;
  }
  expect(llmIntentWindow(ui.session.state)).toBe(true);
  return ui;
}

function seedAtTpOpening(seed: string): UiState {
  const ui = setAiLlmEnabled(reachTpOpening(seed), true);
  act(() => {
    useGameStore.setState(ui);
  });
  return ui;
}

beforeEach(() => {
  act(() => {
    useGameStore.setState(createInitialUiState("m9-llm-board-ui"));
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Stage 35 棋盘 LLM 意图接管 UI（jsdom，§40）", () => {
  it("LLM 接管控件默认关闭：开关本身不联网；开启后提示仍含 Action 单入口", () => {
    const calls = installFetch((summary) => jsonResponse(boardOk(summary)));
    render(<Page />);

    const toggle = screen.getByTestId("ai-llm-toggle") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("未开启");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("不发网络请求");
    expect((screen.getByTestId("ai-llm-intent-btn") as HTMLButtonElement).disabled).toBe(true);
    expect(calls).toEqual([]);

    fireEvent.click(toggle);
    let state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(true);
    expect(state.error).toBeNull();
    expect(state.log.at(-1)?.text).toBe("切换 LLM 意图接管");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("LLM 意图接管已开启");
    expect(screen.getByTestId("ai-hint").textContent).toContain("Action 单入口");
    expect(screen.getByTestId("ai-llm-weights").textContent).toContain("尚无记录的 LLM 权重");
    // 开关本身不触发任何网络请求
    expect(calls).toEqual([]);

    fireEvent.click(toggle);
    state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.log.at(-1)?.text).toBe("切换 LLM 意图接管");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("未开启");
    expect(calls).toEqual([]);
  });

  it("TP 开场显式请求：只 POST { summary }；权重写入 ReplayLog.llmWeights 与 AI；再推一步不重复请求", async () => {
    const seed = "m9-llm-board-ui-request";
    const atTp = seedAtTpOpening(seed);
    const calls = installFetch((summary) =>
      jsonResponse(
        boardOk(summary, {
          intent: "UI 抢占中央",
          weights: { objective: 2, damage: 1.5 },
        }),
      ),
    );
    render(<Page />);

    const requestBtn = screen.getByTestId("ai-llm-intent-btn") as HTMLButtonElement;
    expect(requestBtn.disabled).toBe(false);
    expect(requestBtn.textContent).toBe("请求 LLM 意图");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("LLM 意图接管已开启");

    fireEvent.click(requestBtn);
    await waitFor(() => expect(useGameStore.getState().aiLlmLast?.ok).toBe(true));

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/api/llm/board-intent");
    expect(calls[0]!.method).toBe("POST");
    expect(Object.keys(calls[0]!.body)).toEqual(["summary"]);
    const summaryKeys = Object.keys(calls[0]!.body.summary as Record<string, unknown>).sort();
    expect(summaryKeys).toEqual(
      [
        "cp",
        "enemyOperatives",
        "myOperatives",
        "objectives",
        "perspective",
        "phase",
        "teams",
        "tp",
        "turnsRemaining",
        "vp",
      ].sort(),
    );
    expect(JSON.stringify(calls[0]!.body)).not.toContain(seed);
    expect(JSON.stringify(calls[0]!.body)).not.toContain("\"seed\"");
    expect(JSON.stringify(calls[0]!.body)).not.toContain("\"order\"");

    const expected = mergeLlmWeights({ objective: 2, damage: 1.5 });
    let state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.llmWeights[1]).toEqual(expected);
    expect(state.ai.tpWeights[1]).toEqual(expected);
    expect(state.aiLlmLast).toMatchObject({
      tp: 1,
      ok: true,
      fallback: false,
      intent: "UI 抢占中央",
      provider: "gateway",
      weights: expected,
    });
    expect(state.notice ?? "").toContain("UI 抢占中央");
    expect(state.log.some((e) => e.text === "请求 LLM 战术意图")).toBe(true);
    expect(state.log.some((e) => e.text === "LLM 战术意图生效")).toBe(true);
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("UI 抢占中央");
    expect(screen.getByTestId("ai-llm-last").textContent).toContain("fallback=false");
    expect(screen.getByTestId("ai-llm-weights").textContent).toContain("TP 1");
    expect((screen.getByTestId("ai-llm-intent-btn") as HTMLButtonElement).disabled).toBe(true);

    // 再点 AI 推演一步：本 TP 已记录权重，不再发网络请求；仍经 Action 单入口推进
    const beforeSteps = state.session.replay.steps.length;
    fireEvent.click(screen.getByTestId("ai-step-btn"));
    await waitFor(() =>
      expect(useGameStore.getState().session.replay.steps.length).toBe(beforeSteps + 1),
    );
    state = useGameStore.getState();
    expect(calls).toHaveLength(1);
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.llmWeights[1]).toEqual(expected);
    expect(state.ai.tpWeights[1]).toEqual(expected);
  });

  it("等待态与 N1 回退：请求中禁用推演按钮；无提供商响应后写默认权重并显示回退", async () => {
    seedAtTpOpening("m9-llm-board-ui-pending");
    let release!: (response: Response) => void;
    const calls = installFetch(
      (summary) =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));

    let state = useGameStore.getState();
    expect(state.aiLlmPendingTp).toBe(1);
    expect(state.error).toBeNull();
    expect((screen.getByTestId("ai-llm-intent-btn") as HTMLButtonElement).textContent).toBe("请求中…");
    expect((screen.getByTestId("ai-step-btn") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("ai-auto-btn") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("正在请求服务端 LLM 战术意图（TP 1）");
    expect(screen.getByTestId("ai-llm-intent-btn").textContent).toBe("请求中…");

    const summary = calls[0]!.body.summary as TacticalSummary;
    act(() => {
      release(jsonResponse(boardUnavailable(summary)));
    });
    await waitFor(() => expect(useGameStore.getState().aiLlmLast?.fallback).toBe(true));

    const defaults = mergeLlmWeights();
    state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.llmWeights[1]).toEqual(defaults);
    expect(state.ai.tpWeights[1]).toEqual(defaults);
    expect(state.aiLlmLast).toMatchObject({
      ok: false,
      fallback: true,
      reason: "unavailable",
      llmUsed: false,
      provider: null,
    });
    expect(state.log.some((e) => e.text === "LLM 战术意图回退默认权重")).toBe(true);
    expect(state.notice ?? "").toContain("回退默认权重");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("回退默认权重");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("无可用 LLM 提供商");
    expect(screen.getByTestId("ai-llm-last").textContent).toContain("fallback=true");
    expect(screen.getByTestId("ai-llm-weights").textContent).toContain("TP 1");
    expect(screen.queryByTestId("error-banner")).toBeNull();
    // 推演按钮恢复可用（可继续用默认权重推演）；本 TP 已记录，请求按钮仍禁用
    expect((screen.getByTestId("ai-step-btn") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId("ai-auto-btn") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId("ai-llm-intent-btn") as HTMLButtonElement).disabled).toBe(true);
  });

  it("等待期间切换 AI 接管阵营不被旧响应覆盖；权重仍正常生效", async () => {
    seedAtTpOpening("m9-llm-board-ui-concurrent-control");
    let release!: (response: Response) => void;
    const calls = installFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));

    fireEvent.change(screen.getByTestId("ai-control-select"), { target: { value: "alpha" } });
    expect(useGameStore.getState().aiControl).toBe("alpha");
    expect(useGameStore.getState().aiLlmPendingTp).toBe(1);

    const summary = calls[0]!.body.summary as TacticalSummary;
    act(() => {
      release(jsonResponse(boardOk(summary, { weights: { kill: 3 } })));
    });
    await waitFor(() => expect(useGameStore.getState().aiLlmLast?.ok).toBe(true));
    const state = useGameStore.getState();
    expect(state.aiControl).toBe("alpha");
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.llmWeights[1]).toEqual(mergeLlmWeights({ kill: 3 }));
    expect(state.ai.tpWeights[1]).toEqual(mergeLlmWeights({ kill: 3 }));
  });

  it("自动推演跨 TP 等待：等待态逐 TP 更新（TP 1 → TP 2 …）并最终到终局", async () => {
    const seedAtTp = seedAtTpOpening("m9-llm-board-ui-auto-pending-tps");
    expect(seedAtTp.session.state.tp).toBe(1);
    const pendingResolvers: Array<(response: Response) => void> = [];
    const summaries: TacticalSummary[] = [];
    const calls = installFetch(
      (summary) =>
        new Promise<Response>((resolve) => {
          summaries.push(summary);
          pendingResolvers.push(resolve);
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-auto-btn"));

    for (const tp of [1, 2, 3, 4]) {
      await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(tp));
      expect(useGameStore.getState().session.state.tp).toBe(tp);
      expect(screen.getByTestId("ai-llm-status").textContent).toContain(
        `正在请求服务端 LLM 战术意图（TP ${tp}）`,
      );
      expect((screen.getByTestId("ai-auto-btn") as HTMLButtonElement).disabled).toBe(true);
      await waitFor(() => expect(pendingResolvers.length).toBe(tp));
      const summary = summaries[tp - 1]!;
      act(() => {
        pendingResolvers[tp - 1]!(jsonResponse(boardOk(summary)));
      });
    }
    await waitFor(
      () => expect(useGameStore.getState().session.state.phase).toBe("game_end"),
      { timeout: 15_000 },
    );
    const state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(calls).toHaveLength(4);
    expect(calls.map((c) => (c.body.summary as TacticalSummary).tp)).toEqual([1, 2, 3, 4]);
    expect(Object.keys(state.session.replay.llmWeights).map(Number).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4,
    ]);
  }, 60_000);

  it("自动推演等待中关闭 LLM 开关：迟到响应不推进对局、不写权重", async () => {
    const atTp = seedAtTpOpening("m9-llm-board-ui-auto-cancel");
    let release!: (response: Response) => void;
    const calls = installFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-auto-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));
    const stepsBefore = useGameStore.getState().session.replay.steps.length;
    expect(stepsBefore).toBe(atTp.session.replay.steps.length);

    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    let state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.state.phase).toBe("turning_point");
    expect(state.session.state.strategyStep).toBe("roll");

    const summary = calls[0]!.body.summary as TacticalSummary;
    act(() => {
      release(jsonResponse(boardOk(summary, { intent: "迟到自动推演" })));
    });
    await new Promise((r) => setTimeout(r, 20));
    state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.steps).toHaveLength(stepsBefore);
    expect(state.session.replay.llmWeights).toEqual({});
    expect(state.ai.tpWeights).toEqual({});
    expect(state.aiLlmLast).toBeNull();
    expect(state.log.some((e) => e.text === "AI 自动推演完成")).toBe(false);
    expect(state.log.some((e) => e.text === "LLM 战术意图生效")).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("关闭开关可取消等待中的请求：迟到响应不写权重、不改状态", async () => {
    seedAtTpOpening("m9-llm-board-ui-cancel");
    let release!: (response: Response) => void;
    const calls = installFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));

    const summary = calls[0]!.body.summary as TacticalSummary;
    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    let state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.log.at(-1)?.text).toBe("切换 LLM 意图接管");
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("未开启");

    act(() => {
      release(jsonResponse(boardOk(summary, { intent: "迟到意图" })));
    });
    await new Promise((r) => setTimeout(r, 20));
    state = useGameStore.getState();
    expect(state.session.replay.llmWeights).toEqual({});
    expect(state.ai.tpWeights).toEqual({});
    expect(state.aiLlmLast).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.error).toBeNull();
    expect(state.log.some((e) => e.text === "LLM 战术意图生效")).toBe(false);
    expect(screen.getByTestId("ai-llm-status").textContent).not.toContain("迟到意图");
  });

  it("从正常开局开启 LLM 接管并自动推演：到达 TP 开场才联网并显示等待态，4 个 TP 权重全部记录到终局", async () => {
    const seed = "m9-llm-board-ui-auto";
    let releaseFirst!: (response: Response) => void;
    let firstCall = true;
    const calls = installFetch((summary) => {
      if (firstCall) {
        firstCall = false;
        return new Promise<Response>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return jsonResponse(boardOk(summary));
    });
    render(<Page />);
    expect(useGameStore.getState().session.state.phase).toBe("setup");
    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByTestId("ai-auto-btn"));

    // 同步推进到 TP1 开场后开始联网：等待态应发布到 store / UI（不是停在 setup）
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));
    let state = useGameStore.getState();
    expect(state.session.state.phase).toBe("turning_point");
    expect(state.session.state.subPhase).toBe("strategy");
    expect(state.session.state.strategyStep).toBe("roll");
    expect(state.session.replay.steps.length).toBeGreaterThan(0);
    expect(state.session.replay.llmWeights).toEqual({});
    expect(screen.getByTestId("ai-llm-status").textContent).toContain("正在请求服务端 LLM 战术意图（TP 1）");
    expect((screen.getByTestId("ai-auto-btn") as HTMLButtonElement).disabled).toBe(true);
    expect(calls).toHaveLength(1);
    const firstSummary = calls[0]!.body.summary as TacticalSummary;
    expect(firstSummary.tp).toBe(1);

    act(() => {
      releaseFirst(jsonResponse(boardOk(firstSummary)));
    });
    await waitFor(
      () => expect(useGameStore.getState().session.state.phase).toBe("game_end"),
      { timeout: 15_000 },
    );

    state = useGameStore.getState();
    expect(state.error).toBeNull();
    expect(state.aiLlmPendingTp).toBeNull();
    expect(calls).toHaveLength(4);
    expect(calls.every((c) => c.url === "/api/llm/board-intent" && c.method === "POST")).toBe(true);
    expect(calls.map((c) => (c.body.summary as TacticalSummary).tp)).toEqual([1, 2, 3, 4]);
    for (const call of calls) {
      expect(Object.keys(call.body)).toEqual(["summary"]);
      expect(JSON.stringify(call.body)).not.toContain(seed);
      expect(JSON.stringify(call.body)).not.toContain("\"seed\"");
      expect(JSON.stringify(call.body)).not.toContain("\"order\"");
    }
    expect(Object.keys(state.session.replay.llmWeights).map(Number).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(state.session.replay.llmWeights[1]).toEqual(
      mergeLlmWeights({ objective: 2.1, damage: 1.5 }),
    );
    expect(state.session.replay.llmWeights[4]).toEqual(
      mergeLlmWeights({ objective: 2.4, damage: 1.5 }),
    );
    expect(Object.keys(state.ai.tpWeights).map(Number).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(state.log.filter((e) => e.text === "LLM 战术意图生效")).toHaveLength(4);
    expect(state.log.some((e) => e.text === "AI 自动推演完成")).toBe(true);
    expect(screen.getByTestId("event-log").textContent).toContain("LLM 战术意图生效");
    expect(screen.getByTestId("event-log").textContent).toContain("AI 自动推演完成");
    expect(screen.getByTestId("ai-llm-weights").textContent).toContain("TP 1, 2, 3, 4");
    expect(screen.getByTestId("ai-llm-last").textContent).toContain("fallback=false");
    expect(screen.getByTestId("ai-hint").textContent).toContain("对局已结束");
    expect((screen.getByTestId("ai-step-btn") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("ai-auto-btn") as HTMLButtonElement).disabled).toBe(true);
  }, 60_000);

  it("Stage 37：等待中的请求带 AbortSignal；关闭开关/重置/导入会中止底层请求且迟到结果被丢弃", async () => {
    seedAtTpOpening("m9-llm-board-ui-abort");
    const calls = installFetch(
      () => new Promise<Response>(() => {}),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));
    expect(calls).toHaveLength(1);
    const signal = calls[0]!.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);

    // 关闭开关 ⇒ 立刻中止底层请求（不只是丢弃迟到结果）
    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    expect(signal!.aborted).toBe(true);
    let state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.error).toBeNull();

    // 重新开启并请求，再用「新开一局」重置 ⇒ 同样中止旧请求且新局归零
    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));
    expect(calls).toHaveLength(2);
    const secondSignal = calls[1]!.signal!;
    expect(secondSignal.aborted).toBe(false);
    act(() => {
      useGameStore.getState().reset("m9-llm-board-ui-abort-reset");
    });
    expect(secondSignal.aborted).toBe(true);
    state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.session.replay.llmWeights).toEqual({});
    expect(state.error).toBeNull();
  });

  it("Stage 37：底层 fetch 因 AbortSignal 拒绝时不产生错误横幅/回退日志，也不写权重", async () => {
    seedAtTpOpening("m9-llm-board-ui-abort-finish");
    installFetch(
      (_summary, call) =>
        new Promise<Response>((_resolve, reject) => {
          call.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    render(<Page />);
    fireEvent.click(screen.getByTestId("ai-llm-intent-btn"));
    await waitFor(() => expect(useGameStore.getState().aiLlmPendingTp).toBe(1));
    fireEvent.click(screen.getByTestId("ai-llm-toggle"));
    await new Promise((r) => setTimeout(r, 10));
    const state = useGameStore.getState();
    expect(state.aiLlmEnabled).toBe(false);
    expect(state.aiLlmPendingTp).toBeNull();
    expect(state.error).toBeNull();
    expect(state.session.replay.llmWeights).toEqual({});
    expect(state.ai.tpWeights).toEqual({});
    expect(state.log.some((e) => e.text === "LLM 战术意图回退默认权重")).toBe(false);
    expect(state.log.some((e) => e.text === "LLM 意图结果已过期")).toBe(false);
    expect(screen.queryByTestId("error-banner")).toBeNull();
  });
});
