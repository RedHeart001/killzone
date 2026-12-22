import { describe, expect, it } from "vitest";
import { sideOfAccessPoint } from "../src/engine/access";
import {
  breach,
  charge,
  counteract,
  endActivation,
  guard,
  setOrder,
  shoot,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import {
  actionCost,
  applyAplPenalty,
  aplRemaining,
  commit as commitRaw,
  effectiveApl,
  expireAplPenaltiesOnActivationEnd,
  findOperative,
  inControlRange,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { d6At } from "../src/engine/rng";
import type {
  AccessPointFeature,
  Action,
  ActionKind,
  GameState,
  Operative,
  Point,
  Weapon,
  WeaponRule,
} from "../src/engine/types";
import {
  grantsBreachDiscount,
  hasBreachDiscountKeyword,
  weaponGrantsBreachDiscount,
} from "../src/engine/weapons";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手
// ---------------------------------------------------------------------------

/** 竖直 breach point：x = 15，y ∈ [8, 14]，足够长以容纳多名互不重叠的目标。 */
const LONG_BREACH = { a: { x: 15, y: 8 }, b: { x: 15, y: 14 } };

function breachPoint(
  status: "open" | "closed" = "closed",
  over: Partial<AccessPointFeature> = {},
): AccessPointFeature {
  return { id: "bp1", kind: "breach", accessPoint: LONG_BREACH, status, ...over };
}

function withOps(
  state: GameState,
  positions: Record<string, Point> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => ({
      ...o,
      ...(positions[o.id] ? { position: positions[o.id]! } : {}),
      ...(patches[o.id] ?? {}),
    })),
  };
}

/**
 * 默认布局：a1 正在激活（13.2, 11），基座边缘距 breach point 0.85"（control range 内）；
 * b1 在另一侧 (16.8, 11)，基座边缘距 breach point 0.8"（control range 内），
 * 与 a1 圆心距 3.6"、基座间距 1.6"（不在 control range 内；关闭的 breach wall 也挡视线）。
 * a2 在己方后场，b2 在远端。
 */
function baseBreachState(
  positions: Record<string, Point> = {},
  patches: Record<string, Partial<Operative>> = {},
  statePatch: Partial<GameState> = {},
): GameState {
  const base = makeDeployedState({ accessPoints: [breachPoint()], ...statePatch });
  return withOps(
    base,
    { a1: { x: 13.2, y: 11 }, a2: { x: 4, y: 2 }, b1: { x: 16.8, y: 11 }, b2: { x: 26, y: 20 }, ...positions },
    patches,
  );
}

