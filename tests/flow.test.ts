import { describe, expect, it } from "vitest";
import {
  chooseInitiative,
  deploy,
  endActivation,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  startDeployment,
  strategicGambit,
} from "../src/engine/actions";
import { commit, findOperative } from "../src/engine/engine";
import { d6At } from "../src/engine/rng";
import type { Action, ActionKind, GameState, Operative } from "../src/engine/types";
import { ctx, makeDeployedState, makeState, PARAMS } from "./fixtures";

function mustRun(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

function runAll(state: GameState, actions: Action[]): GameState {
  return actions.reduce(mustRun, state);
}

function seedWhere(pred: (seed: string) => boolean, base = "flow-test"): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

function resetOps(state: GameState): Operative[] {
  return state.operatives.map((o) => ({
    ...o,
    deployed: true,
    order: "engage" as const,
    activationState: "ready" as const,
    activationStarted: false,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    counteractedThisTp: false,
  }));
}

/** 停在某个 TP 的 Strategy 子阶段。默认 TP1、initiative=alpha。 */
function strategyState(step: "roll" | "decide" | "gambits", over: Partial<GameState> = {}): GameState {
  const base = makeState({
    phase: "turning_point",
    tp: 1,
    subPhase: "strategy",
    strategyStep: step,
    initiative: "alpha",
    activeTeam: null,
    activeOperativeId: null,
    initiativeDecider: null,
    operatives: makeState().operatives.map((o) => ({ ...o, deployed: true, order: "conceal" })),
    ...over,
  });
  return base;
}

describe("对局开始：setup → deploy", () => {
  it("setup 必须先 start_deployment；随机决定部署 initiative 且同种子可复现", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1));
    const make = () =>
      makeState({
        phase: "setup",
        tp: 0,
        initiative: null,
        activeTeam: null,
        rng: { seed, drawn: 0 },
      });

    const started = mustRun(make(), startDeployment());
    expect(started.phase).toBe("deploy");
    expect(started.initiative).not.toBeNull();
    expect(started.activeTeam).toBe(started.initiative);
    expect(started.rng.drawn).toBe(2);
    const [d0, d1] = [d6At(seed, 0), d6At(seed, 1)];
    expect(started.initiative).toBe(d0 > d1 ? "alpha" : "beta");

    // 同种子同一结果
    expect(mustRun(make(), startDeployment()).initiative).toBe(started.initiative);
    // 已离开 setup 后不能再做
    expect(commit(started, startDeployment(), ctx).ok).toBe(false);
  });

  it("部署掷骰平局则重掷，直到分出胜负", () => {
    const seed = seedWhere(
      (s) => d6At(s, 0) === d6At(s, 1) && d6At(s, 2) !== d6At(s, 3),
      "flow-tie",
    );
    const state = makeState({
      phase: "setup",
      initiative: null,
      activeTeam: null,
      rng: { seed, drawn: 0 },
    });
    const started = mustRun(state, startDeployment());
    expect(started.rng.drawn).toBe(4);
    expect(started.initiative).toBe(d6At(seed, 2) > d6At(seed, 3) ? "alpha" : "beta");
  });

  it("部署顺序：2 人队每次 1 人交替；全部部署后自动进入 TP1 Strategy 的 roll 步骤", () => {
    let s = makeState();
    s = mustRun(s, deploy("a1", { x: 4, y: 2 }));
    expect(s.activeTeam).toBe("beta");
    expect(commit(s, deploy("a2", { x: 12, y: 2 }), ctx).ok).toBe(false); // 还没轮到 alpha
    s = mustRun(s, deploy("b1", { x: 20, y: 21 }));
    expect(s.activeTeam).toBe("alpha");
    expect(commit(s, deploy("b2", { x: 26, y: 21 }), ctx).ok).toBe(false);
    s = mustRun(s, deploy("a2", { x: 12, y: 2 }));
    expect(s.activeTeam).toBe("beta");
    s = mustRun(s, deploy("b2", { x: 26, y: 21 }));

    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(1);
    expect(s.subPhase).toBe("strategy");
    expect(s.strategyStep).toBe("roll");
    expect(s.activeTeam).toBeNull();
    expect(s.activeOperativeId).toBeNull();
    expect(s.operatives.every((o) => o.deployed && o.order === "conceal")).toBe(true);
    // 部署结束后不能再部署
    expect(commit(s, deploy("a1", { x: 6, y: 2 }), ctx).ok).toBe(false);
  });

  it("部署批次按全队 1/3 向上取整：6 人队每批 2 人", () => {
    const baseOp = makeState().operatives[0]!;
    const ops: Operative[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        ...baseOp,
        id: `a${i + 1}`,
        team: "alpha",
        position: { x: 3 + i * 4, y: 2 },
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        ...baseOp,
        id: `b${i + 1}`,
        team: "beta",
        position: { x: 3 + i * 4, y: 20 },
      })),
    ];
    let s = makeState({ operatives: ops, activeTeam: "alpha", initiative: "alpha" });
    s = mustRun(s, deploy("a1", { x: 3, y: 2 }));
    expect(s.activeTeam).toBe("alpha"); // 本批第 1 人，继续
    s = mustRun(s, deploy("a2", { x: 7, y: 2 }));
    expect(s.activeTeam).toBe("beta"); // 本批 2 人放完，换边
    expect(commit(s, deploy("a3", { x: 11, y: 2 }), ctx).ok).toBe(false);
    s = runAll(s, [
      deploy("b1", { x: 3, y: 20 }),
      deploy("b2", { x: 7, y: 20 }),
      deploy("a3", { x: 11, y: 2 }),
      deploy("a4", { x: 15, y: 2 }),
      deploy("b3", { x: 11, y: 20 }),
      deploy("b4", { x: 15, y: 20 }),
      deploy("a5", { x: 19, y: 2 }),
      deploy("a6", { x: 23, y: 2 }),
      deploy("b5", { x: 19, y: 20 }),
      deploy("b6", { x: 23, y: 20 }),
    ]);
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(1);
    expect(s.subPhase).toBe("strategy");
    expect(s.strategyStep).toBe("roll");
  });
});

