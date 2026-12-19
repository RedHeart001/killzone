import { describe, expect, it } from "vitest";
import { runAiGame } from "../src/ai/driver";
import {
  assertObservationSafe,
  observe,
  updateOrderBelief,
  type Observation,
  type OrderHistory,
} from "../src/ai/observation";
import { threatAt } from "../src/ai/utility";
import { enumerateCandidates } from "../src/ai/candidates";
import { legalActions } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { stateHash } from "../src/engine/canonical";
import { replayGame } from "../src/engine/replay";
import type { GameState } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 23（§27）：`updateOrderBelief` 用公开动作历史更新敌方 order 信念。
 * 这是工程启发式（规则未定义概率），仍不读敌方真实 order、不含骰点/种子。
 */

function legalAt(state: GameState) {
  return legalActions(enumerateCandidates(state, KT3_PARAMS), state, ctx);
}

function baseState(): GameState {
  // a1 激活中；b1 在 a1 射程与视线内；b2 在远端
  return makeDeployedState({
    operatives: makeDeployedState().operatives.map((o) => {
      if (o.id === "a1") return { ...o, position: { x: 4, y: 2 } };
      if (o.id === "a2") return { ...o, position: { x: 20, y: 4 } };
      if (o.id === "b1") return { ...o, position: { x: 10, y: 2 } };
      if (o.id === "b2") return { ...o, position: { x: 26, y: 20 } };
      return o;
    }),
  });
}

function beliefOf(obs: Observation, id: string) {
  return obs.enemyOrderBelief[id]!;
}

