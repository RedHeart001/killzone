import { describe, expect, it } from "vitest";
import { missionRulesToRuntime } from "../src/data/mission";
import { HIVESTORM_GREAT_GUN_FIRES_RULES } from "../src/data/missions/hivestorm";
import { chooseInitiative, endActivation, guard, setOrder } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit, SHOCKWAVE_TOKEN } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { d6At } from "../src/engine/rng";
import type { ActionKind, GameState, Operative, Point, TerrainFeature } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";

// ---------------------------------------------------------------------------
// Stage 31b：Hivestorm TP3 Devastating Report 的 Ready step 伤害与 Shockwave token（§36）
// ---------------------------------------------------------------------------

function terrainRect(id: string, kind: TerrainFeature["kind"], x1: number, y1: number, x2: number, y2: number): TerrainFeature {
  return {
    id,
    kind,
    outline: [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ],
  };
}

const READY_TERRAIN: TerrainFeature[] = [
  // a1 (5,5) 与 top edge 之间有 Heavy ⇒ 不受伤、不得 token
  terrainRect("heavy-at-a1", "heavy", 4.5, 3.8, 5.5, 4.4),
  // b1 (15,5) 与 top edge 之间有 Light ⇒ 受伤（不是 Heavy），但因 Light 不获 token
  terrainRect("light-at-b1", "light", 14.5, 3.8, 15.5, 4.4),
];

function tp3StrategyState(seed: string): GameState {
  const base = makeDeployedState();
  const positions: Record<string, Point> = {
    a1: { x: 5, y: 5 },
    a2: { x: 10, y: 5 },
    b1: { x: 15, y: 5 },
    b2: { x: 20, y: 5 },
  };
  return {
    ...base,
    tp: 3,
    phase: "turning_point",
    subPhase: "strategy",
    strategyStep: "decide",
    initiative: "alpha",
    initiativeDecider: "alpha",
    activeTeam: "alpha",
    activeOperativeId: null,
    missionRules: missionRulesToRuntime(HIVESTORM_GREAT_GUN_FIRES_RULES),
    massifBallistusEdge: "top",
    terrain: READY_TERRAIN,
    rng: { seed, drawn: 0 },
    operatives: base.operatives.map((op) => ({
      ...op,
      position: positions[op.id]!,
      activationState: "expended" as const,
      activationStarted: false,
      order: "conceal" as const,
      statuses: new Set<string>(),
      weaponsUsed: [],
      actionsUsed: new Set<ActionKind>(),
    })),
  };
}

function firefightState(over: Partial<GameState>): GameState {
  const base = makeDeployedState();
  return {
    ...base,
    tp: 3,
    phase: "turning_point",
    subPhase: "firefight",
    strategyStep: null,
    initiative: "alpha",
    activeTeam: "alpha",
    activeOperativeId: null,
    operatives: base.operatives.map((op) => ({
      ...op,
      activationState: "ready" as const,
      activationStarted: false,
      order: "conceal" as const,
      statuses: new Set<string>(),
      weaponsUsed: [],
      actionsUsed: new Set<ActionKind>(),
    })),
    ...over,
  };
}

