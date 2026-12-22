import { describe, expect, it } from "vitest";
import {
  charge,
  counteract,
  dash,
  endActivation,
  fight,
  guard,
  onGuardInterrupt,
  reposition,
  setOrder,
  shoot,
  skipGuard,
} from "../src/engine/actions";
import { isValidShootTarget, resolveFight, stateDiceRoller } from "../src/engine/combat";
import { cloneState, commit as commitRaw, enterTurningPoint, findOperative, hasEligibleCounteract, inControlRange } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { d6At } from "../src/engine/rng";
import type { ActionKind, GameState, Operative, Point, Weapon, WeaponRule } from "../src/engine/types";
import { ctx, makeDeployedState, PARAMS, TEST_BOLTGUN, TEST_CHAINSWORD } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手
// ---------------------------------------------------------------------------

function withOp(state: GameState, id: string, patch: Partial<Operative>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => (o.id === id ? { ...o, ...patch } : o)),
  };
}

function withPositions(state: GameState, positions: Record<string, Point>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => (positions[o.id] ? { ...o, position: positions[o.id]! } : o)),
  };
}

function mkRanged(over: Partial<Weapon> & { id: string; rules?: WeaponRule[] }): Weapon {
  return {
    name: over.id,
    kind: "ranged",
    atk: 1,
    hit: 3,
    dmgNormal: 1,
    dmgCrit: 2,
    rangeIn: null,
    rules: [],
    ...over,
  };
}

function mkMelee(over: Partial<Weapon> & { id: string }): Weapon {
  return mkRanged({ kind: "melee", atk: 1, hit: 6, dmgNormal: 1, dmgCrit: 1, ...over });
}

function findSeed(pred: (seed: string) => boolean, base: string): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

/**
 * 默认布局：alpha 的 a1 正在激活（4,2），alpha 还有 ready 的 a2（12,2）；
 * beta 的 b1 处于 on guard（expended，位置可在 patch 里改），b2 已 expended 且本 TP 已反制过。
 * 这样 b1 打断后，a1 若失能则回合按 advanceTurn 回到 alpha 的 a2。
 */
function guardedState(patch: Partial<Operative> = {}, statePatch: Partial<GameState> = {}): GameState {
  const s = makeDeployedState();
  const operatives = s.operatives.map((o) => {
    if (o.id === "b1") {
      return {
        ...o,
        onGuard: true,
        activationState: "expended" as const,
        order: "engage" as const,
        ...patch,
      };
    }
    if (o.id === "b2") {
      return { ...o, activationState: "expended" as const, counteractedThisTp: true };
    }
    return o;
  });
  return { ...s, ...statePatch, operatives };
}

/** Point-blank 场景：a1(4,2) 与 b1(6,2) 互在 control range；b2 在等边三角形第三点，也在 a1 control range 内，使 a1 通常不是合法射击目标。 */
function pointBlankState(patch: Partial<Operative> = {}): GameState {
  const base = guardedState(
    { position: { x: 6, y: 2 }, ...patch },
    { guardWindow: "beta" },
  );
  let s = withPositions(base, {
    a1: { x: 4, y: 2 },
    b1: { x: 6, y: 2 },
    b2: { x: 5, y: 2 + Math.sqrt(3) },
  });
  s = withOp(s, "a1", { order: "conceal" });
  return s;
}

// ---------------------------------------------------------------------------
// Guard 动作与结束条件
// ---------------------------------------------------------------------------