describe("Strategy phase：initiative → CP/Ready → gambits", () => {
  it("rollInitiative：点数高者决定；平局由当前没有 initiative 的一方决定", () => {
    const highSeed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "flow-init-high");
    const s1 = strategyState("roll", { rng: { seed: highSeed, drawn: 0 } });
    const rolled = mustRun(s1, rollInitiative());
    expect(rolled.rng.drawn).toBe(2);
    expect(rolled.strategyStep).toBe("decide");
    expect(rolled.initiativeDecider).toBe(d6At(highSeed, 0) > d6At(highSeed, 1) ? "alpha" : "beta");
    // 同一 TP 不能掷第二次
    expect(commit(rolled, rollInitiative(), ctx).ok).toBe(false);

    const tieSeed = seedWhere((s) => d6At(s, 0) === d6At(s, 1), "flow-init-tie");
    const tieAlphaInit = strategyState("roll", { initiative: "alpha", rng: { seed: tieSeed, drawn: 0 } });
    const r1 = mustRun(tieAlphaInit, rollInitiative());
    expect(r1.initiativeDecider).toBe("beta"); // alpha 当前有 initiative → beta 决定
    const tieBetaInit = strategyState("roll", { initiative: "beta", rng: { seed: tieSeed, drawn: 0 } });
    const r2 = mustRun(tieBetaInit, rollInitiative());
    expect(r2.initiativeDecider).toBe("alpha");
  });

  it("chooseInitiative：只有决定者能选；首个 Strategy 双方各 +1CP 并翻回 ready", () => {
    const operatives = makeState().operatives.map((o) => ({
      ...o,
      deployed: true,
      order: "engage" as const,
      activationState: "expended" as const,
      activationStarted: false,
      aplSpent: 2,
      actionsUsed: new Set<ActionKind>(["reposition"]),
      counteractedThisTp: true,
    }));
    const state = strategyState("decide", { initiative: "alpha", initiativeDecider: "beta", operatives });

    expect(commit(state, chooseInitiative("alpha", "alpha", PARAMS), ctx).ok).toBe(false); // 不是决定者
    expect(commit(state, chooseInitiative("beta", "gamma", PARAMS), ctx).ok).toBe(false); // 非法阵营

    const next = mustRun(state, chooseInitiative("beta", "beta", PARAMS));
    expect(next.initiative).toBe("beta");
    expect(next.initiativeDecider).toBeNull();
    expect(next.strategyStep).toBe("gambits");
    expect(next.activeTeam).toBe("beta");
    expect(next.cp).toEqual({
      alpha: PARAMS.startCp + PARAMS.firstStrategyPhaseCp,
      beta: PARAMS.startCp + PARAMS.firstStrategyPhaseCp,
    });
    expect(next.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: PARAMS.firstStrategyPhaseCp, reason: "strategy_phase_gain" },
      { tp: 1, team: "beta", delta: PARAMS.firstStrategyPhaseCp, reason: "strategy_phase_gain" },
    ]);
    for (const op of next.operatives) {
      expect(op.activationState).toBe("ready");
      expect(op.activationStarted).toBe(false);
      expect(op.aplSpent).toBe(0);
      expect(op.actionsUsed.size).toBe(0);
      expect(op.counteractedThisTp).toBe(false);
    }
  });

  it("第二个及之后的 TP：有 initiative 者 +1CP，无 initiative 者 +2CP", () => {
    const state = strategyState("decide", {
      tp: 2,
      initiative: "beta",
      initiativeDecider: "alpha",
      cp: { alpha: 0, beta: 0 },
      cpLedger: [],
    });
    const next = mustRun(state, chooseInitiative("alpha", "alpha", PARAMS));
    expect(next.cp).toEqual({
      alpha: PARAMS.laterStrategyPhaseCp.withInitiative,
      beta: PARAMS.laterStrategyPhaseCp.withoutInitiative,
    });
    expect(next.cpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 1, reason: "strategy_phase_gain" },
      { tp: 2, team: "beta", delta: 2, reason: "strategy_phase_gain" },
    ]);
  });

  it("gambits：从 initiative 方开始轮流，连续两次 pass 才进入 Firefight（先手先激活）", () => {
    const state = strategyState("gambits", { initiative: "beta", activeTeam: "beta" });
    let s = mustRun(state, passGambit("beta"));
    expect(s.subPhase).toBe("strategy");
    expect(s.activeTeam).toBe("alpha");
    expect(commit(s, passGambit("beta"), ctx).ok).toBe(false); // 没轮到 beta
    s = mustRun(s, passGambit("alpha"));
    expect(s.subPhase).toBe("firefight");
    expect(s.strategyStep).toBeNull();
    expect(s.activeTeam).toBe("beta");
    expect(s.activeOperativeId).toBeNull();
  });

  it("使用 gambit 会打断连续 pass 计数（pass → gambit → pass 仍未结束）", () => {
    const state = strategyState("gambits", { initiative: "alpha", activeTeam: "alpha", cp: { alpha: 2, beta: 2 } });
    let s = mustRun(state, passGambit("alpha"));
    s = mustRun(s, strategicGambit("beta", "implacable", PARAMS));
    s = mustRun(s, passGambit("alpha"));
    expect(s.subPhase).toBe("strategy");
    expect(s.activeTeam).toBe("beta");
    s = mustRun(s, passGambit("beta"));
    expect(s.subPhase).toBe("firefight");
    expect(s.activeTeam).toBe("alpha");
  });

  it("strategicGambit：1CP、每个同名每 TP 每方限一次、余额不足被拒", () => {
    const state = strategyState("gambits", { initiative: "alpha", activeTeam: "alpha", cp: { alpha: 2, beta: 0 } });
    let s = mustRun(state, strategicGambit("alpha", "blood_for_the_blood_god", PARAMS));
    expect(s.cp.alpha).toBe(1);
    expect(s.gambitsUsed.alpha).toEqual(["blood_for_the_blood_god"]);
    expect(s.cpLedger.at(-1)).toEqual({
      tp: 1,
      team: "alpha",
      delta: -1,
      reason: "strategic_gambit",
    });
    expect(s.activeTeam).toBe("beta");
    expect(commit(s, strategicGambit("alpha", "implacable", PARAMS), ctx).ok).toBe(false); // 没轮到 alpha

    s = mustRun(s, passGambit("beta"));
    expect(s.activeTeam).toBe("alpha");
    expect(commit(s, strategicGambit("alpha", "blood_for_the_blood_god", PARAMS), ctx).ok).toBe(false); // 同 TP 已用
    s = mustRun(s, strategicGambit("alpha", "implacable", PARAMS));
    expect(s.cp.alpha).toBe(0);
    s = mustRun(s, passGambit("beta"));
    expect(s.activeTeam).toBe("alpha");
    expect(commit(s, strategicGambit("alpha", "quicksilver_speed", PARAMS), ctx).ok).toBe(false); // CP 不足
    s = mustRun(s, passGambit("alpha"));
    expect(s.subPhase).toBe("firefight");
  });
});

