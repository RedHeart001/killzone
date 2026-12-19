import { describe, expect, it } from "vitest";
import { runAiGame, runAiGameAsync } from "../src/ai/driver";
import { BEHAVIOR_TREE_BRANCHES, runBehaviorTree } from "../src/ai/behaviorTree";
import { enumerateCandidates } from "../src/ai/candidates";
import {
  buildIntentPrompt,
  buildTacticalSummary,
  assertTacticalSummarySafe,
  parseIntentResponse,
  requestTacticalIntent,
  type TacticalSummary,
} from "../src/ai/intent";
import {
  LlmProviderError,
  createAnthropicProvider,
  createFallbackChainProvider,
  createOpenAiCompatibleProvider,
  type LlmPromptRequest,
  type LlmProvider,
} from "../src/ai/llm";
import {
  assertObservationSafe,
  observe,
  perspectiveTeam,
  type EnemyView,
  type Observation,
} from "../src/ai/observation";
import { DEFAULT_WEIGHTS, mergeWeights, rankActions, scoreAction } from "../src/ai/utility";
import { createOpenPlayGame } from "../src/data/openPlay";
import { auditState } from "../src/engine/audit";
import { stateHash } from "../src/engine/canonical";
import { commit, legalActions } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

function setup(seed: string) {
  return { seed, alpha: alphaRoster(), beta: betaRoster() };
}

function legalAt(state: GameState): Action[] {
  return legalActions(enumerateCandidates(state, KT3_PARAMS), state, ctx);
}

function observationAt(state: GameState, perspective = perspectiveTeam(state)): Observation {
  return observe(state, perspective, legalAt(state), KT3_PARAMS);
}

type Responder = (request: LlmPromptRequest, call: number) => string | Promise<string>;

function mockProvider(responder: Responder, name = "mock"): LlmProvider & { requests: LlmPromptRequest[] } {
  const requests: LlmPromptRequest[] = [];
  return {
    name,
    requests,
    async complete(request) {
      requests.push(request);
      return await responder(request, requests.length);
    },
  };
}

const VALID_INTENT = JSON.stringify({ intent: "抢占中央射界", weights: { objective: 2, damage: 1.5 } });

// ---------------------------------------------------------------------------
// 1. 行为树：部署/策略流程只从合法动作里选，Firefight 交还效用评分
// ---------------------------------------------------------------------------