describe("updateOrderBelief：公开动作历史更新敌方 order 信念（§27）", () => {
  it("不传历史时观测仍只用先验（与既有 M4 口径一致）", () => {
    const state = baseState();
    const obs = observe(state, "alpha", legalAt(state), KT3_PARAMS);
    expect(beliefOf(obs, "b1")).toEqual({ engage: 0.5, conceal: 0.5 });
    expect(beliefOf(obs, "b2")).toEqual({ engage: 0.5, conceal: 0.5 });

    // 传空历史：与先验相同
    const obsEmpty = observe(state, "alpha", legalAt(state), KT3_PARAMS, {
      history: { actions: [] },
    });
    expect(obsEmpty.enemyOrderBelief).toEqual(obs.enemyOrderBelief);
    // 防御性拷贝：改返回值不影响先验
    const belief = updateOrderBelief(obsEmpty, undefined);
    belief.b1!.engage = 0.99;
    expect(obsEmpty.enemyOrderBelief.b1!.engage).toBe(0.5);
  });

  it("敌方本 TP 做过 Shoot/Charge/Guard ⇒ 只能是 Engage（封顶 0.95 / 0.05）", () => {
    const state = baseState();
    const obs = observe(state, "alpha", legalAt(state), KT3_PARAMS);
    for (const kind of ["shoot", "charge", "guard"] as const) {
      const history: OrderHistory = { actions: [{ actorId: "b1", kind, tp: state.tp }] };
      const belief = updateOrderBelief(obs, history);
      expect(belief.b1).toEqual({ engage: 0.95, conceal: 0.05 });
      expect(belief.b2).toEqual({ engage: 0.5, conceal: 0.5 });
    }
    // 两个 Engage 线索叠加也不会超过上限
    const both: OrderHistory = {
      actions: [
        { actorId: "b1", kind: "shoot", tp: state.tp },
        { actorId: "b1", kind: "charge", tp: state.tp },
      ],
    };
    expect(updateOrderBelief(obs, both).b1).toEqual({ engage: 0.95, conceal: 0.05 });
  });

  it("敌方本 TP 有动作但不含 Engage 专属动作 ⇒ 略偏 Conceal（0.4 / 0.6）", () => {
    const state = baseState();
    const obs = observe(state, "alpha", legalAt(state), KT3_PARAMS);
    for (const kind of ["reposition", "dash", "fight", "end_activation"] as const) {
      const belief = updateOrderBelief(obs, { actions: [{ actorId: "b1", kind, tp: state.tp }] });
      expect(belief.b1).toEqual({ engage: 0.4, conceal: 0.6 });
    }
  });

  it("只看当前 TP 与敌方在场 id：旧 TP 证据作废，友方/未知 id 忽略", () => {
    const state = baseState(); // tp 1
    const obs = observe(state, "alpha", legalAt(state), KT3_PARAMS);
    const history: OrderHistory = {
      actions: [
        { actorId: "b1", kind: "shoot", tp: 0 }, // 旧 TP：忽略
        { actorId: "a1", kind: "charge", tp: state.tp }, // 友方：忽略
        { actorId: "ghost", kind: "shoot", tp: state.tp }, // 不在场：忽略
      ],
    };
    const belief = updateOrderBelief(obs, history);
    expect(belief.b1).toEqual({ engage: 0.5, conceal: 0.5 });
    expect(Object.keys(belief).sort()).toEqual(["b1", "b2"]);
  });

  it("observe(..., { history }) 把更新后的信念放进观测；防泄漏断言仍通过", () => {
    const state = baseState();
    const legal = legalAt(state);
    const withHistory = observe(state, "alpha", legal, KT3_PARAMS, {
      history: { actions: [{ actorId: "b1", kind: "shoot", tp: state.tp }] },
    });
    expect(beliefOf(withHistory, "b1")).toEqual({ engage: 0.95, conceal: 0.05 });
    expect(beliefOf(withHistory, "b2")).toEqual({ engage: 0.5, conceal: 0.5 });
    assertObservationSafe(withHistory, state);

    // 观测形状不变：顶层键集合与无历史时一致
    const withoutHistory = observe(state, "alpha", legal, KT3_PARAMS);
    expect(Object.keys(withHistory).sort()).toEqual(Object.keys(withoutHistory).sort());
    // 历史里没有 order / 骰点字段，观测 JSON 也不出现（除了合法的 enemyOrderBelief 键名）
    expect(JSON.stringify(withHistory)).not.toContain(state.rng.seed);
    expect(JSON.stringify(withoutHistory.enemyOperatives)).not.toContain('"order"');
  });

  it("onGuard 先验保留：本 TP 无动作的 on guard 敌方仍为 0.9/0.1；有 Engage 线索也是 0.95", () => {
    const state = baseState();
    const stateGuard: GameState = {
      ...state,
      operatives: state.operatives.map((o) => (o.id === "b2" ? { ...o, onGuard: true } : o)),
    };
    const obs = observe(stateGuard, "alpha", legalAt(stateGuard), KT3_PARAMS);
    expect(beliefOf(obs, "b2")).toEqual({ engage: 0.9, conceal: 0.1 });
    const updated = updateOrderBelief(obs, {
      actions: [{ actorId: "b1", kind: "guard", tp: state.tp }],
    });
    expect(updated.b2).toEqual({ engage: 0.9, conceal: 0.1 });
    expect(updated.b1).toEqual({ engage: 0.95, conceal: 0.05 });
  });

  it("信念影响暴露评分：敌方能 Shoot 的线索提高 threatAt，偏 Conceal 时降低", () => {
    const state = baseState();
    const legal = legalAt(state);
    const neutral = observe(state, "alpha", legal, KT3_PARAMS);
    const engage = observe(state, "alpha", legal, KT3_PARAMS, {
      history: { actions: [{ actorId: "b1", kind: "shoot", tp: state.tp }] },
    });
    const conceal = observe(state, "alpha", legal, KT3_PARAMS, {
      history: { actions: [{ actorId: "b1", kind: "reposition", tp: state.tp }] },
    });
    const a1 = neutral.myOperatives.find((o) => o.id === "a1")!;
    const tNeutral = threatAt(neutral, a1, a1.position);
    const tEngage = threatAt(engage, a1, a1.position);
    const tConceal = threatAt(conceal, a1, a1.position);
    expect(tNeutral).toBeGreaterThan(0);
    expect(tEngage).toBeGreaterThan(tNeutral);
    expect(tConceal).toBeLessThan(tNeutral);
    // b1 的贡献按 P(engage) 线性缩放（b2 在三种观测里相同 ⇒ 差值只来自 b1）：
    // Engage 线索 0.95 vs 0.5 → +0.45；Conceal 线索 0.4 vs 0.5 → −0.1
    expect((tEngage - tNeutral) / (tNeutral - tConceal)).toBeCloseTo(0.45 / 0.1, 5);
  });

  it("AI 对局仍可复现且能完赛（历史是公开信息，不影响 N2 确定性）", () => {
    const setup = (seed: string) => ({ seed, alpha: alphaRoster(), beta: betaRoster() });
    const a = runAiGame(setup("m9-belief-determ"));
    const b = runAiGame(setup("m9-belief-determ"));
    expect(a.state.phase).toBe("game_end");
    expect(a.hash).toBe(b.hash);
    expect(a.replay.steps.map((s) => s.action)).toEqual(b.replay.steps.map((s) => s.action));
    expect(stateHash(a.state)).toBe(a.hash);
    const replay = replayGame(a.start, a.replay, KT3_PARAMS);
    expect(stateHash(replay.state)).toBe(a.hash);
  }, 60_000);
});
