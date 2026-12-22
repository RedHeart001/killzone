import { describe, expect, it } from "vitest";
import {
  baseTouchesAccessPoint,
  isAccessPointInControlRange,
  isOnOtherSideOfAccessPoint,
  sideOfAccessPoint,
  touchingOpenAccessPoints,
} from "../src/engine/access";
import { counteract, fight, hatchwayFight, onGuardInterrupt, operateHatch } from "../src/engine/actions";
import { rollAttackDice } from "../src/engine/combat";
import { stateHash } from "../src/engine/canonical";
import {
  blockingWalls,
  commit as commitRaw,
  findOperative,
  inControlRange,
  inCover,
  isVisible,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { KT3_TOMB_WORLD_PARAMS, type RuleParams } from "../src/engine/params";
import type { AccessPointFeature, GameState, Operative, Point, Weapon } from "../src/engine/types";
import { effectiveLethalThreshold, hasCondensedTrigger } from "../src/engine/weapons";
import { ctx, makeDeployedState, PARAMS, TEST_BOLTGUN } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手
// ---------------------------------------------------------------------------

function withOps(
  state: GameState,
  positions: Record<string, Point>,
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

/** 竖直门洞：x = 15，y ∈ [10, 12]。左侧为 alpha，右侧为 beta。 */
const DOOR_SEG = { a: { x: 15, y: 10 }, b: { x: 15, y: 12 } };

function door(status: "open" | "closed" = "closed", over: Partial<AccessPointFeature> = {}): AccessPointFeature {
  return { id: "door1", kind: "hatchway", accessPoint: DOOR_SEG, status, ...over };
}

/** 低伤害近战武器：保证 Fight 测试中双方都存活，且只需 1 颗攻击骰。 */
function weakSword(): Weapon {
  return { id: "weak", name: "weak", kind: "melee", atk: 1, hit: 6, dmgNormal: 1, dmgCrit: 1, rangeIn: null, rules: [] };
}

// ---------------------------------------------------------------------------
// 地形：关闭的 access point 阻挡；打开后 Exposed，仅两侧墙参与
// ---------------------------------------------------------------------------

describe("Hatchway 地形状态（[TW] p.2–3）", () => {
  it("关闭的 access point 是 Heavy + Wall：阻挡可见；打开后不再阻挡，仅两侧墙参与 cover", () => {
    const base = makeDeployedState({ accessPoints: [door("closed")] });
    const s = withOps(base, { a1: { x: 12, y: 11 }, b1: { x: 18, y: 11 } });
    const a1 = findOperative(s, "a1")!;
    const b1 = findOperative(s, "b1")!;
    expect(isVisible(s, a1, b1)).toBe(false);
    expect(blockingWalls(s).length).toBe(1);

    const opened: GameState = { ...s, accessPoints: [door("open")] };
    expect(isVisible(opened, a1, b1)).toBe(true);
    expect(blockingWalls(opened).length).toBe(0);
    expect(inCover(opened, a1, b1, PARAMS)).toBe(false);

    // 打开后 Exposed：两侧墙仍是 Heavy + Wall，参与 cover/遮挡
    const withSides: GameState = {
      ...opened,
      accessPoints: [door("open", { sideWalls: [{ a: { x: 15, y: 11 }, b: { x: 15, y: 14 } }] })],
    };
    expect(blockingWalls(withSides).length).toBe(1);
    expect(inCover(withSides, a1, b1, PARAMS)).toBe(true);
    const behind = withOps(withSides, { b1: { x: 18, y: 13 } });
    expect(isVisible(behind, findOperative(behind, "a1")!, findOperative(behind, "b1")!)).toBe(false);
  });

  it("access point 几何口径：control range 边界、贴住、异侧、touch 列表", () => {
    const base = makeDeployedState({ accessPoints: [door("open")] });
    const at = (x: number, y: number): Operative => ({
      ...findOperative(base, "a1")!,
      position: { x, y },
    });
    const d = door("open");
    // 基座半径 1：圆心距 2.1 → 基座距 1.1 > 1；圆心距 2.0 → 基座距 1.0 恰在 control range
    expect(isAccessPointInControlRange(at(12.9, 11), d, PARAMS.controlRangeIn)).toBe(false);
    expect(isAccessPointInControlRange(at(13, 11), d, PARAMS.controlRangeIn)).toBe(true);
    // 贴住：圆心距 1.0 = 半径；1.1 不贴
    expect(baseTouchesAccessPoint(at(14, 11), d)).toBe(true);
    expect(baseTouchesAccessPoint(at(13.9, 11), d)).toBe(false);
    // 侧别：cross = 2*(15 - x)
    expect(sideOfAccessPoint(d, { x: 14, y: 11 })).toBe(1);
    expect(sideOfAccessPoint(d, { x: 17.5, y: 11 })).toBe(-1);
    expect(sideOfAccessPoint(d, { x: 15, y: 11 })).toBe(0);
    expect(isOnOtherSideOfAccessPoint(d, { x: 14, y: 11 }, { x: 17.5, y: 11 })).toBe(true);
    expect(isOnOtherSideOfAccessPoint(d, { x: 14, y: 11 }, { x: 13, y: 8 })).toBe(false);
    expect(isOnOtherSideOfAccessPoint(d, { x: 15, y: 11 }, { x: 17.5, y: 11 })).toBe(false);
    expect(touchingOpenAccessPoints(base, at(14, 11)).map((a) => a.id)).toEqual(["door1"]);
    expect(touchingOpenAccessPoints(base, at(13.9, 11))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Operate Hatch
// ---------------------------------------------------------------------------

describe("Operate Hatch（[TW] p.3）", () => {
  function nearDoor(patches: Record<string, Partial<Operative>> = {}, statePatch: Partial<GameState> = {}): GameState {
    const base = makeDeployedState({ accessPoints: [door("closed")], ...statePatch });
    return withOps(base, { a1: { x: 13.5, y: 11 } }, patches);
  }

  it("1AP 开关 hatchway；确定性；同一激活限一次", () => {
    const s = nearDoor();
    const act = operateHatch("a1", "door1", PARAMS);
    const r = commit(s, act, ctx);
    const r2 = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
    expect(r.state.accessPoints[0]!.status).toBe("open");
    // accessPoints 进入规范化状态哈希：开门前后哈希必须不同
    expect(stateHash(r.state)).not.toBe(stateHash(s));
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.aplSpent).toBe(PARAMS.apCost.operateHatch);
    expect(a1.actionsUsed.has("operate_hatch")).toBe(true);
    expect(r.step.rngDraws).toBe(0);
    // 同一次激活不能重复 Operate Hatch
    expect(commit(r.state, operateHatch("a1", "door1", PARAMS, "again"), ctx).ok).toBe(false);
  });

  it("access point 必须在 control range 内；敌方 control range 内不能操作；不能操作 breach point 或不存在的 id", () => {
    const far = withOps(nearDoor(), { a1: { x: 12.8, y: 11 } });
    expect(commit(far, operateHatch("a1", "door1", PARAMS), ctx).ok).toBe(false);

    const nearEnemy = withOps(nearDoor(), { b1: { x: 13.5, y: 13 } });
    expect(commit(nearEnemy, operateHatch("a1", "door1", PARAMS), ctx).ok).toBe(false);

    const breach = makeDeployedState({ accessPoints: [door("closed", { id: "bp1", kind: "breach" })] });
    const s = withOps(breach, { a1: { x: 13.5, y: 11 } });
    expect(commit(s, operateHatch("a1", "bp1", PARAMS), ctx).ok).toBe(false);

    expect(commit(nearDoor(), operateHatch("a1", "nope", PARAMS), ctx).ok).toBe(false);
  });

  it("已打开时 access point 在敌方 control range 内不能关闭；关闭时可打开；敌方远离后可关闭", () => {
    // a1 与 b1 各自在 access point 两端 1" 内，但彼此相距 > 1"（不在对方 control range）
    const openState = makeDeployedState({ accessPoints: [door("open")] });
    const s = withOps(openState, { a1: { x: 13.8, y: 9.2 }, b1: { x: 16.2, y: 12.8 } });
    const a1 = findOperative(s, "a1")!;
    const b1 = findOperative(s, "b1")!;
    expect(inControlRange(s, a1, b1, PARAMS.controlRangeIn)).toBe(false);
    expect(isAccessPointInControlRange(b1, s.accessPoints[0]!, PARAMS.controlRangeIn)).toBe(true);
    expect(commit(s, operateHatch("a1", "door1", PARAMS), ctx).ok).toBe(false);

    // 同样的敌方位置，门关闭时允许打开
    const closedState: GameState = { ...s, accessPoints: [door("closed")] };
    expect(commit(closedState, operateHatch("a1", "door1", PARAMS), ctx).ok).toBe(true);

    // 敌方不在 access point control range 内：允许关闭
    const farEnemy = withOps(openState, { a1: { x: 13.8, y: 9.2 }, b1: { x: 25, y: 20 } });
    const closed = commit(farEnemy, operateHatch("a1", "door1", PARAMS), ctx);
    expect(closed.ok).toBe(true);
    if (closed.ok) expect(closed.state.accessPoints[0]!.status).toBe("closed");
  });

  it("反制中可作 1AP 动作（不计激活台账、动作后离开 on guard）；正常激活中动作后打开敌方 on guard 窗口", () => {
    const base = makeDeployedState({ accessPoints: [door("closed")] });
    const counterState: GameState = {
      ...base,
      activeTeam: "alpha",
      activeOperativeId: null,
      operatives: base.operatives.map((o) => {
        if (o.id === "a1") {
          return {
            ...o,
            position: { x: 13.5, y: 11 },
            activationState: "expended" as const,
            order: "engage" as const,
            onGuard: true,
          };
        }
        if (o.id === "a2") return { ...o, activationState: "expended" as const, counteractedThisTp: true };
        if (o.id === "b1") return { ...o, activationState: "ready" as const };
        if (o.id === "b2") return { ...o, activationState: "expended" as const };
        return o;
      }),
    };
    const started = commit(counterState, counteract("a1"), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const acted = commit(started.state, operateHatch("a1", "door1", PARAMS), ctx);
    expect(acted.ok).toBe(true);
    if (!acted.ok) return;
    expect(acted.state.accessPoints[0]!.status).toBe("open");
    const a1 = findOperative(acted.state, "a1")!;
    expect(a1.counteractedThisTp).toBe(true);
    expect(a1.aplSpent).toBe(0);
    expect(a1.actionsUsed.size).toBe(0);
    expect(a1.onGuard).toBe(false);
    expect(acted.state.counteracting).toBe(false);
    expect(acted.state.activeOperativeId).toBeNull();
    expect(acted.state.activeTeam).toBe("beta");

    // 正常激活中 Operate Hatch 之后，敌方 on guard 干员获得打断窗口
    const guarded: GameState = {
      ...base,
      operatives: base.operatives.map((o) => {
        if (o.id === "a1") return { ...o, position: { x: 13.5, y: 11 } };
        if (o.id === "b1") return { ...o, onGuard: true, activationState: "expended" as const };
        if (o.id === "b2") return { ...o, activationState: "expended" as const, counteractedThisTp: true };
        return o;
      }),
    };
    const r = commit(guarded, operateHatch("a1", "door1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.guardWindow).toBe("beta");
    expect(r.state.accessPoints[0]!.status).toBe("open");
  });
});

// ---------------------------------------------------------------------------
// Hatchway Fight
// ---------------------------------------------------------------------------

describe("Hatchway Fight（[TW] p.7）", () => {
  function fightState(
    options: {
      door?: AccessPointFeature;
      positions?: Record<string, Point>;
      patches?: Record<string, Partial<Operative>>;
      state?: Partial<GameState>;
    } = {},
  ): GameState {
    const base = makeDeployedState({ accessPoints: [options.door ?? door("open")], ...options.state });
    return withOps(
      base,
      { a1: { x: 14, y: 11 }, b1: { x: 17.5, y: 11 }, a2: { x: 4, y: 2 }, b2: { x: 26, y: 20 }, ...options.positions },
      {
        a1: { weapons: [TEST_BOLTGUN, weakSword()] },
        b1: { weapons: [TEST_BOLTGUN, weakSword()] },
        ...options.patches,
      },
    );
  }

  it("贴住开放 access point 可对另一侧 2\" 内敌方发起 Fight；AP/动作/武器计数正确；确定性", () => {
    const s = fightState();
    const act = hatchwayFight("a1", "door1", "b1", PARAMS);
    const r = commit(s, act, ctx);
    const r2 = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
    expect(r.step.rngDraws).toBe(2); // 双方各 1 颗
    const a1 = findOperative(r.state, "a1")!;
    const b1 = findOperative(r.state, "b1")!;
    expect(a1.aplSpent).toBe(PARAMS.apCost.hatchwayFight);
    expect(a1.actionsUsed.has("hatchway_fight")).toBe(true);
    expect(a1.actionsUsed.has("fight")).toBe(true);
    expect(a1.weaponsUsed).toEqual(["weak"]);
    expect(a1.weaponUses.weak).toBe(1);
    expect(b1.weaponUses.weak).toBe(1);
    expect(b1.weaponsUsed).toEqual([]);
    expect(b1.activationState).toBe("ready");
    expect(r.state.activeOperativeId).toBe("a1");
    expect(r.state.activeTeam).toBe("alpha");
  });

  it("视为 Fight：与普通 Fight 共享每激活一次；Conceal order 也可用", () => {
    const s = fightState();
    const r = commit(s, hatchwayFight("a1", "door1", "b1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const rejected = commit(r.state, fight("a1", "b2", PARAMS), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.detail).toContain("fight");

    // 先普通 Fight（b2 在 a1 control range 内）→ 本激活不能再 Hatchway Fight
    const s2 = fightState({
      positions: { b2: { x: 16.2, y: 10 } },
      patches: { b2: { weapons: [TEST_BOLTGUN, weakSword()] } },
    });
    const fightRes = commit(
      s2,
      fight("a1", "b2", PARAMS, "f1", { weaponId: "weak", defenderWeaponId: "weak" }),
      ctx,
    );
    expect(fightRes.ok).toBe(true);
    if (!fightRes.ok) return;
    const blocked = commit(fightRes.state, hatchwayFight("a1", "door1", "b1", PARAMS), ctx);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.detail).toContain("Hatchway Fight 视为 Fight");

    // Fight 没有 order 限制：Conceal 也可做 Hatchway Fight
    const conceal = fightState({ patches: { a1: { order: "conceal" } } });
    expect(commit(conceal, hatchwayFight("a1", "door1", "b1", PARAMS), ctx).ok).toBe(true);
  });

  it("合法性：关闭 / 未贴住 / 距 access point 超 2\" / 同侧 / 敌方 control range 内 / 友方都被拒；开放 breach point 可用", () => {
    const tryFight = (s: GameState, apId = "door1", target = "b1"): boolean =>
      commit(s, hatchwayFight("a1", apId, target, PARAMS), ctx).ok;

    expect(tryFight(fightState({ door: door("closed") }))).toBe(false);
    expect(tryFight(fightState({ positions: { a1: { x: 13.5, y: 11 } } }))).toBe(false); // 离 access point 1.5" 不贴
    expect(tryFight(fightState({ positions: { b1: { x: 18.5, y: 11 } } }))).toBe(false); // 基座距 2.5" > 2"
    expect(tryFight(fightState({ positions: { b1: { x: 13, y: 8 } } }))).toBe(false); // 同侧
    expect(tryFight(fightState({ positions: { b2: { x: 15.5, y: 13 } } }))).toBe(false); // a1 在 b2 control range 内
    expect(tryFight(fightState(), "door1", "a2")).toBe(false); // 友方
    expect(tryFight(fightState(), "nope")).toBe(false);

    const breach = door("open", { id: "bp1", kind: "breach" });
    expect(tryFight(fightState({ door: breach }), "bp1")).toBe(true);
  });

  it("On Guard 免费动作包含 Hatchway Fight：不耗 AP/actionsUsed/weaponsUsed，受贴门与不在敌方 control range 约束", () => {
    const base = makeDeployedState({ accessPoints: [door("open")] });
    const s = withOps(
      {
        ...base,
        guardWindow: "beta",
        operatives: base.operatives.map((o) => {
          if (o.id === "b1") {
            return {
              ...o,
              onGuard: true,
              activationState: "expended" as const,
              order: "engage" as const,
              weapons: [TEST_BOLTGUN, weakSword()],
            };
          }
          if (o.id === "b2") {
            return { ...o, activationState: "expended" as const, counteractedThisTp: true, order: "conceal" as const };
          }
          if (o.id === "a1") return { ...o, weapons: [TEST_BOLTGUN, weakSword()] };
          return o;
        }),
      },
      { a1: { x: 17.5, y: 11 }, b1: { x: 14, y: 11 }, a2: { x: 4, y: 2 }, b2: { x: 26, y: 20 } },
    );
    const r = commit(
      s,
      onGuardInterrupt("b1", { kind: "hatchway_fight", accessPointId: "door1", targetId: "a1" }, PARAMS),
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.rngDraws).toBe(2);
    const b1 = findOperative(r.state, "b1")!;
    const a1 = findOperative(r.state, "a1")!;
    expect(b1.onGuard).toBe(false);
    expect(b1.cannotCounteractThisTp).toBe(true);
    expect(b1.aplSpent).toBe(0);
    expect(b1.actionsUsed.size).toBe(0);
    expect(b1.weaponsUsed).toEqual([]);
    expect(b1.weaponUses.weak).toBe(1);
    expect(a1.weaponUses.weak).toBe(1);
    expect(r.state.guardWindow).toBeNull();
    expect(r.state.guardInterruptUsed).toBe(true);
    expect(r.state.activeOperativeId).toBe("a1");
    expect(r.state.activeTeam).toBe("alpha");

    const notTouching = withOps(s, { b1: { x: 13.5, y: 11 } });
    const rejected = commit(
      notTouching,
      onGuardInterrupt("b1", { kind: "hatchway_fight", accessPointId: "door1", targetId: "a1" }, PARAMS),
      ctx,
    );
    expect(rejected.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Condensed Environment
// ---------------------------------------------------------------------------

describe("Condensed Environment（[TW] p.7）", () => {
  const mk = (rules: Weapon["rules"]): Weapon => ({
    id: "w",
    name: "w",
    kind: "ranged",
    atk: 1,
    hit: 3,
    dmgNormal: 1,
    dmgCrit: 2,
    rangeIn: null,
    rules,
  });

  function rollout(weapon: Weapon, params: RuleParams, die: number) {
    const base = makeDeployedState();
    const op = findOperative(base, "a1")!;
    return rollAttackDice(op, weapon, params, () => [die]);
  }

  it("Blast / Torrent / 带距离 Devastating 在 Tomb World 参数下获得 Lethal 5+；普通武器与不带距离的 Devastating 不获得", () => {
    const triggering: Weapon["rules"][] = [
      [{ type: "blast", x: 2 }],
      [{ type: "torrent", x: 2 }],
      [{ type: "devastating", x: 1, distanceIn: 2 }],
    ];
    for (const rules of triggering) {
      const w = mk(rules);
      expect(hasCondensedTrigger(w)).toBe(true);
      expect(effectiveLethalThreshold(w, PARAMS)).toBeNull();
      expect(effectiveLethalThreshold(w, KT3_TOMB_WORLD_PARAMS)).toBe(5);
      // 骰面 5：普通参数命中为 normal；Tomb World 下 ≥ Lethal 5+ → critical
      expect(rollout(w, PARAMS, 5)).toMatchObject({ normals: 1, criticals: 0 });
      expect(rollout(w, KT3_TOMB_WORLD_PARAMS, 5)).toMatchObject({ normals: 0, criticals: 1 });
    }

    const plain = mk([]);
    expect(hasCondensedTrigger(plain)).toBe(false);
    expect(effectiveLethalThreshold(plain, KT3_TOMB_WORLD_PARAMS)).toBeNull();
    expect(rollout(plain, KT3_TOMB_WORLD_PARAMS, 5)).toMatchObject({ normals: 1, criticals: 0 });

    const shortDev = mk([{ type: "devastating", x: 4 }]);
    expect(hasCondensedTrigger(shortDev)).toBe(false);
    expect(effectiveLethalThreshold(shortDev, KT3_TOMB_WORLD_PARAMS)).toBeNull();
    expect(rollout(shortDev, KT3_TOMB_WORLD_PARAMS, 5)).toMatchObject({ normals: 1, criticals: 0 });
  });

  it("武器自带更好的 Lethal（如 Lethal 4+）取最低阈值", () => {
    const w = mk([{ type: "lethal", x: 4 }, { type: "blast", x: 2 }]);
    expect(effectiveLethalThreshold(w, PARAMS)).toBe(4);
    expect(effectiveLethalThreshold(w, KT3_TOMB_WORLD_PARAMS)).toBe(4);
    expect(rollout(w, KT3_TOMB_WORLD_PARAMS, 5)).toMatchObject({ normals: 0, criticals: 1 });
    expect(rollout(w, KT3_TOMB_WORLD_PARAMS, 4)).toMatchObject({ normals: 0, criticals: 1 });
  });
});