describe("M5 行为树：部署/策略流程", () => {
  it("setup → 选边 → 部署落点：分支命中且首选动作可被引擎 commit", () => {
    const initial = createOpenPlayGame(setup("m5-bt-deploy"));
    const btSetup = runBehaviorTree(observationAt(initial));
    expect(btSetup.handled).toBe(true);
    expect(btSetup.branch).toBe("setup.start_deployment");
    expect(btSetup.ranked[0]!.action.kind).toBe("start_deployment");
    expect(btSetup.ranked.every((r) => legalAt(initial).some((a) => a.id === r.action.id))).toBe(true);

    const afterStart = commit(initial, btSetup.ranked[0]!.action, ctx);
    expect(afterStart.ok).toBe(true);
    if (!afterStart.ok) return;
    expect(afterStart.state.phase).toBe("deploy");

    const btEdge = runBehaviorTree(observationAt(afterStart.state));
    expect(btEdge.handled).toBe(true);
    expect(btEdge.branch).toBe("deploy.choose_edge");
    const edgeAction = btEdge.ranked[0]!.action;
    expect(edgeAction.kind).toBe("choose_drop_zone");
    const expectedEdge = afterStart.state.initiative === "alpha" ? "top" : "bottom";
    expect(edgeAction.spec?.kind === "choose_drop_zone" && edgeAction.spec.edge).toBe(expectedEdge);

    const afterEdge = commit(afterStart.state, edgeAction, ctx);
    expect(afterEdge.ok).toBe(true);
    if (!afterEdge.ok) return;

    const btPlace = runBehaviorTree(observationAt(afterEdge.state));
    expect(btPlace.handled).toBe(true);
    expect(btPlace.branch).toBe("deploy.place");
    const placeAction = btPlace.ranked[0]!.action;
    expect(placeAction.kind).toBe("deploy");
    const afterPlace = commit(afterEdge.state, placeAction, ctx);
    expect(afterPlace.ok).toBe(true);
  });

  it("部署阶段只读取对方已公开（deployed）的落点，未部署位置变化不影响排序", () => {
    const initial = createOpenPlayGame(setup("m5-bt-hidden"));
    const started = commit(initial, runBehaviorTree(observationAt(initial)).ranked[0]!.action, ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const edge = runBehaviorTree(observationAt(started.state)).ranked[0]!.action;
    const chosen = commit(started.state, edge, ctx);
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    expect(chosen.state.phase).toBe("deploy");

    const obs = observationAt(chosen.state);
    const hiddenMoved: Observation = {
      ...obs,
      enemyOperatives: obs.enemyOperatives.map((enemy) =>
        enemy.deployed ? enemy : { ...enemy, position: { x: enemy.position.x + 7, y: enemy.position.y + 3 } },
      ),
    };
    const before = runBehaviorTree(obs);
    const after = runBehaviorTree(hiddenMoved);
    expect(before.branch).toBe("deploy.place");
    expect(before.ranked.map((r) => r.action.id)).toEqual(after.ranked.map((r) => r.action.id));
  });

  it("Strategy roll / decide / gambit：TP1 选自己、TP2 让出先手换 +2CP，gambit 固定 pass", () => {
    const rollState = makeDeployedState({
      tp: 1,
      subPhase: "strategy",
      strategyStep: "roll",
      activeOperativeId: null,
      activeTeam: null,
      initiative: "alpha",
      initiativeDecider: null,
    });
    const btRoll = runBehaviorTree(observationAt(rollState));
    expect(btRoll.branch).toBe("strategy.roll");
    expect(btRoll.ranked[0]!.action.kind).toBe("roll_initiative");

    const decideStateTp1 = makeDeployedState({
      tp: 1,
      subPhase: "strategy",
      strategyStep: "decide",
      activeOperativeId: null,
      activeTeam: null,
      initiative: "beta",
      initiativeDecider: "alpha",
    });
    const btDecide1 = runBehaviorTree(observationAt(decideStateTp1));
    expect(btDecide1.branch).toBe("strategy.decide");
    const chosen1 = btDecide1.ranked[0]!.action;
    expect(chosen1.kind).toBe("choose_initiative");
    expect(chosen1.spec?.kind === "choose_initiative" && chosen1.spec.chosenTeam).toBe("alpha");

    const decideStateTp2 = makeDeployedState({
      tp: 2,
      subPhase: "strategy",
      strategyStep: "decide",
      activeOperativeId: null,
      activeTeam: null,
      initiative: "alpha",
      initiativeDecider: "alpha",
    });
    const btDecide2 = runBehaviorTree(observationAt(decideStateTp2));
    const chosen2 = btDecide2.ranked[0]!.action;
    expect(chosen2.spec?.kind === "choose_initiative" && chosen2.spec.chosenTeam).toBe("beta");
    expect(commit(decideStateTp2, chosen2, ctx).ok).toBe(true);

    const gambitState = makeDeployedState({
      tp: 1,
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "beta",
      initiative: "beta",
      initiativeDecider: null,
    });
    const btGambit = runBehaviorTree(observationAt(gambitState));
    expect(btGambit.branch).toBe("strategy.gambit");
    expect(btGambit.ranked[0]!.action.kind).toBe("pass_gambit");
    expect(commit(gambitState, btGambit.ranked[0]!.action, ctx).ok).toBe(true);
  });

  it("Firefight 不归行为树管；全流程默认走行为树 + 效用评分", () => {
    expect(BEHAVIOR_TREE_BRANCHES).toContain("deploy.place");
    const firefightState = makeDeployedState();
    const bt = runBehaviorTree(observationAt(firefightState));
    expect(bt.handled).toBe(false);
    expect(bt.ranked).toEqual([]);

    const result = runAiGame(setup("m5-bt-ai"));
    expect(result.state.phase).toBe("game_end");
    expect(result.steps.some((s) => s.source === "behavior_tree")).toBe(true);
    expect(result.steps.some((s) => s.source === "utility")).toBe(true);
    expect(result.fallbacks).toBe(0);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// 2. LLM 意图解析、重试、超时与提供商/备选链
// ---------------------------------------------------------------------------

describe("M5 LLM 意图解析与调用", () => {
  const intentObservation = () =>
    observationAt(
      makeDeployedState({
        tp: 2,
        subPhase: "strategy",
        strategyStep: "roll",
        activeOperativeId: null,
        activeTeam: null,
        initiative: "alpha",
        initiativeDecider: null,
      }),
      "alpha",
    );

  it("parseIntentResponse：合法意图 + 部分权重通过；空串/非法 JSON/非法 schema 分别报原因", () => {
    const ok = parseIntentResponse(VALID_INTENT);
    expect(ok).toMatchObject({
      ok: true,
      value: { intent: "抢占中央射界", weights: { objective: 2, damage: 1.5 } },
    });
    expect(parseIntentResponse("   ")).toMatchObject({ ok: false, reason: "empty" });
    expect(parseIntentResponse("{")).toMatchObject({ ok: false, reason: "invalid_json" });
    expect(parseIntentResponse("[]")).toMatchObject({ ok: false, reason: "invalid_schema" });
    expect(parseIntentResponse('{"intent":"","weights":{}}')).toMatchObject({
      ok: false,
      reason: "invalid_schema",
    });
    expect(parseIntentResponse('{"intent":"x","weights":{"unknown":1}}')).toMatchObject({
      ok: false,
      reason: "invalid_schema",
    });
    expect(parseIntentResponse('{"intent":"x","weights":{"toString":1}}')).toMatchObject({
      ok: false,
      reason: "invalid_schema",
    });
    expect(parseIntentResponse('{"intent":"x","weights":{"damage":-0.1}}')).toMatchObject({
      ok: false,
      reason: "invalid_schema",
    });
    expect(parseIntentResponse('{"intent":"x","weights":{"damage":5.1}}')).toMatchObject({
      ok: false,
      reason: "invalid_schema",
    });
  });

  it("输出格式错误丢弃重试一次：第一次非法、第二次合法则采用", async () => {
    const provider = mockProvider((_req, call) => (call === 1 ? "not-json" : VALID_INTENT));
    const result = await requestTacticalIntent(provider, intentObservation(), { timeoutMs: 500 });
    expect(result).toMatchObject({
      ok: true,
      fallback: false,
      intent: "抢占中央射界",
      attempts: 2,
      weights: { objective: 2, damage: 1.5 },
    });
    expect(provider.requests).toHaveLength(2);
  });

  it("非法 JSON / 空串重试后仍失败：fallback=true 且原因正确", async () => {
    const badJson = mockProvider(() => "{{{");
    const r1 = await requestTacticalIntent(badJson, intentObservation(), { timeoutMs: 500 });
    expect(r1).toMatchObject({
      ok: false,
      fallback: true,
      reason: "invalid_json",
      attempts: 2,
      intent: null,
    });
    expect(badJson.requests).toHaveLength(2);

    const empty = mockProvider(() => "   \n");
    const r2 = await requestTacticalIntent(empty, intentObservation(), { timeoutMs: 500 });
    expect(r2).toMatchObject({ ok: false, fallback: true, reason: "empty", attempts: 2 });
    expect(empty.requests).toHaveLength(2);
  });

  it("超时不重试：立即回退并 abort signal；提供商错误同样回退", async () => {
    const hanging = mockProvider(() => new Promise<string>(() => {}));
    const timed = await requestTacticalIntent(hanging, intentObservation(), { timeoutMs: 20 });
    expect(timed).toMatchObject({ ok: false, fallback: true, reason: "timeout", attempts: 1 });
    expect(hanging.requests).toHaveLength(1);
    expect(hanging.requests[0]!.signal.aborted).toBe(true);

    const failing = mockProvider(() => {
      throw new LlmProviderError("auth", "密钥不对");
    });
    const errored = await requestTacticalIntent(failing, intentObservation(), { timeoutMs: 500 });
    expect(errored).toMatchObject({ ok: false, fallback: true, reason: "provider_error", attempts: 1 });
    expect(errored.error).toContain("密钥不对");
    expect(failing.requests).toHaveLength(1);
  });

  it("备选链：主模型报错或超时由备选接管；全失败才回退", async () => {
    const primaryFails = mockProvider(() => {
      throw new LlmProviderError("network", "主模型断网");
    }, "primary");
    const backup = mockProvider(() => VALID_INTENT, "backup");
    const chain = createFallbackChainProvider([primaryFails, backup]);
    expect(chain.requestBudget).toBe(2);
    const ok = await requestTacticalIntent(chain, intentObservation(), { timeoutMs: 100 });
    expect(ok).toMatchObject({ ok: true, fallback: false, intent: "抢占中央射界", attempts: 1 });
    expect(primaryFails.requests).toHaveLength(1);
    expect(backup.requests).toHaveLength(1);

    const hanging = mockProvider(() => new Promise<string>(() => {}), "hanging");
    const backup2 = mockProvider(
      () => JSON.stringify({ intent: "备选接管", weights: { damage: 1.2 } }),
      "backup2",
    );
    const chainTimeout = createFallbackChainProvider([hanging, backup2]);
    const rescued = await requestTacticalIntent(chainTimeout, intentObservation(), { timeoutMs: 30 });
    expect(rescued).toMatchObject({ ok: true, fallback: false, intent: "备选接管", attempts: 1 });
    expect(hanging.requests[0]!.signal.aborted).toBe(true);
    expect(backup2.requests).toHaveLength(1);

    const allFail = createFallbackChainProvider([
      mockProvider(() => {
        throw new LlmProviderError("auth", "primary auth");
      }),
      mockProvider(() => {
        throw new LlmProviderError("rate_limited", "backup 429");
      }),
    ]);
    const failed = await requestTacticalIntent(allFail, intentObservation(), { timeoutMs: 100 });
    expect(failed).toMatchObject({ ok: false, fallback: true, reason: "provider_error", attempts: 1 });
    expect(failed.error).toContain("backup 429");
  });

  it("OpenAI 兼容 / Anthropic 协议：地址、密钥、模型与错误分类", async () => {
    const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
    const openaiFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {}, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: VALID_INTENT } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const openai = createOpenAiCompatibleProvider({
      baseUrl: "https://llm.example.test/v1/",
      apiKey: "sk-test-secret",
      model: "mock-model",
      fetchImpl: openaiFetch,
    });
    const openaiResult = await requestTacticalIntent(openai, intentObservation(), { timeoutMs: 500 });
    expect(openaiResult.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://llm.example.test/v1/chat/completions");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(
      "Bearer sk-test-secret",
    );
    expect(calls[0]!.body.model).toBe("mock-model");
    const messages = calls[0]!.body.messages as Array<{ role: string; content: string }>;
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(messages[1]!.content).not.toContain("seed-for-tests");

    const authProvider = createOpenAiCompatibleProvider({
      baseUrl: "https://llm.example.test/v1",
      apiKey: "bad-key",
      model: "mock-model",
      fetchImpl: (async () => new Response("unauthorized", { status: 401 })) as typeof fetch,
    });
    await expect(
      authProvider.complete({ system: "s", user: "u", signal: new AbortController().signal }),
    ).rejects.toMatchObject({ kind: "auth" });

    const anthropicCalls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
    const anthropic = createAnthropicProvider({
      baseUrl: "https://anthropic.example.test/v1/",
      apiKey: "anth-key",
      model: "claude-mock",
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        anthropicCalls.push({
          url: String(url),
          init: init ?? {},
          body: JSON.parse(String(init?.body ?? "{}")),
        });
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "{\"intent\":\"A\",\"weights\":{}}" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch,
    });
    const anthropicText = await anthropic.complete({
      system: "sys",
      user: "usr",
      signal: new AbortController().signal,
    });
    expect(anthropicText).toContain("\"intent\":\"A\"");
    expect(anthropicCalls[0]!.url).toBe("https://anthropic.example.test/v1/messages");
    expect((anthropicCalls[0]!.init.headers as Record<string, string>)["x-api-key"]).toBe("anth-key");
    expect(anthropicCalls[0]!.body.model).toBe("claude-mock");
    expect(anthropicCalls[0]!.body.system).toBe("sys");
  });
});

// ---------------------------------------------------------------------------
// 3. M5 验收：非法 JSON / 超时 / 空串时对局继续，日志有 fallback 标记
// ---------------------------------------------------------------------------

describe("M5 LLM 容错：三种失败情形都能打完", () => {
  function assertFallbackReplay(result: Awaited<ReturnType<typeof runAiGameAsync>>) {
    expect(result.state.phase).toBe("game_end");
    expect(result.state.tp).toBe(KT3_PARAMS.turningPoints);
    expect(result.state.result).not.toBeNull();
    expect(result.fallbacks).toBe(0);
    expect(result.commits).toBe(result.replay.steps.length);
    expect(result.llmLog.map((entry) => entry.tp)).toEqual([1, 2, 3, 4]);
    expect(result.llmFallbacks).toBe(4);
    for (const entry of result.llmLog) {
      expect(entry.fallback).toBe(true);
      expect(entry.intent).toBeNull();
      expect(entry.weights).toEqual(mergeWeights(DEFAULT_WEIGHTS));
    }
    expect(Object.keys(result.replay.llmWeights).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    for (const tp of [1, 2, 3, 4]) {
      expect(result.replay.llmWeights[tp]).toEqual(mergeWeights(DEFAULT_WEIGHTS));
    }
    expect(auditState(result.state).ok).toBe(true);
    const replay = replayGame(result.start, result.replay, KT3_PARAMS);
    expect(stateHash(replay.state)).toBe(result.hash);
  }

  it("非法 JSON：每 TP 重试一次后回退，局面继续且有 fallback 标记", async () => {
    const provider = mockProvider(() => "这不是合法 JSON");
    const result = await runAiGameAsync(setup("m5-invalid-json"), {
      llm: provider,
      llmTimeoutMs: 200,
      llmMaxAttempts: 2,
    });
    assertFallbackReplay(result);
    expect(result.llmLog.every((entry) => entry.reason === "invalid_json" && entry.attempts === 2)).toBe(
      true,
    );
    expect(provider.requests).toHaveLength(8);
  }, 30_000);

  it("超时：每 TP 调一次即放弃并回退，局面继续且有 fallback 标记", async () => {
    const provider = mockProvider(() => new Promise<string>(() => {}));
    const result = await runAiGameAsync(setup("m5-timeout"), {
      llm: provider,
      llmTimeoutMs: 15,
      llmMaxAttempts: 2,
    });
    assertFallbackReplay(result);
    expect(result.llmLog.every((entry) => entry.reason === "timeout" && entry.attempts === 1)).toBe(
      true,
    );
    expect(provider.requests).toHaveLength(4);
    expect(provider.requests.every((request) => request.signal.aborted)).toBe(true);
  }, 30_000);

  it("空串：每 TP 重试一次后回退，局面继续且有 fallback 标记", async () => {
    const provider = mockProvider(() => "  \n\t ");
    const result = await runAiGameAsync(setup("m5-empty"), {
      llm: provider,
      llmTimeoutMs: 200,
      llmMaxAttempts: 2,
    });
    assertFallbackReplay(result);
    expect(result.llmLog.every((entry) => entry.reason === "empty" && entry.attempts === 2)).toBe(true);
    expect(provider.requests).toHaveLength(8);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// 4. 合法意图：每 TP 只调一次、权重注入与落盘、N1/N2/N3、摘要脱敏
// ---------------------------------------------------------------------------

describe("M5 LLM 意图接入驱动", () => {
  it("每 TP 开场只调一次，合法意图与权重写入 llmLog 与 ReplayLog.llmWeights；快照可恢复", async () => {
    const requestsByTp: Array<{ tp: number; turnsRemaining: number; perspective: string }> = [];
    const provider = mockProvider((request) => {
      const summary = JSON.parse(request.user) as TacticalSummary;
      requestsByTp.push({
        tp: summary.tp,
        turnsRemaining: summary.turnsRemaining,
        perspective: summary.perspective,
      });
      return JSON.stringify({
        intent: `TP${summary.tp}：抢占射界`,
        weights: { damage: 1 + summary.tp * 0.1, objective: 2 },
      });
    }, "valid-mock");
    const result = await runAiGameAsync(setup("m5-valid"), {
      llm: provider,
      llmTimeoutMs: 1000,
      llmPerspective: "alpha",
    });
    expect(result.state.phase).toBe("game_end");
    expect(result.fallbacks).toBe(0);
    expect(result.llmFallbacks).toBe(0);
    expect(result.llmLog).toHaveLength(4);
    expect(provider.requests).toHaveLength(4);
    expect(requestsByTp).toEqual([
      { tp: 1, turnsRemaining: 4, perspective: "alpha" },
      { tp: 2, turnsRemaining: 3, perspective: "alpha" },
      { tp: 3, turnsRemaining: 2, perspective: "alpha" },
      { tp: 4, turnsRemaining: 1, perspective: "alpha" },
    ]);
    for (let i = 0; i < 4; i++) {
      const tp = i + 1;
      const entry = result.llmLog[i]!;
      const expectedWeights = mergeWeights({ damage: 1 + tp * 0.1, objective: 2 });
      expect(entry.tp).toBe(tp);
      expect(entry.fallback).toBe(false);
      expect(entry.intent).toBe(`TP${tp}：抢占射界`);
      expect(entry.weights).toEqual(expectedWeights);
      expect(entry.attempts).toBe(1);
      expect(entry.provider).toBe("valid-mock");
      expect(result.replay.llmWeights[tp]).toEqual(expectedWeights);
    }

    // N2：同种子 + 同确定性提供商 ⇒ 同动作序列、同权重、同终局哈希，且可整局重放
    const providerB = mockProvider((request) => {
      const summary = JSON.parse(request.user) as TacticalSummary;
      return JSON.stringify({
        intent: `TP${summary.tp}：抢占射界`,
        weights: { damage: 1 + summary.tp * 0.1, objective: 2 },
      });
    }, "valid-mock");
    const again = await runAiGameAsync(setup("m5-valid"), {
      llm: providerB,
      llmTimeoutMs: 1000,
      llmPerspective: "alpha",
    });
    expect(again.hash).toBe(result.hash);
    expect(again.replay.steps.map((s) => s.action)).toEqual(result.replay.steps.map((s) => s.action));
    expect(again.replay.llmWeights).toEqual(result.replay.llmWeights);
    expect(stateHash(replayGame(result.start, result.replay, KT3_PARAMS).state)).toBe(result.hash);
    expect(auditState(result.state).ok).toBe(true);

    // 快照导出/导入保留 llmWeights
    const snapshot = exportSnapshot(result.state, result.replay, KT3_PARAMS);
    const restored = importSnapshot(snapshot, KT3_PARAMS.edition, KT3_PARAMS);
    expect(restored.replay.llmWeights).toEqual(result.replay.llmWeights);
    expect(restored.stateHash).toBe(result.hash);

    // 发给 LLM 的战况摘要：不含种子/骰子/敌方 order/隐藏台账，含公开战况
    const request = provider.requests[0]!;
    expect(request.user).not.toContain("m5-valid");
    expect(request.user).not.toContain('"order"');
    expect(request.user).not.toContain('"seed"');
    expect(request.user).not.toContain('"rng"');
    expect(request.user).not.toContain('"dice"');
    expect(request.user).not.toContain("rngCommitment");
    const summary = JSON.parse(request.user) as Record<string, unknown>;
    expect(summary).toMatchObject({
      phase: "turning_point",
      tp: 1,
      turnsRemaining: 4,
      perspective: "alpha",
      vp: { alpha: 0, beta: 0 },
    });
    expect(Object.keys(summary).sort()).toEqual(
      [
        "phase",
        "tp",
        "turnsRemaining",
        "perspective",
        "teams",
        "vp",
        "cp",
        "myOperatives",
        "enemyOperatives",
        "objectives",
      ].sort(),
    );
    const enemies = summary.enemyOperatives as Array<Record<string, unknown>>;
    expect(enemies).toHaveLength(6);
    for (const enemy of enemies) {
      expect(Object.keys(enemy).sort()).toEqual(
        ["id", "position", "woundsCurrent", "woundsMax"].sort(),
      );
    }
  }, 60_000);

  it("摘要包含 objective 控制状态但不泄漏敌方 order；摘要注入隐藏字段被断言拒绝", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "b1" || o.id === "b2"
          ? { ...o, order: "engage" as const }
          : o,
      ),
      objectives: [
        {
          id: "center",
          kind: "primary",
          zone: [
            { x: 12, y: 9 },
            { x: 18, y: 9 },
            { x: 18, y: 13 },
            { x: 12, y: 13 },
          ],
          controller: "alpha",
          controlledTps: { alpha: 2, beta: 1 },
        },
      ],
    });
    const obs = observationAt(state, "alpha");
    const summary = buildTacticalSummary(obs);
    expect(summary.objectives).toEqual([
      {
        id: "center",
        kind: "primary",
        center: { x: 15, y: 11 },
        controller: "alpha",
        controlledTps: { alpha: 2, beta: 1 },
      },
    ]);
    const text = JSON.stringify(summary);
    expect(text).not.toContain("seed-for-tests");
    expect(text).not.toContain('"order"');
    expect(() => assertTacticalSummarySafe(summary)).not.toThrow();
    const prompt = buildIntentPrompt(summary);
    expect(prompt.system).toContain("intent");
    expect(prompt.system).toContain("weights");
    expect(prompt.user).not.toContain("seed-for-tests");

    const leaked = {
      ...summary,
      enemyOperatives: summary.enemyOperatives.map((e) => ({ ...e, order: "engage" })),
    } as unknown as TacticalSummary;
    expect(() => assertTacticalSummarySafe(leaked)).toThrow(/order/);
  });

  it("LLM 权重只影响效用评分，不改规则/状态：同动作换权重只改变加权总分", () => {
    const state = makeDeployedState({
      tp: 2,
      subPhase: "strategy",
      strategyStep: "decide",
      activeOperativeId: null,
      activeTeam: null,
      initiative: "alpha",
      initiativeDecider: "alpha",
    });
    const obs = observationAt(state, "alpha");
    const legal = legalAt(state);
    const ranked = rankActions(obs, legal);
    const top = ranked[0]!.action;
    expect(top.kind).toBe("choose_initiative");
    expect(top.spec?.kind === "choose_initiative" && top.spec.chosenTeam).toBe("beta");
    const defaultScore = scoreAction(obs, top, mergeWeights());
    const zeroScore = scoreAction(obs, top, mergeWeights({ cp_conserve: 0 }));
    const highScore = scoreAction(obs, top, mergeWeights({ cp_conserve: 5 }));
    expect(defaultScore.total).toBeCloseTo(0.5, 10); // +2 CP × 0.25
    expect(zeroScore.total).toBe(0);
    expect(highScore.total).toBeCloseTo(10, 10); // +2 CP × 5
    // 评分只读 Observation，不产生新状态
    const before = stateHash(state);
    const rankedHigh = rankActions(obs, legal, mergeWeights({ cp_conserve: 5 }));
    expect(rankedHigh[0]!.score.total).toBeCloseTo(10, 10);
    expect(stateHash(state)).toBe(before);
  });

  it("N1：关闭行为树且无 LLM 仍完赛；LLM 失败 + 关闭行为树也仍完赛；同步入口拒绝 LLM", async () => {
    const offline = await runAiGameAsync(setup("m5-n1-offline"), { behaviorTree: false });
    expect(offline.state.phase).toBe("game_end");
    expect(offline.llmLog).toEqual([]);
    expect(offline.replay.llmWeights).toEqual({});
    expect(offline.steps.some((s) => s.source === "fallback_policy")).toBe(true);
    expect(offline.steps.some((s) => s.source === "utility")).toBe(true);

    const failing = mockProvider(() => "bad-json");
    const degraded = await runAiGameAsync(setup("m5-n1-degraded"), {
      behaviorTree: false,
      llm: failing,
      llmTimeoutMs: 100,
    });
    expect(degraded.state.phase).toBe("game_end");
    expect(degraded.llmFallbacks).toBe(4);
    expect(degraded.llmLog.every((entry) => entry.fallback)).toBe(true);
    expect(degraded.fallbacks).toBe(0);

    expect(() =>
      runAiGame(setup("m5-sync"), { llm: mockProvider(() => VALID_INTENT) }),
    ).toThrow(/runAiGameAsync/);
  }, 60_000);

  it("N3：LLM 耗时单独计入 llmLog.elapsedMs，不计入单步决策耗时", async () => {
    const slow = mockProvider(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
      return JSON.stringify({ intent: "慢意图", weights: { damage: 1 } });
    });
    const result = await runAiGameAsync(setup("m5-latency"), {
      llm: slow,
      llmTimeoutMs: 1000,
    });
    expect(result.state.phase).toBe("game_end");
    expect(result.llmLog).toHaveLength(4);
    expect(result.llmLog.every((entry) => entry.elapsedMs >= 20)).toBe(true);
    expect(result.maxDecisionMs).toBeLessThan(500);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// 5. M5 验收：Observation 不含骰子与敌方 order（类型测试 + 运行时断言）
// ---------------------------------------------------------------------------

describe("M5 Observation 类型与运行时防泄漏", () => {
  it("类型测试：EnemyView 无 order/隐藏台账，Observation 无 seed/rng/骰子字段", () => {
    function typeChecks(obs: Observation, enemy: EnemyView) {
      // @ts-expect-error EnemyView 不含 order
      void enemy.order;
      // @ts-expect-error EnemyView 不含 activationStarted
      void enemy.activationStarted;
      // @ts-expect-error EnemyView 不含 aplSpent
      void enemy.aplSpent;
      // @ts-expect-error Observation 不含 seed
      void obs.seed;
      // @ts-expect-error Observation 不含 rng
      void obs.rng;
      // @ts-expect-error Observation 不含 rngDraws（骰子消耗）
      void obs.rngDraws;
      // @ts-expect-error Observation 不含 dice
      void obs.dice;
      // @ts-expect-error Observation 不含 rolls
      void obs.rolls;
    }
    expect(typeof typeChecks).toBe("function");
  });

  it("运行时断言：observe 产物安全；注入敌方 order / 骰子 / seed / rng 一律被拒", () => {
    const state = makeDeployedState();
    const obs = observationAt(state, "alpha");
    assertObservationSafe(obs, state);
    expect(JSON.stringify(obs)).not.toContain(state.rng.seed);
    expect(JSON.stringify(obs.enemyOperatives)).not.toContain('"order"');
    for (const enemy of obs.enemyOperatives) {
      expect("order" in (enemy as unknown as Record<string, unknown>)).toBe(false);
    }

    const withOrder = {
      ...obs,
      enemyOperatives: obs.enemyOperatives.map((e, i) =>
        i === 0 ? { ...e, order: "conceal" } : e,
      ),
    } as unknown as Observation;
    expect(() => assertObservationSafe(withOrder, state)).toThrow(/order/);

    const withNestedDice = {
      ...obs,
      enemyOperatives: obs.enemyOperatives.map((e, i) =>
        i === 0 ? { ...e, nested: { diceRolls: [6, 1] } } : e,
      ),
    } as unknown as Observation;
    expect(() => assertObservationSafe(withNestedDice, state)).toThrow(/随机性|骰子/);

    expect(() =>
      assertObservationSafe({ ...obs, seed: state.rng.seed } as unknown as Observation, state),
    ).toThrow(/seed/);
    expect(() =>
      assertObservationSafe({ ...obs, rng: state.rng } as unknown as Observation, state),
    ).toThrow(/rng/);
    expect(() =>
      assertObservationSafe({ ...obs, rngCommitment: state.rng.seed } as Observation, state),
    ).toThrow(/随机种子原文/);
  });
});