describe("Guard 通用动作（[TW] p.7）", () => {
  it("1AP、视为 Shoot 动作、进入 on guard；Conceal / 敌方 control range / 反制中不可用", () => {
    const s = makeDeployedState();
    const r = commit(s, guard("a1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const op = findOperative(r.state, "a1")!;
    expect(op.aplSpent).toBe(PARAMS.apCost.guard);
    expect(op.onGuard).toBe(true);
    expect(op.actionsUsed.has("guard")).toBe(true);
    expect(op.actionsUsed.has("shoot")).toBe(true);
    expect(r.step.rngDraws).toBe(0);
    expect(r.state.guardWindow).toBeNull();

    // Conceal 时不能 Guard
    expect(commit(withOp(s, "a1", { order: "conceal" }), guard("a1", PARAMS), ctx).ok).toBe(false);
    // 处于敌方 control range 内不能 Guard
    expect(
      commit(withPositions(s, { b1: { x: 6, y: 2 } }), guard("a1", PARAMS), ctx).ok,
    ).toBe(false);
    // 反制中不能 Guard（[UL] p.3）
    const rejected = commit({ ...s, counteracting: true }, guard("a1", PARAMS), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.detail).toContain("Guard");
  });

  it("Guard 与 Shoot 共享每次激活限一次；Guard 后做任何动作都会离开 on guard", () => {
    const s = makeDeployedState();
    const g = commit(s, guard("a1", PARAMS), ctx);
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    // 已 Guard（视为 Shoot）后不能在同一激活 Shoot
    const afterGuardShot = commit(g.state, shoot("a1", "b1", PARAMS), ctx);
    expect(afterGuardShot.ok).toBe(false);
    // Guard 后做 Reposition 合法，但 on guard 结束
    const moved = commit(g.state, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(findOperative(moved.state, "a1")!.onGuard).toBe(false);

    // 先 Shoot 后 Guard 同样被「视为 Shoot 的每激活一次」拦下
    const shot = commit(s, shoot("a1", "b1", PARAMS, "s1"), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(commit(shot.state, guard("a1", PARAMS), ctx).ok).toBe(false);
  });

  it("自然流程：Guard → 结束激活仍 on guard；下一个敌方激活做动作时打开我方打断窗口", () => {
    const s = makeDeployedState();
    const g = commit(s, guard("a1", PARAMS), ctx);
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    const ended = commit(g.state, endActivation("a1"), ctx);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    const a1 = findOperative(ended.state, "a1")!;
    expect(a1.activationState).toBe("expended");
    expect(a1.onGuard).toBe(true);
    expect(ended.state.activeTeam).toBe("beta");

    const ordered = commit(ended.state, setOrder("b1", "engage"), ctx);
    expect(ordered.ok).toBe(true);
    if (!ordered.ok) return;
    expect(ordered.state.guardWindow).toBeNull();
    const moved = commit(ordered.state, reposition("b1", { x: 15, y: 20 }, PARAMS), ctx);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.guardWindow).toBe("alpha");
    expect(findOperative(moved.state, "a1")!.onGuard).toBe(true);

    const shot = commit(moved.state, onGuardInterrupt("a1", { kind: "shoot", targetId: "b1" }, PARAMS), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(findOperative(shot.state, "a1")!.onGuard).toBe(false);
    expect(findOperative(shot.state, "a1")!.cannotCounteractThisTp).toBe(true);
    expect(shot.state.activeTeam).toBe("beta");
    expect(shot.state.activeOperativeId).toBe("b1");
  });

  it("order 被改变或下个 TP 开始时结束 on guard（并清除本 TP 的 flag）", () => {
    const base = guardedState();
    const s: GameState = {
      ...base,
      activeTeam: "beta",
      activeOperativeId: null,
      operatives: base.operatives.map((o) =>
        o.id === "b1" ? { ...o, activationState: "ready" as const, activationStarted: false } : o,
      ),
    };
    const r = commit(s, setOrder("b1", "engage"), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "b1")!.onGuard).toBe(false);

    const before = cloneState(
      guardedState({ cannotRetaliate: true }, { guardWindow: "beta", guardInterruptUsed: true }),
    );
    before.operatives = before.operatives.map((o) => ({ ...o, cannotCounteractThisTp: true }));
    enterTurningPoint(before, 2);
    for (const op of before.operatives) {
      expect(op.onGuard).toBe(false);
      expect(op.cannotCounteractThisTp).toBe(false);
      expect(op.cannotRetaliate).toBe(false);
    }
    expect(before.guardWindow).toBeNull();
    expect(before.guardInterruptUsed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// On Guard 打断窗口
// ---------------------------------------------------------------------------

describe("On Guard 打断窗口（[TW] p.7）", () => {
  it("敌方动作后打开窗口；窗口未处理前敌方不能继续行动；放弃不消耗「每激活一次」", () => {
    const s = guardedState({ position: { x: 20, y: 20 } });
    const r = commit(s, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.guardWindow).toBe("beta");
    expect(r.state.guardInterruptUsed).toBe(false);
    // 窗口打开时 alpha 不能继续行动（包括结束激活）
    expect(commit(r.state, dash("a1", { x: 6, y: 2 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(r.state, endActivation("a1"), ctx).ok).toBe(false);

    const sk = commit(r.state, skipGuard("beta"), ctx);
    expect(sk.ok).toBe(true);
    if (!sk.ok) return;
    expect(sk.state.guardWindow).toBeNull();
    // 敌方没有在 b1 control range 内结束动作 → b1 仍 on guard
    expect(findOperative(sk.state, "b1")!.onGuard).toBe(true);

    // 下一次动作后会再次打开窗口（放弃只是放弃这一次机会，不是用掉每激活一次）
    const d = commit(sk.state, dash("a1", { x: 6, y: 2 }, PARAMS), ctx);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.state.guardWindow).toBe("beta");
  });

  it("敌方在 on guard 干员 control range 内结束动作且未被打断 → 该干员的 on guard 结束", () => {
    const s = guardedState({ position: { x: 10, y: 2 } });
    const charged = commit(s, charge("a1", { x: 8, y: 2 }, PARAMS), ctx);
    expect(charged.ok).toBe(true);
    if (!charged.ok) return;
    expect(charged.state.guardWindow).toBe("beta");
    const sk = commit(charged.state, skipGuard("beta"), ctx);
    expect(sk.ok).toBe(true);
    if (!sk.ok) return;
    expect(findOperative(sk.state, "b1")!.onGuard).toBe(false);
  });

  it("本激活已打断过时不再开窗；敌方在 control range 内结束动作则直接失去 on guard，不在范围内则保留", () => {
    const near = guardedState({ position: { x: 10, y: 2 } }, { guardInterruptUsed: true });
    const r = commit(near, charge("a1", { x: 8, y: 2 }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.guardWindow).toBeNull();
    expect(findOperative(r.state, "b1")!.onGuard).toBe(false);

    const far = guardedState({ position: { x: 20, y: 20 } }, { guardInterruptUsed: true });
    const rf = commit(far, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(rf.ok).toBe(true);
    if (!rf.ok) return;
    expect(rf.state.guardWindow).toBeNull();
    expect(findOperative(rf.state, "b1")!.onGuard).toBe(true);
  });

  it("不在窗口内不能直接 on guard 打断", () => {
    const s = guardedState();
    expect(commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx).ok).toBe(false);
    expect(commit(s, skipGuard("beta"), ctx).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 打断后的免费动作
// ---------------------------------------------------------------------------

describe("On Guard 免费 Shoot / Fight", () => {
  it("免费 Shoot：不花 AP、不改 actionsUsed、Limited 计数、每敌方激活限一次、确定可复现", () => {
    const base = guardedState();
    const opened = commit(base, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const seed = findSeed(
      (seed) => Array.from({ length: 7 }, (_, i) => d6At(seed, i)).every((v) => v <= 2),
      "guard-miss",
    );
    const s = { ...opened.state, rng: { seed, drawn: 0 } };
    const act = onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS);
    const r = commit(s, act, ctx);
    const r2 = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r.hash).toBe(r2.hash);
    expect(r.step.rngDraws).toBe(7); // 4 攻击骰 + 3 防御骰
    expect(findOperative(r.state, "a1")!.woundsCurrent).toBe(14);

    const b1 = findOperative(r.state, "b1")!;
    expect(b1.onGuard).toBe(false);
    expect(b1.cannotCounteractThisTp).toBe(true);
    expect(b1.aplSpent).toBe(0);
    expect(b1.actionsUsed.size).toBe(0);
    expect(b1.weaponsUsed).toEqual([]);
    expect(b1.weaponUses.boltgun).toBe(1);
    expect(r.state.guardWindow).toBeNull();
    expect(r.state.guardInterruptUsed).toBe(true);
    expect(r.state.activeOperativeId).toBe("a1");
    expect(r.state.activeTeam).toBe("alpha");

    // 同一敌方激活的后续动作不再开窗
    const next = commit(r.state, dash("a1", { x: 6, y: 2 }, PARAMS), ctx);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.state.guardWindow).toBeNull();
  });

  it("免费 Fight：双方武器使用计数，但都不写入自己的 weaponsUsed；不花 AP", () => {
    const weak = mkMelee({ id: "weak" });
    let s = guardedState(
      { position: { x: 6, y: 2 }, weapons: [TEST_BOLTGUN, weak] },
      { guardWindow: "beta" },
    );
    s = withOp(s, "a1", { weapons: [TEST_BOLTGUN, weak] });
    const r = commit(s, onGuardInterrupt("b1", { kind: "fight", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.rngDraws).toBe(2); // 双方各 1 颗攻击骰
    const b1 = findOperative(r.state, "b1")!;
    const a1 = findOperative(r.state, "a1")!;
    expect(b1.weaponUses[weak.id]).toBe(1);
    expect(a1.weaponUses[weak.id]).toBe(1);
    expect(b1.weaponsUsed).toEqual([]);
    expect(a1.weaponsUsed).toEqual([]);
    expect(b1.onGuard).toBe(false);
    expect(b1.cannotCounteractThisTp).toBe(true);
    expect(r.state.guardWindow).toBeNull();
    expect(r.state.guardInterruptUsed).toBe(true);
    expect(r.state.activeOperativeId).toBe("a1");
  });

  it("On Guard 免费动作不受 Heavy 的本激活移动限制（不属于其激活或反制）", () => {
    const heavy = mkRanged({ id: "heavy", atk: 1, hit: 6, rules: [{ type: "heavy" }] });
    let s = guardedState({ weapons: [heavy, TEST_CHAINSWORD] }, { guardWindow: "beta" });
    s = withOp(s, "b1", { actionsUsed: new Set<ActionKind>(["reposition", "guard", "shoot"]) });
    const seed = findSeed(
      (seed) => Array.from({ length: 4 }, (_, i) => d6At(seed, i) === 1).every(Boolean),
      "heavy-miss",
    );
    s = { ...s, rng: { seed, drawn: 0 } };
    const r = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "b1")!.weaponUses.heavy).toBe(1);
    expect(r.step.rngDraws).toBe(4);
  });

  it("免费动作令当前激活干员失能：敌方激活立即结束并交接回合", () => {
    const base = withOp(guardedState(), "a1", { woundsCurrent: 1 });
    const opened = commit(base, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const seed = findSeed(
      (seed) =>
        [0, 1, 2, 3].every((i) => d6At(seed, i) >= 3) &&
        [4, 5, 6].every((i) => d6At(seed, i) === 1),
      "kill-active",
    );
    const s = { ...opened.state, rng: { seed, drawn: 0 } };
    const r = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")).toBeUndefined();
    expect(r.state.casualties).toEqual(["a1"]);
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.activeTeam).toBe("alpha"); // alpha 还有 ready 的 a2；beta 无 eligible counteract（b2 已反制过）
    expect(r.state.guardWindow).toBeNull();
    expect(r.state.guardInterruptUsed).toBe(false);
  });

  it("免费 Shoot 中 Hot 自伤失能：被打断的敌方激活继续", () => {
    const hotgun = mkRanged({ id: "hotself", atk: 1, hit: 3, rules: [{ type: "hot" }] });
    const base = guardedState({ weapons: [hotgun, TEST_CHAINSWORD], woundsCurrent: 1 });
    const opened = commit(base, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const seed = findSeed((seed) => d6At(seed, 0) === 1 && d6At(seed, 4) === 1, "hot-self");
    const s = { ...opened.state, rng: { seed, drawn: 0 } };
    const r = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.casualties).toEqual(["b1"]);
    expect(findOperative(r.state, "b1")).toBeUndefined();
    expect(r.state.activeOperativeId).toBe("a1");
    expect(r.state.activeTeam).toBe("alpha");
    expect(r.state.guardWindow).toBeNull();
    expect(r.state.guardInterruptUsed).toBe(true);
    expect(r.step.rngDraws).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Point-blank shot 与非 retaliation
// ---------------------------------------------------------------------------

describe("Point-blank shot（[TW] p.7）", () => {
  it("可射击 control range 内的敌方（即使通常不是合法目标）；Hit 变差 1", () => {
    const gun = mkRanged({ id: "pb", atk: 1, hit: 5, dmgNormal: 1, dmgCrit: 2 });
    let s = pointBlankState({ weapons: [gun, TEST_CHAINSWORD] });
    const b1 = findOperative(s, "b1")!;
    const a1 = findOperative(s, "a1")!;
    expect(inControlRange(s, b1, a1, PARAMS.controlRangeIn)).toBe(true);
    // b2（b1 的友方）在 a1 control range 内 → 通常 Shoot 不能选 a1
    expect(isValidShootTarget(s, b1, a1, gun, PARAMS)).toBe(false);

    // 攻击骰(0)=5，防御骰(1..3)=1：Hit 5+1=6 时 5 失败 → 无伤害（未变差时 5≥5 会命中 1 点）
    const seed = findSeed(
      (seed) =>
        d6At(seed, 0) === 5 && d6At(seed, 1) === 1 && d6At(seed, 2) === 1 && d6At(seed, 3) === 1,
      "pb-hit",
    );
    s = { ...s, rng: { seed, drawn: 0 } };
    const r = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")!.woundsCurrent).toBe(14);
    const after = findOperative(r.state, "b1")!;
    expect(after.cannotRetaliate).toBe(true);
    expect(after.onGuard).toBe(false);
    expect(after.cannotCounteractThisTp).toBe(true);
    expect(r.step.rngDraws).toBe(4);
  });

  it("Point-blank 的 Hit 变差同样作用于 Hot 判定的生效 Hit（[UL] p.8）", () => {
    const hotgun = mkRanged({ id: "hotpb", atk: 1, hit: 5, rules: [{ type: "hot" }] });
    let s = pointBlankState({ weapons: [hotgun, TEST_CHAINSWORD] });
    // 攻击骰(0)=1 失败；防御骰(1..3) 任意；Hot 骰(4)=5
    const seed = findSeed((seed) => d6At(seed, 0) === 1 && d6At(seed, 4) === 5, "pb-hot");
    s = { ...s, rng: { seed, drawn: 0 } };
    const r = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.rngDraws).toBe(5);
    // Hit 5+1=6：Hot 骰 5 < 6 → 自伤 5×2=10（未变差时 5<5 为假，不自伤）
    expect(findOperative(r.state, "b1")!.woundsCurrent).toBe(4);
    expect(findOperative(r.state, "a1")!.woundsCurrent).toBe(14);
  });

  it("Point-blank 后被打断敌方激活结束前不能 retaliate；激活结束清除", () => {
    const gun = mkRanged({ id: "pb", atk: 1, hit: 5, dmgNormal: 1, dmgCrit: 2 });
    let s = pointBlankState({ weapons: [gun, TEST_CHAINSWORD] });
    const pbSeed = findSeed(
      (seed) =>
        d6At(seed, 0) === 5 && d6At(seed, 1) === 1 && d6At(seed, 2) === 1 && d6At(seed, 3) === 1,
      "pb-retal",
    );
    s = { ...s, rng: { seed: pbSeed, drawn: 0 } };
    const shot = commit(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(findOperative(shot.state, "b1")!.cannotRetaliate).toBe(true);

    // a1 继续激活并 Fight b1：b1 不能 retaliate → 只掷 a1 的 5 颗攻击骰，b1 不消耗武器次数
    const fightSeed = findSeed(
      (seed) => [0, 1, 2, 3, 4].every((i) => d6At(seed, i) <= 2),
      "retal-miss",
    );
    const st = { ...shot.state, rng: { seed: fightSeed, drawn: 0 } };
    const f = commit(st, fight("a1", "b1", PARAMS), ctx);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.step.rngDraws).toBe(5);
    const b1 = findOperative(f.state, "b1")!;
    expect(b1.woundsCurrent).toBe(14);
    expect(b1.weaponUses.pb).toBe(1);
    expect(b1.weaponUses.chainsword).toBeUndefined();
    expect(b1.cannotRetaliate).toBe(true);

    const ended = commit(f.state, endActivation("a1"), ctx);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(findOperative(ended.state, "b1")!.cannotRetaliate).toBe(false);
  });

  it("resolveFight 的 defenderCannotRetaliate：防守方不掷骰、不造成伤害", () => {
    const s = guardedState(
      { position: { x: 6, y: 2 }, cannotRetaliate: true },
      { guardWindow: "beta" },
    );
    const state = cloneState(s);
    const res = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      TEST_CHAINSWORD,
      PARAMS,
      stateDiceRoller(state),
      { defenderCannotRetaliate: true },
    );
    expect(res.attackerAttack.rolledValues.length).toBe(5);
    expect(res.defenderAttack.rolledValues).toEqual([]);
    expect(res.defenderAttack.normals).toBe(0);
    expect(res.defenderAttack.criticals).toBe(0);
    expect(res.damageToAttacker).toBe(0);
    expect(res.log.every((e) => e.actor === "attacker")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 与 Counteract 的交互
// ---------------------------------------------------------------------------

describe("On Guard 与 Counteract（[UL] p.3, p.8 FAQ）", () => {
  function counteractWindow(b1Patch: Partial<Operative>): GameState {
    const s = makeDeployedState();
    return {
      ...s,
      activeTeam: "beta",
      activeOperativeId: null,
      operatives: s.operatives.map((o) => {
        if (o.id === "a1") return { ...o, activationState: "expended" as const, counteractedThisTp: true };
        if (o.id === "a2") return { ...o, activationState: "ready" as const, activationStarted: false };
        if (o.id === "b1") {
          return {
            ...o,
            activationState: "expended" as const,
            order: "engage" as const,
            ...b1Patch,
          };
        }
        if (o.id === "b2") {
          return {
            ...o,
            activationState: "expended" as const,
            order: "conceal" as const,
            counteractedThisTp: true,
          };
        }
        return o;
      }),
    };
  }

  it("本 TP 作为 on guard 打断过的干员不能再 counteract", () => {
    const blocked = counteractWindow({ onGuard: false, cannotCounteractThisTp: true });
    expect(hasEligibleCounteract(blocked, "beta")).toBe(false);
    const rejected = commit(blocked, counteract("b1"), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.detail).toContain("on guard");

    // 即使其他友方让窗口成立，b1 自身仍被拦下
    const b2Eligible = withOp(blocked, "b2", { counteractedThisTp: false, order: "engage" });
    expect(hasEligibleCounteract(b2Eligible, "beta")).toBe(true);
    const rejected2 = commit(b2Eligible, counteract("b1"), ctx);
    expect(rejected2.ok).toBe(false);
    if (!rejected2.ok) expect(rejected2.detail).toContain("on guard");
  });

  it("仅 Guard 未打断者可以 counteract；counteraction 后离开 on guard，且反制中不能 Guard", () => {
    const s = counteractWindow({ onGuard: true, cannotCounteractThisTp: false });
    const started = commit(s, counteract("b1"), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(findOperative(started.state, "b1")!.onGuard).toBe(true);
    expect(commit(started.state, guard("b1", PARAMS), ctx).ok).toBe(false);

    const shot = commit(started.state, shoot("b1", "a2", PARAMS, "counter-shot"), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    const b1 = findOperative(shot.state, "b1")!;
    expect(b1.onGuard).toBe(false);
    expect(b1.counteractedThisTp).toBe(true);
  });

  it("Counteraction 不是激活：其动作不会打开 on guard 打断窗口", () => {
    const s = makeDeployedState();
    const state: GameState = {
      ...s,
      activeTeam: "beta",
      activeOperativeId: null,
      operatives: s.operatives.map((o) => {
        if (o.id === "a1") return { ...o, activationState: "ready" as const, activationStarted: false };
        if (o.id === "a2") {
          return { ...o, activationState: "expended" as const, onGuard: true, order: "engage" as const };
        }
        if (o.id === "b1") return { ...o, activationState: "expended" as const, order: "engage" as const };
        if (o.id === "b2") return { ...o, activationState: "expended" as const, counteractedThisTp: true };
        return o;
      }),
    };
    const started = commit(state, counteract("b1"), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const shot = commit(started.state, shoot("b1", "a1", PARAMS, "cshot"), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(shot.state.guardWindow).toBeNull();
    expect(findOperative(shot.state, "a2")!.onGuard).toBe(true);
  });
});