describe("Firefight phase：交替激活、TP 循环与终局", () => {
  it("未选 order 不能动；同一时刻只有一名 active operative", () => {
    const state = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null, operatives: resetOps(makeDeployedState()) });
    expect(commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx).ok).toBe(false);
    const s = mustRun(state, setOrder("a1", "engage"));
    expect(s.activeOperativeId).toBe("a1");
    expect(commit(s, setOrder("a2", "engage"), ctx).ok).toBe(false);
    expect(commit(s, reposition("a2", { x: 14, y: 2 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(s, endActivation("a2"), ctx).ok).toBe(false);
  });

  it("双方交替激活；全部 expended 后 TP 结束并进入下一 TP 的 Strategy（干员保持 expended 直到 Ready step）", () => {
    let s = makeDeployedState({
      activeTeam: "alpha",
      activeOperativeId: null,
      initiative: "alpha",
      operatives: resetOps(makeDeployedState()),
    });
    s = mustRun(s, setOrder("a1", "engage"));
    s = mustRun(s, endActivation("a1"));
    expect(s.activeTeam).toBe("beta");
    expect(s.activeOperativeId).toBeNull();
    expect(commit(s, setOrder("a2", "engage"), ctx).ok).toBe(false); // 没轮到 alpha

    s = mustRun(s, setOrder("b1", "engage"));
    s = mustRun(s, endActivation("b1"));
    expect(s.activeTeam).toBe("alpha");

    s = mustRun(s, setOrder("a2", "engage"));
    s = mustRun(s, endActivation("a2"));
    expect(s.activeTeam).toBe("beta");

    s = mustRun(s, setOrder("b2", "engage"));
    s = mustRun(s, endActivation("b2"));
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(2);
    expect(s.subPhase).toBe("strategy");
    expect(s.strategyStep).toBe("roll");
    expect(s.activeTeam).toBeNull();
    expect(s.activeOperativeId).toBeNull();
    expect(s.initiativeDecider).toBeNull();
    expect(s.operatives.every((o) => o.activationState === "expended")).toBe(true);
    // 此时部署/火拼动作都不合法
    expect(commit(s, setOrder("a1", "engage"), ctx).ok).toBe(false);
    expect(commit(s, deploy("a1", { x: 4, y: 2 }), ctx).ok).toBe(false);
  });

  it("对方先耗尽且无可用反制干员时，己方连续激活剩余干员", () => {
    const base = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null });
    const state = {
      ...base,
      operatives: resetOps(base).map((o) =>
        o.team === "beta"
          ? { ...o, activationState: "expended" as const, counteractedThisTp: true }
          : o,
      ),
    };
    let s = mustRun(state, setOrder("a1", "engage"));
    s = mustRun(s, endActivation("a1"));
    expect(s.activeTeam).toBe("alpha"); // beta 已无 ready 且无人可反制
    s = mustRun(s, setOrder("a2", "engage"));
    s = mustRun(s, endActivation("a2"));
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(2);
    expect(s.subPhase).toBe("strategy");
  });

  it("第 4 个 TP 全部 expended → game_end", () => {
    const base = makeDeployedState({ tp: 4, activeTeam: "alpha", activeOperativeId: "a1" });
    const state = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.id === "a1"
          ? { ...o, deployed: true, activationState: "ready" as const, activationStarted: true, order: "engage" as const }
          : { ...o, deployed: true, activationState: "expended" as const, activationStarted: false },
      ),
    };
    const s = mustRun(state, endActivation("a1"));
    expect(s.phase).toBe("game_end");
    expect(s.tp).toBe(4);
    expect(s.subPhase).toBeNull();
    expect(s.strategyStep).toBeNull();
    expect(s.activeTeam).toBeNull();
    expect(s.activeOperativeId).toBeNull();
    expect(findOperative(s, "a1")!.activationState).toBe("expended");
  });
});