describe("Hivestorm TP3 Ready step：D3+1 伤害与 Shockwave token（Stage 31b）", () => {
  it("chooseInitiative 在 TP3 Ready step 结算：Heavy 保护不受伤、Light 仅挡 token、无地形受伤并得 token", () => {
    const seed = "tp3-ready-effect-seed";
    const initial = tp3StrategyState(seed);
    const result = commit(initial, chooseInitiative("alpha", "alpha", KT3_PARAMS), ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    const next = result.state;

    // 受伤害者按 operative id 升序逐个掷 D3+1：a2、b1、b2（a1 被 Heavy 保护）
    const dmg = (idx: number): number => Math.ceil(d6At(seed, idx) / 2) + 1;
    const wounds = (id: string): number => next.operatives.find((o) => o.id === id)!.woundsCurrent;
    expect(wounds("a1")).toBe(14);
    expect(wounds("a2")).toBe(14 - dmg(0));
    expect(wounds("b1")).toBe(14 - dmg(1));
    expect(wounds("b2")).toBe(14 - dmg(2));
    expect(result.step.rngDraws).toBe(3);
    expect(next.rng.drawn).toBe(3);

    const hasToken = (id: string): boolean =>
      next.operatives.find((o) => o.id === id)!.statuses.has(SHOCKWAVE_TOKEN);
    expect(hasToken("a1")).toBe(false); // Heavy 保护
    expect(hasToken("a2")).toBe(true); // 无 terrain
    expect(hasToken("b1")).toBe(false); // Light 也算 Light or Heavy，故不获 token
    expect(hasToken("b2")).toBe(true); // 无 terrain

    // 同种子确定性 + 回放可复现（N2）
    const replayed = replayGame(
      initial,
      appendStep(createReplay(seed, KT3_PARAMS.edition), result.step),
      KT3_PARAMS,
    );
    expect(stateHash(replayed.state)).toBe(stateHash(next));
    const second = replayGame(
      initial,
      appendStep(createReplay(seed, KT3_PARAMS.edition), result.step),
      KT3_PARAMS,
    );
    expect(second.hashes).toEqual(replayed.hashes);
  });

  it("Ready step 伤害可造成失能：移除出 operatives 并记入 casualties，不再获得 Shockwave token", () => {
    const initial = tp3StrategyState("tp3-ready-kill-seed");
    initial.operatives = initial.operatives.map((op) => {
      if (op.id === "a2") return { ...op, woundsCurrent: 2 };
      if (op.id === "b2") return { ...op, woundsCurrent: 1 };
      return op;
    });
    const result = commit(initial, chooseInitiative("alpha", "alpha", KT3_PARAMS), ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    const next = result.state;
    expect(next.operatives.some((o) => o.id === "a2")).toBe(false);
    expect(next.operatives.some((o) => o.id === "b2")).toBe(false);
    expect(next.casualties).toEqual(["a2", "b2"]);
    expect(next.operatives.find((o) => o.id === "b1")!.statuses.has(SHOCKWAVE_TOKEN)).toBe(false);
    expect(next.operatives.find((o) => o.id === "a1")!.woundsCurrent).toBe(14);
    // 仍为 3 个受伤害目标掷骰（含后来失能者）
    expect(result.step.rngDraws).toBe(3);
  });

  it("缺少 Massif Ballistus edge 时 TP3 Ready step 动作 aborted（不静默跳过规则）", () => {
    const initial = tp3StrategyState("tp3-ready-no-edge");
    delete initial.massifBallistusEdge;
    const result = commit(initial, chooseInitiative("alpha", "alpha", KT3_PARAMS), ctx);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.reason).toBe("aborted");
    expect(result.detail).toContain("Massif Ballistus");
  });

  it("Shockwave token 阻止激活与行动，直到所有不带 token 的友方 expended；expended 时移除 token", () => {
    const base = firefightState({});
    const operatives: Operative[] = base.operatives.map((op) => {
      if (op.id === "a1") return { ...op, activationState: "ready", statuses: new Set<string>() };
      if (op.id === "a2") {
        return { ...op, activationState: "ready", statuses: new Set<string>([SHOCKWAVE_TOKEN]) };
      }
      return { ...op, activationState: "expended" as const };
    });
    const blocked = firefightState({ operatives });

    // a1（无 token）尚未 expended ⇒ a2 不能激活
    const denied = commit(blocked, setOrder("a2", "conceal"), ctx);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.detail).toContain("Shockwave token");

    // a1 expended 后 ⇒ a2 可以激活
    const a1Spent = {
      ...blocked,
      operatives: blocked.operatives.map((op) =>
        op.id === "a1" ? { ...op, activationState: "expended" as const } : op,
      ),
    };
    const activated = commit(a1Spent, setOrder("a2", "conceal"), ctx);
    expect(activated.ok).toBe(true);
    if (!activated.ok) throw new Error("unreachable");
    expect(activated.state.activeOperativeId).toBe("a2");

    // a2 结束激活变 expended ⇒ 移除 Shockwave token
    const ended = commit(activated.state, endActivation("a2"), ctx);
    expect(ended.ok).toBe(true);
    if (!ended.ok) throw new Error("unreachable");
    const a2 = ended.state.operatives.find((o) => o.id === "a2")!;
    expect(a2.activationState).toBe("expended");
    expect(a2.statuses.has(SHOCKWAVE_TOKEN)).toBe(false);

    // 带 token 的 active operative 在非 token 友方未 expended 前不能行动
    const activeBlocked = firefightState({
      activeOperativeId: "a2",
      operatives: blocked.operatives.map((op) =>
        op.id === "a2"
          ? { ...op, activationStarted: true, order: "engage" as const }
          : op,
      ),
    });
    const actionDenied = commit(activeBlocked, guard("a2", KT3_PARAMS), ctx);
    expect(actionDenied.ok).toBe(false);
    if (!actionDenied.ok) expect(actionDenied.detail).toContain("Shockwave token");

    // 非 token 友方全部 expended 后，带 token 的 active operative 可行动（guard 合法）
    const allNonTokenSpent = firefightState({
      activeOperativeId: "a2",
      operatives: blocked.operatives.map((op) => {
        if (op.id === "a2") return { ...op, activationStarted: true, order: "engage" as const };
        if (op.id === "a1") return { ...op, activationState: "expended" as const };
        return op;
      }),
    });
    const actionAllowed = commit(allNonTokenSpent, guard("a2", KT3_PARAMS), ctx);
    expect(actionAllowed.ok).toBe(true);
  });
});