function mustCommit(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

function findSeed(pred: (seed: string) => boolean, base: string): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

function mkWeapon(id: string, rules: WeaponRule[]): Weapon {
  return { id, name: id, kind: "ranged", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 1, rangeIn: null, rules };
}

// ---------------------------------------------------------------------------
// 基本动作与合法性
// ---------------------------------------------------------------------------

describe("Breach 任务动作（[TW] p.4）", () => {
  it("2AP 打开关闭 breach point、消耗 AP、确定性、不可重复；正常激活后打开敌方 on guard 窗口", () => {
    const s = baseBreachState({}, { b1: { onGuard: true } });
    const act = breach("a1", "bp1", PARAMS);
    const r = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(2);
    expect(r.step.rngDraws).toBe(1); // 另一侧 control range 内的 b1 各掷 1D6
    expect(r.state.rng.drawn).toBe(1);
    expect(r.state.accessPoints[0]!.status).toBe("open");
    expect(r.state.guardWindow).toBe("beta");
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.aplSpent).toBe(2);
    expect(a1.actionsUsed.has("breach")).toBe(true);
    expect(stateHash(r.state)).not.toBe(stateHash(s));

    // 同种子同动作 → 同哈希
    const r2 = commit(s, act, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);

    // 同一激活不能重复 Breach
    expect(commit(r.state, breach("a1", "bp1", PARAMS, "again"), ctx).ok).toBe(false);
  });

  it("合法性：access point 在 control range 内、不在敌方 control range 内、点须关闭且为 breach", () => {
    // control range 边界（基座边缘距正好 1"）允许
    const edge = baseBreachState({ a1: { x: 13, y: 11 } });
    expect(inControlRange(edge, findOperative(edge, "a1")!, findOperative(edge, "b1")!, PARAMS.controlRangeIn)).toBe(
      false,
    );
    expect(commit(edge, breach("a1", "bp1", PARAMS), ctx).ok).toBe(true);

    // 超出 control range
    const far = baseBreachState({ a1: { x: 12.9, y: 11 } });
    expect(commit(far, breach("a1", "bp1", PARAMS), ctx).ok).toBe(false);

    // 处于敌方 control range 内
    const nearEnemy = baseBreachState({ b2: { x: 10.8, y: 11 } });
    expect(
      inControlRange(
        nearEnemy,
        findOperative(nearEnemy, "a1")!,
        findOperative(nearEnemy, "b2")!,
        PARAMS.controlRangeIn,
      ),
    ).toBe(true);
    expect(commit(nearEnemy, breach("a1", "bp1", PARAMS), ctx).ok).toBe(false);

    // 已打开
    const open = withOps(makeDeployedState({ accessPoints: [breachPoint("open")] }), {
      a1: { x: 13.2, y: 11 },
      b1: { x: 16.8, y: 11 },
    });
    expect(commit(open, breach("a1", "bp1", PARAMS), ctx).ok).toBe(false);

    // hatchway 不能由 Breach 打开
    const hatch = withOps(makeDeployedState({ accessPoints: [breachPoint("closed", { kind: "hatchway" })] }), {
      a1: { x: 13.2, y: 11 },
    });
    expect(commit(hatch, breach("a1", "bp1", PARAMS), ctx).ok).toBe(false);

    // 不存在的 access point
    expect(commit(baseBreachState(), breach("a1", "nope", PARAMS), ctx).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 减费与 Charge / Shoot 互斥
// ---------------------------------------------------------------------------

describe("Breach 减费与互斥（[TW] p.4）", () => {
  const baseOp = findOperative(baseBreachState(), "a1")!;
  const opWith = (keywords: string[], weapons: Weapon[]): Operative => ({ ...baseOp, keywords, weapons });

  it("减费条件：数据卡词整词匹配；Piercing 2 / Piercing Crits 2 武器，排除带 Blast/Torrent 的武器", () => {
    expect(hasBreachDiscountKeyword(opWith(["LEGIONARY", "CHAOS", "HERETIC ASTARTES"], []))).toBe(false);
    expect(hasBreachDiscountKeyword(opWith(["breach marker"], []))).toBe(true);
    expect(hasBreachDiscountKeyword(opWith(["Grenadier"], []))).toBe(true);
    expect(hasBreachDiscountKeyword(opWith(["mine"], []))).toBe(true);
    expect(hasBreachDiscountKeyword(opWith(["MINEFIELD"], []))).toBe(false);
    expect(hasBreachDiscountKeyword(opWith(["MINES"], []))).toBe(false);

    const p2 = mkWeapon("p2", [{ type: "piercing", x: 2 }]);
    const pc2 = mkWeapon("pc2", [{ type: "piercing_crits", x: 2 }]);
    const p1 = mkWeapon("p1", [{ type: "piercing", x: 1 }]);
    const p2Blast = mkWeapon("p2b", [{ type: "piercing", x: 2 }, { type: "blast", x: 1 }]);
    const pc2Torrent = mkWeapon("pc2t", [{ type: "piercing_crits", x: 2 }, { type: "torrent", x: 2 }]);

    expect(weaponGrantsBreachDiscount(p2)).toBe(true);
    expect(weaponGrantsBreachDiscount(pc2)).toBe(true);
    expect(weaponGrantsBreachDiscount(p1)).toBe(false);
    expect(weaponGrantsBreachDiscount(p2Blast)).toBe(false);
    expect(weaponGrantsBreachDiscount(pc2Torrent)).toBe(false);

    expect(grantsBreachDiscount(opWith([], [p2]))).toBe(true);
    expect(grantsBreachDiscount(opWith([], [pc2]))).toBe(true);
    expect(grantsBreachDiscount(opWith([], [p1, mkWeapon("plain", [])]))).toBe(false);
    // 一件被排除的武器不影响另一件合格武器
    expect(grantsBreachDiscount(opWith([], [p2Blast, pc2]))).toBe(true);
    // 关键词与武器任一满足即可
    expect(grantsBreachDiscount(opWith(["GRENADIER"], [p1]))).toBe(true);
  });

  it("减费后 Breach 花 1AP（最低 minAp）；不符合条件仍花 2AP", () => {
    const keywordState = baseBreachState({}, { a1: { keywords: ["GRENADIER"] } });
    const r = commit(keywordState, breach("a1", "bp1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(1);
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.aplSpent).toBe(1);
    expect(a1.breachAtReducedCost).toBe(true);

    const weaponState = baseBreachState({}, { a1: { weapons: [mkWeapon("piercer", [{ type: "piercing", x: 2 }])] } });
    const wr = commit(weaponState, breach("a1", "bp1", PARAMS), ctx);
    expect(wr.ok).toBe(true);
    if (wr.ok) expect(wr.step.cost.ap).toBe(1);

    const normalState = baseBreachState();
    const nr = commit(normalState, breach("a1", "bp1", PARAMS), ctx);
    expect(nr.ok).toBe(true);
    if (!nr.ok) return;
    expect(nr.step.cost.ap).toBe(2);
    expect(findOperative(nr.state, "a1")!.breachAtReducedCost).toBe(false);

    // 减费下限 minAp：即使 discountAp 大于基础费用，也不能低于 1AP
    const custom = { ...PARAMS, breach: { ...PARAMS.breach, discountAp: 5, minAp: 1 } };
    expect(actionCost(breach("a1", "bp1", custom), keywordState, custom).ap).toBe(1);
  });

  it("同激活/反制中做过 Shoot 或 Guard（视为 Shoot）则 Breach 不能减费", () => {
    // 先 Shoot（b2 在可见的同侧 6" 外），再 Breach 仍按 2AP 计
    const shootState = baseBreachState(
      { b2: { x: 13.2, y: 5 } },
      { a1: { keywords: ["GRENADIER"] } },
    );
    const afterShoot = mustCommit(shootState, shoot("a1", "b2", PARAMS));
    expect(findOperative(afterShoot, "a1")!.actionsUsed.has("shoot")).toBe(true);
    const breachAfterShoot = commit(afterShoot, breach("a1", "bp1", PARAMS), ctx);
    expect(breachAfterShoot.ok).toBe(true);
    if (!breachAfterShoot.ok) return;
    expect(breachAfterShoot.step.cost.ap).toBe(2);
    const a1AfterShoot = findOperative(breachAfterShoot.state, "a1")!;
    expect(a1AfterShoot.aplSpent).toBe(3);
    expect(a1AfterShoot.breachAtReducedCost).toBe(false);

    // 先 Guard（视为 Shoot），再 Breach 仍按 2AP 计
    const guardState = baseBreachState({}, { a1: { keywords: ["GRENADIER"] } });
    const afterGuard = mustCommit(guardState, guard("a1", PARAMS));
    expect(findOperative(afterGuard, "a1")!.actionsUsed.has("shoot")).toBe(true);
    const breachAfterGuard = commit(afterGuard, breach("a1", "bp1", PARAMS), ctx);
    expect(breachAfterGuard.ok).toBe(true);
    if (breachAfterGuard.ok) expect(breachAfterGuard.step.cost.ap).toBe(2);
  });

  it("先做减费 Breach 后，本次激活不能再 Shoot / Charge / Guard；下次激活重置", () => {
    const s = baseBreachState({ b2: { x: 13.2, y: 5 } }, { a1: { keywords: ["GRENADIER"] } });
    const breached = mustCommit(s, breach("a1", "bp1", PARAMS));
    const a1 = findOperative(breached, "a1")!;
    expect(a1.breachAtReducedCost).toBe(true);
    expect(a1.aplSpent).toBe(1);

    const shootAct = shoot("a1", "b2", PARAMS);
    const chargeAct = charge("a1", { x: 13.2, y: 7.6 }, PARAMS);
    const guardAct = guard("a1", PARAMS);
    expect(shootAct.canExecute(breached, ctx)).toBe(false);
    expect(chargeAct.canExecute(breached, ctx)).toBe(false);
    expect(guardAct.canExecute(breached, ctx)).toBe(false);
    expect(commit(breached, shootAct, ctx).ok).toBe(false);
    expect(commit(breached, chargeAct, ctx).ok).toBe(false);
    expect(commit(breached, guardAct, ctx).ok).toBe(false);

    // 仅清除标记（其他条件不变）时，这三个动作本身都合法
    const reset = withOps(breached, {}, { a1: { breachAtReducedCost: false } });
    expect(shootAct.canExecute(reset, ctx)).toBe(true);
    expect(chargeAct.canExecute(reset, ctx)).toBe(true);
    expect(guardAct.canExecute(reset, ctx)).toBe(true);

    // 下次激活的 setOrder 会重置 flag
    const ready = {
      ...withOps(breached, {}, { a1: { activationState: "ready" as const, activationStarted: false } }),
      activeOperativeId: null,
      activeTeam: "alpha",
    };
    const started = commit(ready, setOrder("a1", "engage"), ctx);
    expect(started.ok).toBe(true);
    if (started.ok) expect(findOperative(started.state, "a1")!.breachAtReducedCost).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 另一侧爆炸效果与 APL 减益期限
// ---------------------------------------------------------------------------

describe("Breach 效果与 APL 减益（[TW] p.4）", () => {
  it("另一侧且 access point 在 control range 内的每名干员各掷 1D6（按 id 升序，含友方）；4+ APL −1 且受伤 ceil(骰点/2)", () => {
    const seed = findSeed(
      (s) => d6At(s, 0) === 4 && d6At(s, 1) === 5 && d6At(s, 2) === 3,
      "breach-effect",
    );
    const s = baseBreachState(
      { a2: { x: 16.8, y: 9 }, b1: { x: 16.8, y: 11 }, b2: { x: 16.8, y: 13 } },
      {},
      { rng: { seed, drawn: 0 } },
    );
    const ap = s.accessPoints[0]!;
    for (const id of ["a2", "b1", "b2"]) {
      const op = findOperative(s, id)!;
      // 目标都在另一侧，且 cp 在 a1 的异侧；用于验证排序与友方也受影响
      expect(sideOfAccessPoint(ap, op.position)).toBe(-sideOfAccessPoint(ap, findOperative(s, "a1")!.position));
    }
    const r = commit(s, breach("a1", "bp1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.rngDraws).toBe(3);
    expect(r.state.rng.drawn).toBe(3);

    // 排序 a2, b1, b2 分别对应骰点 4, 5, 3
    const a2 = findOperative(r.state, "a2")!;
    expect(a2.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 1 }]);
    expect(a2.woundsCurrent).toBe(12); // 4 → ceil(4/2)=2
    expect(effectiveApl(a2)).toBe(2);

    const b1 = findOperative(r.state, "b1")!;
    expect(b1.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 1 }]);
    expect(b1.woundsCurrent).toBe(11); // 5 → ceil(5/2)=3
    expect(effectiveApl(b1)).toBe(2);

    const b2 = findOperative(r.state, "b2")!;
    expect(b2.aplPenalties).toEqual([]);
    expect(b2.woundsCurrent).toBe(14); // 3 < 4：无效果
    expect(effectiveApl(b2)).toBe(3);
  });

  it("目标筛选：同侧与 access point 超出 control range 的干员不掷骰", () => {
    const seed = findSeed((s) => d6At(s, 0) === 4, "breach-filter");
    const s = baseBreachState(
      { a2: { x: 13.2, y: 13 }, b1: { x: 16.8, y: 11 }, b2: { x: 19, y: 11 } },
      {},
      { rng: { seed, drawn: 0 } },
    );
    const r = commit(s, breach("a1", "bp1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.rngDraws).toBe(1);
    expect(r.state.rng.drawn).toBe(1);

    // 仅 b1 合格：roll 4 → 2 伤害 + APL −1
    const b1 = findOperative(r.state, "b1")!;
    expect(b1.woundsCurrent).toBe(12);
    expect(b1.aplPenalties).toHaveLength(1);

    // a2 同侧（虽在 access point control range 内）不受影响
    const a2 = findOperative(r.state, "a2")!;
    expect(a2.woundsCurrent).toBe(14);
    expect(a2.aplPenalties).toEqual([]);
    // b2 在另一侧但基座边缘距 access point 3" > 1"，不受影响
    const b2 = findOperative(r.state, "b2")!;
    expect(b2.woundsCurrent).toBe(14);
    expect(b2.aplPenalties).toEqual([]);
  });

  it("掷骰伤害导致失能则移出 operatives 并记入 casualties", () => {
    const seed = findSeed((s) => d6At(s, 0) === 6, "breach-kill");
    const s = baseBreachState({}, { b1: { woundsCurrent: 2 } }, { rng: { seed, drawn: 0 } });
    const r = commit(s, breach("a1", "bp1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.accessPoints[0]!.status).toBe("open");
    expect(findOperative(r.state, "b1")).toBeUndefined();
    expect(r.state.casualties).toContain("b1");
  });

  it("APL −1 持续到其下次激活结束；与 Stun 叠加；自己的激活中被施加则本次与下次（与 Stun 同口径）", () => {
    const seed = findSeed((s) => d6At(s, 0) === 4, "breach-apl");
    const s = baseBreachState({}, {}, { rng: { seed, drawn: 0 } });
    const afterBreach = mustCommit(s, breach("a1", "bp1", PARAMS));
    const b1 = findOperative(afterBreach, "b1")!;
    expect(b1.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 1 }]);
    expect(effectiveApl(b1)).toBe(2);

    // a1 结束激活 → beta 回合，b1 开始自己的激活
    const afterEnd = mustCommit(afterBreach, endActivation("a1"));
    expect(afterEnd.activeTeam).toBe("beta");
    const b1Started = mustCommit(afterEnd, setOrder("b1", "engage"));
    const b1Active = findOperative(b1Started, "b1")!;
    expect(b1Active.aplPenalties).toHaveLength(1);
    expect(effectiveApl(b1Active)).toBe(2);
    expect(aplRemaining(b1Active)).toBe(2);

    // b1 的这次激活结束 → 减益到期
    const b1Ended = mustCommit(b1Started, endActivation("b1"));
    const b1Done = findOperative(b1Ended, "b1")!;
    expect(b1Done.aplPenalties).toEqual([]);
    expect(effectiveApl(b1Done)).toBe(3);

    // 非激活中施加（如 Breach 后的 ready/expended 目标）：1 次激活结束即移除
    const other = baseBreachState();
    expect(applyAplPenalty(other, "b1", 1)).toBe(true);
    expect(effectiveApl(findOperative(other, "b1")!)).toBe(2);
    expireAplPenaltiesOnActivationEnd(findOperative(other, "b1")!);
    expect(effectiveApl(findOperative(other, "b1")!)).toBe(3);

    // 在目标自己的激活中施加：本次与下次都受影响
    const own = baseBreachState();
    expect(applyAplPenalty(own, "a1", 1)).toBe(true);
    expect(findOperative(own, "a1")!.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 2 }]);
    expect(effectiveApl(findOperative(own, "a1")!)).toBe(2);
    expireAplPenaltiesOnActivationEnd(findOperative(own, "a1")!);
    expect(effectiveApl(findOperative(own, "a1")!)).toBe(2);
    expireAplPenaltiesOnActivationEnd(findOperative(own, "a1")!);
    expect(effectiveApl(findOperative(own, "a1")!)).toBe(3);

    // 与 Stun 分别 −1，叠加
    const stacked = baseBreachState({}, { b1: { statuses: new Set(["stunned"]), stunTurns: 1 } });
    expect(applyAplPenalty(stacked, "b1", 1)).toBe(true);
    expect(effectiveApl(findOperative(stacked, "b1")!)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Counteract 与 Breach
// ---------------------------------------------------------------------------

describe("Counteract 中的 Breach", () => {
  function counterState(a1Patch: Partial<Operative> = {}): GameState {
    return baseBreachState(
      {},
      {
        a1: {
          activationState: "expended",
          activationStarted: false,
          onGuard: true,
          breachAtReducedCost: true,
          actionsUsed: new Set<ActionKind>(["shoot"]),
          keywords: ["GRENADIER"],
          ...a1Patch,
        },
        a2: { activationState: "expended", activationStarted: false, counteractedThisTp: true },
        b1: { activationState: "ready", activationStarted: false },
        b2: { activationState: "ready", activationStarted: false },
      },
      { activeOperativeId: null },
    );
  }

  it("减费后（1AP）反制可执行 Breach：不记 AP/actionsUsed、清除 onGuard、自动结束反制；旧台账被重置", () => {
    const s = counterState();
    const started = mustCommit(s, counteract("a1"));
    const a1Started = findOperative(started, "a1")!;
    expect(a1Started.breachAtReducedCost).toBe(false); // counteract 重置旧激活留下的标记
    expect(started.counteracting).toBe(true);

    const r = commit(started, breach("a1", "bp1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(1); // 回放步记录解析后的 1AP
    expect(r.state.accessPoints[0]!.status).toBe("open");
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.counteractedThisTp).toBe(true);
    expect(a1.aplSpent).toBe(0);
    // 反制动作不写入 actionsUsed（旧激活留下的辅助台账保持原样，且未追加 breach）
    expect(a1.actionsUsed).toEqual(new Set<ActionKind>(["shoot"]));
    expect(a1.onGuard).toBe(false);
    expect(r.state.counteracting).toBe(false);
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.activeTeam).toBe("beta");
  });

  it("无减费时 Breach 解析为 2AP，被「反制只能做 1AP 动作」闸门拒绝", () => {
    const s = counterState({ keywords: [] });
    const started = mustCommit(s, counteract("a1"));
    const rejected = commit(started, breach("a1", "bp1", PARAMS), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.detail).toContain("反制只能做 1AP 动作");
    expect(started.accessPoints[0]!.status).toBe("closed");
    expect(started.rng.drawn).toBe(0);
  });
});
