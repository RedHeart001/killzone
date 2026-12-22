import { describe, expect, it } from "vitest";
import { dash, endActivation, fight, reposition, shoot } from "../src/engine/actions";
import {
  allocateDefence,
  blastSecondaryTargets,
  classifyAttackDie,
  isValidShootTarget,
  isValidTorrentSecondary,
  resolveFight,
  resolveShoot,
  resolveShootSequence,
  rollAttackDice,
  rollDefenceDice,
  stateDiceRoller,
  type DiceRoller,
} from "../src/engine/combat";
import {
  applyStun,
  cloneState,
  commit as commitRaw,
  effectiveApl,
  expireStunOnActivationEnd,
  findOperative,
  inCover,
  isVisible,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { stateHash } from "../src/engine/canonical";
import { d6At } from "../src/engine/rng";
import type { ActionKind, GameState, Operative, Point, Weapon, WeaponRule } from "../src/engine/types";
import {
  accurateRetainCount,
  effectiveHitStat,
  heavyAllowsUse,
  heavyBlocksMove,
  isMoveActionKind,
  lethalThreshold,
  limitedUsesOf,
  pickWeapon,
  rangeRuleOf,
  ruleSum,
  weaponAvailable,
} from "../src/engine/weapons";
import { ctx, makeDeployedState, PARAMS, terrain, TEST_BOLTGUN, TEST_CHAINSWORD } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手
// ---------------------------------------------------------------------------

function mkWeapon(over: Partial<Weapon> & { id: string }): Weapon {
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
  return mkWeapon({ kind: "melee", atk: 4, dmgNormal: 3, dmgCrit: 4, ...over });
}

function withOp(state: GameState, id: string, patch: Partial<Operative>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => (o.id === id ? { ...o, ...patch } : o)),
  };
}

function withPositions(state: GameState, positions: Record<string, Point>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) =>
      positions[o.id] ? { ...o, position: positions[o.id]! } : o,
    ),
  };
}

function scripted(batches: number[][]): { roller: DiceRoller; calls: number[]; assertDone: () => void } {
  const calls: number[] = [];
  let i = 0;
  const roller: DiceRoller = (count) => {
    calls.push(count);
    const batch = batches[i++];
    if (!batch) throw new Error(`多余的掷骰请求：count=${count}`);
    if (batch.length !== count) throw new Error(`掷骰数不符：请求 ${count}，脚本给了 ${batch.length}`);
    return batch.slice();
  };
  const assertDone = () => {
    expect(i).toBe(batches.length);
  };
  return { roller, calls, assertDone };
}

function findSeed(pred: (seed: string) => boolean, base = "combat-seed"): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

const a1 = (state: GameState): Operative => findOperative(state, "a1")!;

/** 默认已部署状态：a1(4,2) a2(12,2) b1(20,20) b2(26,20)，无地形，全员 Engage。 */
const plain = (): GameState => makeDeployedState();

// ---------------------------------------------------------------------------
// 攻击骰
// ---------------------------------------------------------------------------

describe("攻击骰：分类、Injured、Lethal、Accurate", () => {
  it("1 恒失败、6 恒 critical、≥ Hit 为 normal、≥ Lethal 为 critical（[LR] p.2–3）", () => {
    expect(classifyAttackDie(1, 3, null)).toBe("fail");
    expect(classifyAttackDie(2, 3, null)).toBe("fail");
    expect(classifyAttackDie(3, 3, null)).toBe("normal");
    expect(classifyAttackDie(5, 3, null)).toBe("normal");
    expect(classifyAttackDie(6, 3, null)).toBe("critical");
    expect(classifyAttackDie(1, 3, 2)).toBe("fail");
    expect(classifyAttackDie(4, 3, 5)).toBe("normal");
    expect(classifyAttackDie(5, 3, 5)).toBe("critical");
    expect(classifyAttackDie(6, 7, null)).toBe("critical");
  });

  it("基础掷骰：Atk 4、Hit 3+，统计 normal/critical/fail", () => {
    const s = plain();
    const w = mkWeapon({ id: "w", atk: 4, hit: 3 });
    const r = scripted([[1, 2, 3, 6]]);
    const res = rollAttackDice(a1(s), w, PARAMS, r.roller);
    expect(res.hitStat).toBe(3);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.fails).toBe(2);
    expect(res.rolledValues).toEqual([1, 2, 3, 6]);
    expect(r.calls).toEqual([4]);
    r.assertDone();
  });

  it("Injured（剩余伤口 < 起始一半）时 Hit 变差 1（[LR] p.2）", () => {
    const w = mkWeapon({ id: "w", atk: 4, hit: 3 });
    const injured = withOp(plain(), "a1", { woundsCurrent: 6, woundsMax: 14 });
    const r = scripted([[2, 3, 4, 6]]);
    const res = rollAttackDice(a1(injured), w, PARAMS, r.roller);
    expect(res.hitStat).toBe(4);
    expect(res.normals).toBe(1); // 4
    expect(res.criticals).toBe(1); // 6
    expect(res.fails).toBe(2); // 2, 3
    expect(effectiveHitStat(a1(injured), w, PARAMS)).toBe(4);
    expect(effectiveHitStat(a1(injured), w, PARAMS, 1)).toBe(5);

    const notInjured = withOp(plain(), "a1", { woundsCurrent: 7, woundsMax: 14 });
    expect(effectiveHitStat(a1(notInjured), w, PARAMS)).toBe(3);
  });

  it("Lethal x+：≥ x 的成功变为 critical，阈值取最低", () => {
    const w = mkWeapon({ id: "w", atk: 3, hit: 3, rules: [{ type: "lethal", x: 5 }] });
    const r = scripted([[4, 5, 6]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(2);
    expect(lethalThreshold(w)).toBe(5);
    expect(
      lethalThreshold(
        mkWeapon({ id: "w2", rules: [{ type: "lethal", x: 5 }, { type: "lethal", x: 4 }] }),
      ),
    ).toBe(4);
    expect(lethalThreshold(TEST_BOLTGUN)).toBeNull();
  });

  it("Accurate x：不掷直接保留 normal success；多个实例按 Accurate 2；不超过 Atk", () => {
    const w = mkWeapon({ id: "w", atk: 4, hit: 3, rules: [{ type: "accurate", x: 2 }] });
    const r = scripted([[3, 1]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([2]);
    expect(res.accurateNormals).toBe(2);
    expect(res.normals).toBe(3);
    expect(res.fails).toBe(1);
    expect(res.rolledValues).toEqual([3, 1]);
    r.assertDone();

    const multi = mkWeapon({
      id: "m",
      atk: 4,
      hit: 3,
      rules: [{ type: "accurate", x: 1 }, { type: "accurate", x: 1 }],
    });
    expect(accurateRetainCount(multi)).toBe(2);
    const r2 = scripted([[6, 1]]);
    const res2 = rollAttackDice(a1(plain()), multi, PARAMS, r2.roller);
    expect(r2.calls).toEqual([2]);
    expect(res2.accurateNormals).toBe(2);
    expect(res2.normals).toBe(2);
    expect(res2.criticals).toBe(1);
    expect(res2.fails).toBe(1);

    const huge = mkWeapon({ id: "h", atk: 4, hit: 3, rules: [{ type: "accurate", x: 5 }] });
    const r3 = scripted([]);
    const res3 = rollAttackDice(a1(plain()), huge, PARAMS, r3.roller);
    expect(r3.calls).toEqual([]);
    expect(res3.accurateNormals).toBe(4);
    expect(res3.normals).toBe(4);
    expect(res3.fails).toBe(0);
  });

  it("Accurate 直接保留的骰子不能被重掷（[UL] p.6）", () => {
    const w = mkWeapon({ id: "w", atk: 2, hit: 3, rules: [{ type: "accurate", x: 1 }, { type: "balanced" }] });
    const r = scripted([[1], [5]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([1, 1]);
    expect(res.accurateNormals).toBe(1);
    expect(res.normals).toBe(2);
    expect(res.fails).toBe(0);
    expect(res.rolledValues).toEqual([1, 5]);
    r.assertDone();

    const only = mkWeapon({ id: "o", atk: 1, hit: 3, rules: [{ type: "accurate", x: 1 }, { type: "balanced" }] });
    const r2 = scripted([]);
    const res2 = rollAttackDice(a1(plain()), only, PARAMS, r2.roller);
    expect(r2.calls).toEqual([]);
    expect(res2.normals).toBe(1);
  });
});

describe("攻击骰：重掷、Rending、Punishing、Severe", () => {
  it("Relentless 重掷所有失败骰；没有失败则不重掷", () => {
    const w = mkWeapon({ id: "w", atk: 2, hit: 3, rules: [{ type: "relentless" }] });
    const r = scripted([[1, 2], [4, 6]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([2, 2]);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.fails).toBe(0);
    expect(res.rolledValues).toEqual([1, 2, 4, 6]);
    r.assertDone();

    const r2 = scripted([[3, 6]]);
    const res2 = rollAttackDice(a1(plain()), w, PARAMS, r2.roller);
    expect(r2.calls).toEqual([2]);
    expect(res2.normals).toBe(1);
    expect(res2.criticals).toBe(1);
    r2.assertDone();
  });

  it("同一颗骰最多重掷一次：Relentless 之后 Ceaseless / Balanced 都不能再动它（[UL] p.7）", () => {
    const w = mkWeapon({
      id: "w",
      atk: 2,
      hit: 3,
      rules: [{ type: "relentless" }, { type: "ceaseless" }, { type: "balanced" }],
    });
    const r = scripted([[1, 2], [3, 1]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([2, 2]);
    expect(res.normals).toBe(1);
    expect(res.fails).toBe(1);
    expect(res.criticals).toBe(0);
    r.assertDone();
  });

  it("Ceaseless 重掷某一种点数的所有骰子；Balanced 重掷一颗尚未重掷的失败骰", () => {
    const w = mkWeapon({ id: "w", atk: 4, hit: 3, rules: [{ type: "ceaseless" }] });
    const r = scripted([[1, 2, 2, 6], [1, 4]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([4, 2]);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.fails).toBe(2);
    expect(res.rolledValues).toEqual([1, 2, 2, 6, 1, 4]);
    r.assertDone();

    const combo = mkWeapon({ id: "c", atk: 3, hit: 3, rules: [{ type: "ceaseless" }, { type: "balanced" }] });
    const r2 = scripted([[1, 2, 2], [3, 4], [5]]);
    const res2 = rollAttackDice(a1(plain()), combo, PARAMS, r2.roller);
    expect(r2.calls).toEqual([3, 2, 1]);
    expect(res2.normals).toBe(3);
    expect(res2.fails).toBe(0);
    r2.assertDone();
  });

  it("Balanced 只重掷一颗失败骰", () => {
    const w = mkWeapon({ id: "w", atk: 2, hit: 3, rules: [{ type: "balanced" }] });
    const r = scripted([[1, 2], [5]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(r.calls).toEqual([2, 1]);
    expect(res.normals).toBe(1);
    expect(res.fails).toBe(1);
    r.assertDone();
  });

  it("Rending：有 critical 时把一颗掷出的 normal 改为 critical；Accurate 保留的骰子不能改", () => {
    const w = mkWeapon({ id: "w", atk: 3, hit: 3, rules: [{ type: "rending" }] });
    const r = scripted([[3, 4, 6]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(2);
    expect(res.rendingCrits).toBe(1);

    const noCrit = mkWeapon({ id: "n", atk: 3, hit: 3, rules: [{ type: "rending" }] });
    const r2 = scripted([[3, 3, 1]]);
    const res2 = rollAttackDice(a1(plain()), noCrit, PARAMS, r2.roller);
    expect(res2.normals).toBe(2);
    expect(res2.criticals).toBe(0);
    expect(res2.rendingCrits).toBe(0);

    // Accurate 1 + 掷出 [6]：只有 Accurate 的 normal 和掷出的 critical，没有可转化的掷出 normal
    const acc = mkWeapon({
      id: "a",
      atk: 2,
      hit: 3,
      rules: [{ type: "accurate", x: 1 }, { type: "rending" }],
    });
    const r3 = scripted([[6]]);
    const res3 = rollAttackDice(a1(plain()), acc, PARAMS, r3.roller);
    expect(res3.accurateNormals).toBe(1);
    expect(res3.normals).toBe(1);
    expect(res3.criticals).toBe(1);
    expect(res3.rendingCrits).toBe(0);

    // Accurate 1 + 掷出 [6, 3]：3 是掷出的 normal，可被 Rending 转化
    const acc2 = mkWeapon({
      id: "a2",
      atk: 3,
      hit: 3,
      rules: [{ type: "accurate", x: 1 }, { type: "rending" }],
    });
    const r4 = scripted([[6, 3]]);
    const res4 = rollAttackDice(a1(plain()), acc2, PARAMS, r4.roller);
    expect(r4.calls).toEqual([2]);
    expect(res4.normals).toBe(1);
    expect(res4.criticals).toBe(2);
    expect(res4.rendingCrits).toBe(1);
  });

  it("Punishing：有 critical 时把一颗 fail 保留为 normal success", () => {
    const w = mkWeapon({ id: "w", atk: 3, hit: 3, rules: [{ type: "punishing" }] });
    const r = scripted([[6, 3, 1]]);
    const res = rollAttackDice(a1(plain()), w, PARAMS, r.roller);
    expect(res.criticals).toBe(1);
    expect(res.normals).toBe(2);
    expect(res.fails).toBe(0);
    expect(res.punishingNormals).toBe(1);

    const r2 = scripted([[3, 1, 1]]);
    const res2 = rollAttackDice(a1(plain()), w, PARAMS, r2.roller);
    expect(res2.criticals).toBe(0);
    expect(res2.normals).toBe(1);
    expect(res2.fails).toBe(2);
    expect(res2.punishingNormals).toBe(0);
  });

  it("Severe：无 critical 时把一颗 normal 改为 critical；不触发 Punishing / Rending", () => {
    const sev = mkWeapon({ id: "s", atk: 2, hit: 3, rules: [{ type: "severe" }] });
    const r = scripted([[3, 3]]);
    const res = rollAttackDice(a1(plain()), sev, PARAMS, r.roller);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.severeCrits).toBe(1);

    const withPun = mkWeapon({
      id: "sp",
      atk: 2,
      hit: 3,
      rules: [{ type: "severe" }, { type: "punishing" }],
    });
    const r2 = scripted([[3, 1]]);
    const res2 = rollAttackDice(a1(plain()), withPun, PARAMS, r2.roller);
    expect(res2.criticals).toBe(1);
    expect(res2.normals).toBe(0);
    expect(res2.fails).toBe(1);
    expect(res2.severeCrits).toBe(1);
    expect(res2.punishingNormals).toBe(0);

    const withRend = mkWeapon({
      id: "sr",
      atk: 3,
      hit: 3,
      rules: [{ type: "severe" }, { type: "rending" }],
    });
    const r3 = scripted([[3, 4, 1]]);
    const res3 = rollAttackDice(a1(plain()), withRend, PARAMS, r3.roller);
    expect(res3.criticals).toBe(1);
    expect(res3.normals).toBe(1);
    expect(res3.fails).toBe(1);
    expect(res3.severeCrits).toBe(1);
    expect(res3.rendingCrits).toBe(0);

    const r4 = scripted([[6, 3]]);
    const res4 = rollAttackDice(a1(plain()), sev, PARAMS, r4.roller);
    expect(res4.criticals).toBe(1);
    expect(res4.normals).toBe(1);
    expect(res4.severeCrits).toBe(0);

    // Severe 是「改变已保留的骰子」，可作用于 Accurate 保留的 normal（[UL] p.7）
    const sevAcc = mkWeapon({
      id: "sa",
      atk: 2,
      hit: 3,
      rules: [{ type: "accurate", x: 1 }, { type: "severe" }],
    });
    const r5 = scripted([[1]]);
    const res5 = rollAttackDice(a1(plain()), sevAcc, PARAMS, r5.roller);
    expect(res5.criticals).toBe(1);
    expect(res5.normals).toBe(0);
    expect(res5.fails).toBe(1);
    expect(res5.severeCrits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 防御骰与分配
// ---------------------------------------------------------------------------

describe("防御骰：Save、Cover、Saturate、Brutal、Piercing", () => {
  const baseMods = {
    inCover: false,
    saturate: false,
    piercing: 0,
    piercingCrits: 0,
    attackerCriticals: 0,
  };

  it("3 枚 D6，≥ Save 为 normal，6 为 critical，1 为失败（[LR] p.2 第 4 步）", () => {
    const s = plain();
    const r = scripted([[1, 3, 6]]);
    const res = rollDefenceDice(a1(s), PARAMS, baseMods, r.roller);
    expect(r.calls).toEqual([3]);
    expect(res.normals).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.coverNormals).toBe(0);
    expect(res.rolls).toEqual([1, 3, 6]);

    const op = { ...a1(s), save: 4 };
    const r2 = scripted([[3, 4, 6]]);
    const res2 = rollDefenceDice(op, PARAMS, baseMods, r2.roller);
    expect(res2.normals).toBe(1);
    expect(res2.criticals).toBe(1);
  });

  it("Cover：直接保留一枚防御骰为 normal success，不掷它；Saturate / Brutal 时不保留", () => {
    const op = a1(plain());
    const r = scripted([[1, 5]]);
    const res = rollDefenceDice(op, PARAMS, { ...baseMods, inCover: true }, r.roller);
    expect(r.calls).toEqual([2]);
    expect(res.coverNormals).toBe(1);
    expect(res.normals).toBe(2);
    expect(res.criticals).toBe(0);
    expect(res.rolls).toEqual([1, 5]);
    r.assertDone();

    const r2 = scripted([[1, 5, 6]]);
    const res2 = rollDefenceDice(op, PARAMS, { ...baseMods, inCover: true, saturate: true }, r2.roller);
    expect(r2.calls).toEqual([3]);
    expect(res2.coverNormals).toBe(0);
    expect(res2.normals).toBe(1);
    expect(res2.criticals).toBe(1);

    const r3 = scripted([[1, 5, 6]]);
    const res3 = rollDefenceDice(op, PARAMS, { ...baseMods, inCover: true, brutal: true }, r3.roller);
    expect(r3.calls).toEqual([3]);
    expect(res3.coverNormals).toBe(0);
    expect(res3.normals).toBe(1);
    expect(res3.criticals).toBe(1);
  });

  it("Piercing x 少收 x 枚；Piercing Crits x 只在攻击方保有 critical 时生效", () => {
    const op = a1(plain());
    const r = scripted([[6]]);
    const res = rollDefenceDice(op, PARAMS, { ...baseMods, piercing: 2 }, r.roller);
    expect(r.calls).toEqual([1]);
    expect(res.criticals).toBe(1);

    const r2 = scripted([[1, 1]]);
    rollDefenceDice(op, PARAMS, { ...baseMods, piercing: 1, piercingCrits: 1, attackerCriticals: 0 }, r2.roller);
    expect(r2.calls).toEqual([2]);

    const r3 = scripted([[1]]);
    rollDefenceDice(op, PARAMS, { ...baseMods, piercing: 1, piercingCrits: 1, attackerCriticals: 1 }, r3.roller);
    expect(r3.calls).toEqual([1]);

    const r4 = scripted([]);
    const res4 = rollDefenceDice(op, PARAMS, { ...baseMods, piercing: 3, inCover: true }, r4.roller);
    expect(r4.calls).toEqual([]);
    expect(res4.normals).toBe(0);
    expect(res4.coverNormals).toBe(0);

    const r5 = scripted([]);
    const res5 = rollDefenceDice(op, PARAMS, { ...baseMods, piercing: 2, inCover: true }, r5.roller);
    expect(r5.calls).toEqual([]);
    expect(res5.coverNormals).toBe(1);
    expect(res5.normals).toBe(1);
  });
});

describe("防御骰分配：normal / critical / Brutal", () => {
  it("空攻击骰不造成伤害", () => {
    expect(allocateDefence(0, 0, 3, 1, { dmgNormal: 3, dmgCrit: 4, brutal: false }).damage).toBe(0);
  });

  it("normal 挡 normal、critical 挡 critical：各自抵消", () => {
    const alloc = allocateDefence(2, 1, 1, 1, { dmgNormal: 3, dmgCrit: 4, brutal: false });
    expect(alloc).toEqual({
      blockedNormals: 1,
      blockedCriticals: 1,
      unblockedNormals: 1,
      unblockedCriticals: 0,
      damage: 3,
    });
  });

  it("两枚 normal 可挡一枚 critical；按总伤害最小决定是否值当", () => {
    // 挡 crit：留 1N = 3 伤害；挡 normal：留 1C = 7 伤害 → 挡 crit
    const a = allocateDefence(1, 1, 2, 0, { dmgNormal: 3, dmgCrit: 7, brutal: false });
    expect(a.blockedCriticals).toBe(1);
    expect(a.unblockedNormals).toBe(1);
    expect(a.damage).toBe(3);

    // 2N + 1C 攻 vs 2N 防：挡 2N 留 1C = 4；挡 1C 留 2N = 6 → 留 crit 划算
    const b = allocateDefence(2, 1, 2, 0, { dmgNormal: 3, dmgCrit: 4, brutal: false });
    expect(b.blockedNormals).toBe(2);
    expect(b.blockedCriticals).toBe(0);
    expect(b.unblockedCriticals).toBe(1);
    expect(b.damage).toBe(4);
  });

  it("Brutal：防守方只能用 critical success 格挡", () => {
    const noCrits = allocateDefence(1, 0, 3, 0, { dmgNormal: 3, dmgCrit: 4, brutal: true });
    expect(noCrits.damage).toBe(3);
    expect(noCrits.blockedNormals).toBe(0);

    const withCrit = allocateDefence(1, 1, 0, 1, { dmgNormal: 3, dmgCrit: 4, brutal: true });
    expect(withCrit.blockedCriticals).toBe(1);
    expect(withCrit.unblockedNormals).toBe(1);
    expect(withCrit.damage).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 合法目标、Blast、Torrent、武器助手
// ---------------------------------------------------------------------------

describe("合法目标（[LR] p.2）与 Seek / Range", () => {
  const wallNear = (targetX: number) =>
    terrain("wall", "blocking", [
      { x: targetX - 2.2, y: 18 },
      { x: targetX - 2, y: 18 },
      { x: targetX - 2, y: 22 },
      { x: targetX - 2.2, y: 22 },
    ]);

  it("Range x：基座间隙 ≤ x 才是合法目标", () => {
    const w = mkWeapon({ id: "r", rangeIn: 7 });
    const inRange = withPositions(plain(), { a2: { x: 25, y: 20 }, b1: { x: 13, y: 2 } }); // 间隙 7
    expect(isValidShootTarget(inRange, a1(inRange), findOperative(inRange, "b1")!, w, PARAMS)).toBe(true);
    const out = withPositions(plain(), { a2: { x: 25, y: 20 }, b1: { x: 13.1, y: 2 } }); // 间隙 7.1
    expect(isValidShootTarget(out, a1(out), findOperative(out, "b1")!, w, PARAMS)).toBe(false);
  });

  it("Conceal 且在 cover 不是合法目标；Seek 可使其成为合法目标（cover save 仍在）", () => {
    const base = { ...plain(), terrain: [wallNear(20)] };
    const concealed = withOp(base, "b1", { order: "conceal" });
    const att = a1(concealed);
    const target = findOperative(concealed, "b1")!;
    expect(inCover(concealed, att, target, PARAMS)).toBe(true);
    expect(isValidShootTarget(concealed, att, target, mkWeapon({ id: "g" }), PARAMS)).toBe(false);
    expect(
      isValidShootTarget(
        concealed,
        att,
        target,
        mkWeapon({ id: "s", rules: [{ type: "seek" }] }),
        PARAMS,
      ),
    ).toBe(true);
    expect(isValidShootTarget(plain(), a1(plain()), findOperative(plain(), "b2")!, mkWeapon({ id: "g" }), PARAMS)).toBe(
      true,
    );
  });

  it("目标的 control range 内有攻击方友军 → 不合法；Conceal 但不在 cover 仍然合法", () => {
    const blocked = withPositions(plain(), { a2: { x: 22, y: 20 } });
    expect(
      isValidShootTarget(blocked, a1(blocked), findOperative(blocked, "b1")!, mkWeapon({ id: "g" }), PARAMS),
    ).toBe(false);

    const concealed = withOp(plain(), "b1", { order: "conceal" });
    expect(isValidShootTarget(concealed, a1(concealed), findOperative(concealed, "b1")!, mkWeapon({ id: "g" }), PARAMS)).toBe(
      true,
    );
  });
});

describe("Blast 与 Torrent 次要目标合法性", () => {
  it("Blast x：攻击方可见且距主目标 ≤ x 的其他干员（含友方），排除主目标与攻击者", () => {
    // a1(4,2) b1(12,2) 主目标；a2(8.3,2) 间隙 1.7；b2(14.2,2) 间隙 0.2；均 ≤ Blast 2"
    const s = withPositions(plain(), {
      a2: { x: 8.3, y: 2 },
      b1: { x: 12, y: 2 },
      b2: { x: 14.2, y: 2 },
    });
    const w = mkWeapon({ id: "b", rules: [{ type: "blast", x: 2 }] });
    const att = a1(s);
    const primary = findOperative(s, "b1")!;
    expect(blastSecondaryTargets(s, att, primary, w, PARAMS).map((o) => o.id)).toEqual(["a2", "b2"]);

    const veryFar = withPositions(s, { b2: { x: 16.5, y: 2 } }); // 距离 4.5 - 2 = 2.5 > 2
    expect(
      blastSecondaryTargets(veryFar, a1(veryFar), findOperative(veryFar, "b1")!, w, PARAMS).map((o) => o.id),
    ).toEqual(["a2"]);
  });

  it("Torrent x：必须是其他合法目标、距主目标 ≤ x、且不在友方 control range 内", () => {
    const s = withPositions(plain(), {
      a2: { x: 25, y: 20 },
      b1: { x: 12, y: 2 },
      b2: { x: 14.5, y: 2 }, // 距主目标间隙 0.5
    });
    const att = a1(s);
    const primary = findOperative(s, "b1")!;
    const cand = findOperative(s, "b2")!;
    const torrent = mkWeapon({ id: "t", rules: [{ type: "torrent", x: 2 }] });
    expect(isValidTorrentSecondary(s, att, primary, cand, torrent, PARAMS)).toBe(true);

    const tooFar = withPositions(s, { b2: { x: 17, y: 2 } }); // 间隙 3 > 2
    expect(
      isValidTorrentSecondary(
        tooFar,
        a1(tooFar),
        findOperative(tooFar, "b1")!,
        findOperative(tooFar, "b2")!,
        torrent,
        PARAMS,
      ),
    ).toBe(false);

    const friendlyNear = withPositions(s, { a2: { x: 16.5, y: 2 } }); // 在 b2 control range 内
    expect(
      isValidTorrentSecondary(
        friendlyNear,
        a1(friendlyNear),
        findOperative(friendlyNear, "b1")!,
        findOperative(friendlyNear, "b2")!,
        torrent,
        PARAMS,
      ),
    ).toBe(false);

    // 射程限制同样适用于次要目标：a1→b2 间隙 8.5 > 8
    const ranged = mkWeapon({ id: "tr", rangeIn: 8, rules: [{ type: "torrent", x: 2 }] });
    expect(isValidTorrentSecondary(s, att, primary, cand, ranged, PARAMS)).toBe(false);

    // 主目标本身/不存在的距离规则
    expect(isValidTorrentSecondary(s, att, primary, primary, torrent, PARAMS)).toBe(false);
    expect(isValidTorrentSecondary(s, att, primary, cand, mkWeapon({ id: "x" }), PARAMS)).toBe(false);
  });

  it("Torrent 次要目标须满足 Conceal/cover 规则；Seek 可绕过", () => {
    // 部分阻挡的墙：a1(4,2) 到 b1(12,2)/b2(14.5,2) 可见但 b2 在 cover 中
    const wall = terrain("wall", "blocking", [
      { x: 10, y: 2.2 },
      { x: 10.2, y: 2.2 },
      { x: 10.2, y: 6 },
      { x: 10, y: 6 },
    ]);
    let s = withPositions(plain(), { a2: { x: 25, y: 20 }, b1: { x: 12, y: 2 }, b2: { x: 14.5, y: 2 } });
    s = { ...s, terrain: [wall] };
    s = withOp(s, "b2", { order: "conceal" });
    const att = a1(s);
    const primary = findOperative(s, "b1")!;
    const cand = findOperative(s, "b2")!;
    expect(isVisible(s, att, cand)).toBe(true);
    expect(inCover(s, att, cand, PARAMS)).toBe(true);
    const torrent = mkWeapon({ id: "t", rules: [{ type: "torrent", x: 2 }] });
    expect(isValidTorrentSecondary(s, att, primary, cand, torrent, PARAMS)).toBe(false);
    const seeking = mkWeapon({ id: "ts", rules: [{ type: "torrent", x: 2 }, { type: "seek" }] });
    expect(isValidTorrentSecondary(s, att, primary, cand, seeking, PARAMS)).toBe(true);
    const engaged = withOp(s, "b2", { order: "engage" });
    expect(
      isValidTorrentSecondary(engaged, a1(engaged), findOperative(engaged, "b1")!, findOperative(engaged, "b2")!, torrent, PARAMS),
    ).toBe(true);
  });
});

describe("武器规则纯函数助手", () => {
  const heavy = (only?: ("reposition" | "dash" | "fall_back" | "charge")[]) =>
    mkWeapon({ id: "h", rules: [{ type: "heavy", ...(only ? { only } : {}) }] });

  it("ruleSum / rangeRuleOf / limitedUsesOf / weaponAvailable / pickWeapon", () => {
    const w = mkWeapon({
      id: "w",
      rules: [
        { type: "piercing", x: 1 },
        { type: "piercing", x: 2 },
        { type: "piercing_crits", x: 1 },
        { type: "blast", x: 2 },
        { type: "blast", x: 3 },
        { type: "limited", x: 2 },
      ],
    });
    expect(ruleSum(w, "piercing")).toBe(3);
    expect(ruleSum(w, "piercing_crits")).toBe(1);
    expect(ruleSum(w, "devastating")).toBe(0);
    expect(rangeRuleOf(w, "blast")).toBe(3);
    expect(rangeRuleOf(w, "torrent")).toBeNull();
    expect(limitedUsesOf(w)).toBe(2);

    const op = withOp(plain(), "a1", {
      weapons: [w, mkMelee({ id: "m" })],
      weaponUses: { w: 0 },
    });
    const o = a1(op);
    expect(weaponAvailable(o, w)).toBe(true);
    expect(pickWeapon(o, "ranged")).toBe(w);
    expect(pickWeapon(o, "ranged", "m")).toBeNull();
    expect(pickWeapon(o, "melee")?.id).toBe("m");
    expect(pickWeapon(o, "ranged", "nope")).toBeNull();

    const used = withOp(op, "a1", { weaponUses: { w: 2 } });
    expect(weaponAvailable(a1(used), w)).toBe(false);
    expect(pickWeapon(a1(used), "ranged")).toBeNull();
    expect(pickWeapon(a1(used), "ranged", "w")).toBeNull();
  });

  it("heavyAllowsUse / heavyBlocksMove 覆盖四种移动动作", () => {
    const moveKinds = ["reposition", "dash", "fall_back", "charge"] as const;
    for (const k of moveKinds) expect(isMoveActionKind(k)).toBe(true);
    expect(isMoveActionKind("shoot")).toBe(false);

    const s = plain();
    const base = a1(s);
    const plainHeavy = heavy();
    const reposOnly = heavy(["reposition"]);

    // 没移动：可以用
    expect(heavyAllowsUse(false, base, plainHeavy)).toBe(true);
    // 移动过（任意移动）：plain Heavy 不能用
    for (const k of moveKinds) {
      const op = { ...base, actionsUsed: new Set([k as never]) };
      expect(heavyAllowsUse(false, op, plainHeavy)).toBe(false);
      expect(heavyAllowsUse(false, op, reposOnly)).toBe(k === "reposition");
    }
    // 反制中不做移动判定（反制仅 1 个动作）
    expect(heavyAllowsUse(true, { ...base, actionsUsed: new Set(["dash"]) }, plainHeavy)).toBe(true);

    // 用过 Heavy 之后不能再移动
    const usedPlain = { ...base, weapons: [plainHeavy], weaponsUsed: ["h"] };
    for (const k of moveKinds) expect(heavyBlocksMove(usedPlain, k)).toBe(true);

    const hRepos = heavy(["reposition"]);
    const usedRepos = { ...base, weapons: [hRepos], weaponsUsed: ["h"] };
    expect(heavyBlocksMove(usedRepos, "reposition")).toBe(false);
    expect(heavyBlocksMove(usedRepos, "dash")).toBe(true);
    expect(heavyBlocksMove(usedRepos, "fall_back")).toBe(true);
    expect(heavyBlocksMove(usedRepos, "charge")).toBe(true);

    // 没用过 Heavy 不阻挡
    for (const k of moveKinds) expect(heavyBlocksMove(base, k)).toBe(false);
    // 用的是非 Heavy 武器也不阻挡
    const nonHeavy = { ...base, weapons: [TEST_BOLTGUN], weaponsUsed: [TEST_BOLTGUN.id] };
    for (const k of moveKinds) expect(heavyBlocksMove(nonHeavy, k)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 少量集成辅助：确认 RNG 消耗与状态推进
// ---------------------------------------------------------------------------

describe("stateDiceRoller 与种子一致性", () => {
  it("每次都从 state.rng 顺序取骰并推进 drawn，同种子结果一致", () => {
    const state = cloneState(plain());
    state.rng = { seed: "roller-test", drawn: 0 };
    const roller = stateDiceRoller(state);
    const first = roller(2);
    expect(first).toEqual([d6At("roller-test", 0), d6At("roller-test", 1)]);
    expect(state.rng.drawn).toBe(2);
    const second = roller(1);
    expect(second).toEqual([d6At("roller-test", 2)]);
    expect(state.rng.drawn).toBe(3);

    const copy = cloneState(plain());
    copy.rng = { seed: "roller-test", drawn: 0 };
    expect(stateDiceRoller(copy)(3)).toEqual([...first, ...second]);
    expect(findSeed((seed) => d6At(seed, 0) === 6)).toBeTruthy();
    expect(effectiveApl(a1(plain()))).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Shoot 序列：防御骰、Devastating 距离伤害、Stun、Hot、Blast/Torrent
// ---------------------------------------------------------------------------

describe("Shoot 序列集成（resolveShootSequence / resolveShoot）", () => {
  it("攻击骰→防御骰→分配→伤害，扣除目标伤口", () => {
    const s = plain();
    const w = mkWeapon({ id: "g", atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4 });
    const r = scripted([[3, 3, 3, 1], [1, 1, 1]]);
    const res = resolveShootSequence(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.attack.normals).toBe(3);
    expect(res.attack.criticals).toBe(0);
    expect(res.defence!.rolls).toEqual([1, 1, 1]);
    expect(res.unblocked).toEqual({ normals: 3, criticals: 0 });
    expect(res.damageFromAttackDice).toBe(9);
    expect(res.totalDamageToTarget).toBe(9);
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(5);
    expect(s.casualties).toEqual([]);
  });

  it("掩体直接保留一颗 cover save，少掷一颗防御骰", () => {
    // Stage 66 起遮蔽规则接入：掩体墙须整段位于目标 1″ 内，以免同时触发 Obscured。
    const wall = terrain("wall", "blocking", [
      { x: 18.5, y: 19.4 },
      { x: 18.7, y: 19.4 },
      { x: 18.7, y: 20.6 },
      { x: 18.5, y: 20.6 },
    ]);
    const s = { ...plain(), terrain: [wall] };
    const att = findOperative(s, "a1")!;
    const target = findOperative(s, "b1")!;
    expect(inCover(s, att, target, PARAMS)).toBe(true);

    const w = mkWeapon({ id: "g", atk: 2, hit: 3, dmgNormal: 3, dmgCrit: 4 });
    const r = scripted([[3, 3], [1, 1]]);
    const res = resolveShootSequence(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.inCover).toBe(true);
    expect(res.defence!.coverNormals).toBe(1);
    expect(res.defence!.rolls).toEqual([1, 1]);
    expect(res.defence!.normals).toBe(1);
    expect(res.blocked.normals).toBe(1);
    expect(res.unblocked.normals).toBe(1);
    expect(res.damageFromAttackDice).toBe(3);
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(11);
  });

  it("Devastating x：立即造成伤害（含距离次要目标，排除使用者与目标自身），critical 不丢弃", () => {
    const s = withPositions(plain(), {
      a2: { x: 14.2, y: 2 },
      b1: { x: 12, y: 2 },
      b2: { x: 15.2, y: 2 },
    });
    const w = mkWeapon({
      id: "d",
      atk: 2,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rules: [{ type: "devastating", x: 2, distanceIn: 2 }],
    });
    const r = scripted([[6, 1], [1, 6, 1]]);
    const res = resolveShootSequence(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.devastatingToTarget).toBe(2);
    expect(res.devastatingToOthers).toEqual({ a2: 2, b2: 2 });
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(12);
    expect(findOperative(s, "a2")!.woundsCurrent).toBe(12);
    expect(findOperative(s, "b2")!.woundsCurrent).toBe(12);
    expect(findOperative(s, "a1")!.woundsCurrent).toBe(14);
    // 该 critical 仍可用于后续防御分配（此处被目标的 critical 挡掉）
    expect(res.attack.criticals).toBe(1);
    expect(res.blocked.criticals).toBe(1);
    expect(res.damageFromAttackDice).toBe(0);
    expect(res.totalDamageToTarget).toBe(2);
  });

  it("Devastating 距离只命中可见且距离内的其他干员", () => {
    const s = withPositions(plain(), { a2: { x: 30, y: 2 }, b1: { x: 12, y: 2 }, b2: { x: 17, y: 2 } });
    const w = mkWeapon({
      id: "d",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 1,
      rules: [{ type: "devastating", x: 2, distanceIn: 2 }],
    });
    const r = scripted([[6], [1, 1, 1]]);
    const res = resolveShootSequence(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    // b2 距 b1 基座间隙 = 5 - 2 = 3 > 2，不受距离型 Devastating 影响
    expect(res.devastatingToOthers).toEqual({});
    expect(findOperative(s, "b2")!.woundsCurrent).toBe(14);
    // b1 吃 Devastating 2 + 未被挡掉的 critical 1 = 3
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(11);
  });

  it("Stun：保有 critical 即触发 APL −1（即使被挡掉），持续到下次激活结束", () => {
    const s = plain();
    const w = mkWeapon({
      id: "st",
      atk: 2,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rules: [{ type: "stun" }],
    });
    const r = scripted([[6, 1], [1, 1, 6]]);
    const res = resolveShootSequence(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.stunnedTarget).toBe(true);
    const b1Op = findOperative(s, "b1")!;
    expect(b1Op.statuses.has("stunned")).toBe(true);
    expect(b1Op.stunTurns).toBe(1);
    expect(effectiveApl(b1Op)).toBe(2);
    // 防御 critical 挡掉攻击 critical → 攻击骰伤害 0，但 Stun 仍生效
    expect(res.damageFromAttackDice).toBe(0);
    expect(b1Op.woundsCurrent).toBe(14);
  });

  it("Hot：整次动作只掷一颗，使用当前生效 Hit（Injured +1）；Blast 多目标仍只一次", () => {
    let s = withPositions(plain(), {
      a2: { x: 28, y: 2 },
      b1: { x: 12, y: 2 },
      b2: { x: 14.5, y: 2 },
    });
    s = withOp(s, "a1", { woundsCurrent: 6 }); // Injured：剩余 6 < 14/2 → Hit 3 变 4
    const w = mkWeapon({
      id: "hb",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rules: [{ type: "blast", x: 2 }, { type: "hot" }],
    });
    const r = scripted([[1], [1, 1, 1], [1], [1, 1, 1], [3]]);
    const res = resolveShoot(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.secondary.map((x) => x.targetId)).toEqual(["b2"]);
    expect(res.hot).toEqual({ roll: 3, hitStat: 4, damage: 6 });
    expect(findOperative(s, "a1")).toBeUndefined();
    expect(s.casualties).toEqual(["a1"]);
  });

  it("Blast x：次要目标含友方、无视 Conceal，继承主目标掩体，按状态顺序分别结算", () => {
    const wall = terrain("wall", "blocking", [
      { x: 17.8, y: 18 },
      { x: 18, y: 18 },
      { x: 18, y: 22 },
      { x: 17.8, y: 22 },
    ]);
    let s = withPositions(plain(), {
      a2: { x: 16.3, y: 20 },
      b1: { x: 20, y: 20 },
      b2: { x: 22.5, y: 20 },
    });
    s = { ...s, terrain: [wall] };
    s = withOp(s, "b2", { order: "conceal" });
    const att = a1(s);
    const primary = findOperative(s, "b1")!;
    expect(inCover(s, att, primary, PARAMS)).toBe(true);
    expect(isVisible(s, att, findOperative(s, "a2")!)).toBe(true);
    expect(isVisible(s, att, findOperative(s, "b2")!)).toBe(true);

    const w = mkWeapon({
      id: "bl",
      atk: 1,
      hit: 3,
      dmgNormal: 2,
      dmgCrit: 3,
      rules: [{ type: "blast", x: 2 }, { type: "limited", x: 1 }],
    });
    const r = scripted([[1], [1, 1], [1], [1, 1], [1], [1, 1]]);
    const res = resolveShoot(s, "a1", "b1", w, PARAMS, r.roller);
    r.assertDone();
    expect(res.primary.inCover).toBe(true);
    expect(res.secondary.map((x) => x.targetId)).toEqual(["a2", "b2"]);
    for (const seq of res.secondary) {
      expect(seq.inCover).toBe(true);
      expect(seq.defence!.coverNormals).toBe(1);
      expect(seq.defence!.rolls).toEqual([1, 1]);
    }
  });
});

// ---------------------------------------------------------------------------
// 动作接入：commit、AP、Heavy、Silent、Limited、Stun、确定性
// ---------------------------------------------------------------------------

describe("Shoot 动作接入", () => {
  it("扣 1AP、记录动作与武器使用、不修改旧状态、同种子结果一致", () => {
    const gun = mkWeapon({ id: "g", atk: 1, hit: 4, dmgNormal: 1, dmgCrit: 2 });
    const s = withOp(plain(), "a1", { weapons: [gun] });
    const before = stateHash(s);
    const act = shoot("a1", "b1", PARAMS);
    const a = commit(s, act, ctx);
    const b = commit(s, act, ctx);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(b.ok).toBe(true);
    if (b.ok) expect(a.hash).toBe(b.hash);
    expect(stateHash(s)).toBe(before);
    const op = findOperative(a.state, "a1")!;
    expect(op.aplSpent).toBe(1);
    expect(op.actionsUsed.has("shoot")).toBe(true);
    expect(op.weaponsUsed).toEqual(["g"]);
    expect(op.weaponUses).toEqual({ g: 1 });
    expect(a.step.rngDraws).toBe(4); // 1 颗攻击骰 + 3 颗防御骰
    expect(a.state.rng.drawn).toBe(4);
  });

  it("Limited x：Blast 多目标一次动作只计一次，用尽后武器不可再用", () => {
    let s = withPositions(plain(), {
      a2: { x: 28, y: 2 },
      b1: { x: 12, y: 2 },
      b2: { x: 14.5, y: 2 },
    });
    const w = mkWeapon({
      id: "limblast",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rules: [{ type: "blast", x: 2 }, { type: "limited", x: 1 }],
    });
    s = withOp(s, "a1", { weapons: [w], repeatExceptions: new Set<ActionKind>(["shoot"]) });
    const first = commit(s, shoot("a1", "b1", PARAMS), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const op = findOperative(first.state, "a1")!;
    expect(op.weaponUses.limblast).toBe(1);
    expect(op.weaponsUsed).toContain("limblast");
    const second = commit(first.state, shoot("a1", "b1", PARAMS), ctx);
    expect(second.ok).toBe(false);
  });

  it("Conceal：只有 Silent 远程武器可 Shoot，默认选武器跳过非 Silent 与 Heavy 受限武器", () => {
    const silent = mkWeapon({ id: "silent", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 2, rules: [{ type: "silent" }] });
    const normal = mkWeapon({ id: "normal", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 2 });
    const s = withOp(plain(), "a1", { order: "conceal", weapons: [normal, silent] });
    const r = commit(s, shoot("a1", "b1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(findOperative(r.state, "a1")!.weaponsUsed).toEqual(["silent"]);
    expect(
      commit(s, shoot("a1", "b1", PARAMS, "shoot:forced", { weaponId: "normal" }), ctx).ok,
    ).toBe(false);
    const noSilent = withOp(plain(), "a1", { order: "conceal", weapons: [normal] });
    expect(commit(noSilent, shoot("a1", "b1", PARAMS), ctx).ok).toBe(false);

    // Heavy 武器移动后被跳过，默认改用下一件可用远程武器
    const heavy = mkWeapon({ id: "heavy", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 2, rules: [{ type: "heavy" }] });
    const light = mkWeapon({ id: "light", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 2 });
    const moved = commit(
      withOp(plain(), "a1", { weapons: [heavy, light] }),
      reposition("a1", { x: 5, y: 2 }, PARAMS),
      ctx,
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const auto = commit(moved.state, shoot("a1", "b1", PARAMS), ctx);
    expect(auto.ok).toBe(true);
    if (auto.ok) expect(findOperative(auto.state, "a1")!.weaponsUsed).toEqual(["light"]);
    expect(
      commit(moved.state, shoot("a1", "b1", PARAMS, "shoot:heavy", { weaponId: "heavy" }), ctx).ok,
    ).toBe(false);
  });

  it("Torrent x：次要目标须显式选择且合法；重复/自身/超距/非 Torrent 均拒绝", () => {
    const torrent = mkWeapon({
      id: "t",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rules: [{ type: "torrent", x: 2 }],
    });
    let s = withPositions(plain(), { a2: { x: 28, y: 20 }, b1: { x: 12, y: 2 }, b2: { x: 14.5, y: 2 } });
    s = withOp(s, "a1", { weapons: [torrent] });
    const ok = commit(s, shoot("a1", "b1", PARAMS, "shoot:t", { secondaryTargetIds: ["b2"] }), ctx);
    expect(ok.ok).toBe(true);
    expect(commit(s, shoot("a1", "b1", PARAMS, "s1", { secondaryTargetIds: ["b1"] }), ctx).ok).toBe(false);
    expect(commit(s, shoot("a1", "b1", PARAMS, "s2", { secondaryTargetIds: ["b2", "b2"] }), ctx).ok).toBe(false);
    const far = withPositions(s, { b2: { x: 17, y: 2 } }); // b1→b2 基座间隙 3 > 2
    expect(commit(far, shoot("a1", "b1", PARAMS, "s3", { secondaryTargetIds: ["b2"] }), ctx).ok).toBe(false);
    expect(commit(s, shoot("a1", "b1", PARAMS, "s4", { secondaryTargetIds: ["a2"] }), ctx).ok).toBe(false);
    const plainGun = withOp(s, "a1", { weapons: [TEST_BOLTGUN] });
    expect(commit(plainGun, shoot("a1", "b1", PARAMS, "s5", { secondaryTargetIds: ["b2"] }), ctx).ok).toBe(false);
  });

  it("Heavy：移动后不能用、用过不能移动；Heavy (Reposition only) 只允许 Reposition", () => {
    const heavyPlain = mkWeapon({ id: "hp", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 2, rules: [{ type: "heavy" }] });
    const heavyRepos = mkWeapon({
      id: "hr",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rules: [{ type: "heavy", only: ["reposition"] }],
    });

    const shot = commit(withOp(plain(), "a1", { weapons: [heavyPlain] }), shoot("a1", "b1", PARAMS), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(commit(shot.state, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx).ok).toBe(false);

    const shotR = commit(withOp(plain(), "a1", { weapons: [heavyRepos] }), shoot("a1", "b1", PARAMS), ctx);
    expect(shotR.ok).toBe(true);
    if (!shotR.ok) return;
    expect(commit(shotR.state, dash("a1", { x: 5, y: 2 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(shotR.state, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx).ok).toBe(true);

    const moved = commit(
      withOp(plain(), "a1", { weapons: [heavyRepos] }),
      reposition("a1", { x: 5, y: 2 }, PARAMS),
      ctx,
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(commit(moved.state, shoot("a1", "b1", PARAMS), ctx).ok).toBe(true);

    const dashed = commit(
      withOp(plain(), "a1", { weapons: [heavyRepos] }),
      dash("a1", { x: 5, y: 2 }, PARAMS),
      ctx,
    );
    expect(dashed.ok).toBe(true);
    if (!dashed.ok) return;
    expect(commit(dashed.state, shoot("a1", "b1", PARAMS), ctx).ok).toBe(false);
  });

  it("Hot 自伤使当前激活干员失能时，commit 自动交接回合", () => {
    const hotgun = mkWeapon({ id: "hotgun", atk: 1, hit: 3, rules: [{ type: "hot" }] });
    let s = withOp(plain(), "a1", { weapons: [hotgun], woundsCurrent: 1 });
    s = { ...s, rng: { seed: findSeed((seed) => d6At(seed, 4) < 3), drawn: 0 } };
    const r = commit(s, shoot("a1", "b1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")).toBeUndefined();
    expect(r.state.casualties).toEqual(["a1"]);
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.activeTeam).toBe("beta");
    expect(r.step.rngDraws).toBe(5);
  });
});

describe("Stun 的 APL 期限与激活/反制边界", () => {
  it("被 Stun 的干员本次激活只有 2 AP，激活结束后移除眩晕", () => {
    const base = makeDeployedState();
    const s: GameState = {
      ...base,
      activeTeam: "beta",
      activeOperativeId: "b1",
      operatives: base.operatives.map((o) =>
        o.id === "b1"
          ? {
              ...o,
              order: "engage" as const,
              activationStarted: true,
              statuses: new Set(["stunned"]),
              stunTurns: 1,
            }
          : o,
      ),
    };
    expect(effectiveApl(findOperative(s, "b1")!)).toBe(2);
    const move = commit(s, reposition("b1", { x: 21, y: 20 }, PARAMS), ctx);
    expect(move.ok).toBe(true);
    if (!move.ok) return;
    const shot = commit(move.state, shoot("b1", "a1", PARAMS), ctx);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(findOperative(shot.state, "b1")!.aplSpent).toBe(2);
    // APL 2 已花完：第三个 1AP 动作非法
    expect(commit(shot.state, dash("b1", { x: 21, y: 19 }, PARAMS), ctx).ok).toBe(false);
    const ended = commit(shot.state, endActivation("b1"), ctx);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    const b1Op = findOperative(ended.state, "b1")!;
    expect(b1Op.statuses.has("stunned")).toBe(false);
    expect(b1Op.stunTurns).toBe(0);
    expect(effectiveApl(b1Op)).toBe(3);
  });

  it("在目标自己的激活中被 Stun：本次与下次激活都受影响（stunTurns = 2）", () => {
    const active = plain(); // a1 当前激活中且 ready
    const activeOp = findOperative(active, "a1")!;
    expect(applyStun(active, "a1")).toBe(true);
    expect(activeOp.statuses.has("stunned")).toBe(true);
    expect(activeOp.stunTurns).toBe(2);
    expireStunOnActivationEnd(activeOp);
    expect(activeOp.statuses.has("stunned")).toBe(true);
    expect(activeOp.stunTurns).toBe(1);
    expect(effectiveApl(activeOp)).toBe(2);
    expireStunOnActivationEnd(activeOp);
    expect(activeOp.statuses.has("stunned")).toBe(false);
    expect(activeOp.stunTurns).toBe(0);
    expect(effectiveApl(activeOp)).toBe(3);

    const other = plain();
    const target = findOperative(other, "b1")!;
    expect(applyStun(other, "b1")).toBe(true);
    expect(target.stunTurns).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Fight 结算
// ---------------------------------------------------------------------------

describe("Fight 结算（resolveFight）与近战动作", () => {
  const closeState = (): GameState => withPositions(plain(), { b1: { x: 6, y: 2 } });

  it("从攻击方交替 Strike/Block；一方失能立即结束并移除", () => {
    const s = closeState();
    const r = scripted([[3, 3, 6, 6, 1], [3, 3, 3, 1, 1]]);
    const res = resolveFight(s, "a1", "b1", TEST_CHAINSWORD, TEST_CHAINSWORD, PARAMS, r.roller);
    r.assertDone();
    expect(res.attackerAttack).toMatchObject({ normals: 2, criticals: 2, fails: 1 });
    expect(res.defenderAttack).toMatchObject({ normals: 3, criticals: 0, fails: 2 });
    expect(res.log).toEqual([
      { actor: "attacker", action: "strike", die: "critical", damage: 5 },
      { actor: "defender", action: "strike", die: "normal", damage: 4 },
      { actor: "attacker", action: "strike", die: "critical", damage: 5 },
      { actor: "defender", action: "block", die: "normal", blocked: "normal" },
      { actor: "attacker", action: "strike", die: "normal", damage: 4 },
    ]);
    expect(res.damageToAttacker).toBe(4);
    expect(res.damageToDefender).toBe(14);
    expect(res.incapacitated).toEqual([{ id: "b1", team: "beta" }]);
    expect(findOperative(s, "b1")).toBeUndefined();
    expect(s.casualties).toEqual(["b1"]);
    expect(findOperative(s, "a1")!.woundsCurrent).toBe(10);
  });

  it("Brutal：对方只能用 critical 格挡，normal 不能挡 normal", () => {
    const s = withPositions(plain(), { b1: { x: 6, y: 2 } });
    const brutal = mkMelee({
      id: "brutal",
      atk: 3,
      hit: 3,
      dmgNormal: 5,
      dmgCrit: 5,
      rules: [{ type: "brutal" }],
    });
    const weak = mkMelee({ id: "weak", atk: 3, hit: 3, dmgNormal: 1, dmgCrit: 1 });
    const target = findOperative(s, "b1")!;
    target.woundsCurrent = 9; // 未 Injured（9 ≥ 7）
    const r = scripted([[6, 3, 3], [3, 3, 3]]);
    const res = resolveFight(s, "a1", "b1", brutal, weak, PARAMS, r.roller);
    r.assertDone();
    expect(res.log.some((e) => e.action === "block")).toBe(false);
    expect(res.log).toEqual([
      { actor: "attacker", action: "strike", die: "critical", damage: 5 },
      { actor: "defender", action: "strike", die: "normal", damage: 1 },
      { actor: "attacker", action: "strike", die: "normal", damage: 5 },
    ]);
    expect(res.damageToAttacker).toBe(1);
    expect(res.damageToDefender).toBe(10);
    expect(res.incapacitated.map((x) => x.id)).toEqual(["b1"]);
  });

  it("Shock：每方第一次 critical Strike 额外弃掉对方一颗未处理 normal（没有才弃 critical）", () => {
    const s = closeState();
    const shock = mkMelee({
      id: "shock",
      atk: 2,
      hit: 3,
      dmgNormal: 2,
      dmgCrit: 3,
      rules: [{ type: "shock" }],
    });
    const r = scripted([[6, 3], [3, 3, 6, 1, 1]]);
    const res = resolveFight(s, "a1", "b1", shock, TEST_CHAINSWORD, PARAMS, r.roller);
    r.assertDone();
    expect(res.log).toEqual([
      { actor: "attacker", action: "strike", die: "critical", damage: 3, shockDiscard: "normal" },
      { actor: "defender", action: "strike", die: "critical", damage: 5 },
      { actor: "attacker", action: "strike", die: "normal", damage: 2 },
      { actor: "defender", action: "strike", die: "normal", damage: 4 },
    ]);
    // B 原本有 2N+1C，被 Shock 弃 1N 后只打出 1C+1N：5+4=9（否则 13）
    expect(res.damageToAttacker).toBe(9);
    expect(res.damageToDefender).toBe(5);
    expect(findOperative(s, "a1")!.woundsCurrent).toBe(5);
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(9);
  });

  it("Fight 中 Devastating 与 Stun 同样生效", () => {
    const s = closeState();
    const weapon = mkMelee({
      id: "dvs",
      atk: 2,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 1,
      rules: [{ type: "stun" }, { type: "devastating", x: 3 }],
    });
    const weak = mkMelee({ id: "weak", atk: 2, hit: 3, dmgNormal: 1, dmgCrit: 1 });
    const r = scripted([[6, 1], [1, 1]]);
    const res = resolveFight(s, "a1", "b1", weapon, weak, PARAMS, r.roller);
    r.assertDone();
    expect(res.devastatingToDefender).toBe(3);
    expect(res.stunnedDefender).toBe(true);
    expect(res.damageToDefender).toBe(4);
    expect(findOperative(s, "b1")!.woundsCurrent).toBe(10);
    expect(findOperative(s, "b1")!.statuses.has("stunned")).toBe(true);
    expect(findOperative(s, "a1")!.woundsCurrent).toBe(14);
  });

  it("Fight 动作：扣 1AP、双方武器使用计数；攻击方不写入防守方 weaponsUsed；同种子一致", () => {
    const blade = mkMelee({ id: "blade", atk: 1, hit: 3, dmgNormal: 1, dmgCrit: 1 });
    let s = closeState();
    s = withOp(s, "a1", { weapons: [blade] });
    s = withOp(s, "b1", { weapons: [blade] });
    const before = stateHash(s);
    const act = fight("a1", "b1", PARAMS);
    const x = commit(s, act, ctx);
    const y = commit(s, act, ctx);
    expect(x.ok).toBe(true);
    if (!x.ok) return;
    expect(y.ok).toBe(true);
    if (y.ok) expect(x.hash).toBe(y.hash);
    expect(stateHash(s)).toBe(before);
    const att = findOperative(x.state, "a1")!;
    const def = findOperative(x.state, "b1")!;
    expect(att.aplSpent).toBe(1);
    expect(att.actionsUsed.has("fight")).toBe(true);
    expect(att.weaponUses.blade).toBe(1);
    expect(def.weaponUses.blade).toBe(1);
    expect(att.weaponsUsed).toContain("blade");
    expect(def.weaponsUsed).toEqual([]);
    expect(x.step.rngDraws).toBe(2);
  });

  it("当前激活中的攻击方在 Fight 中失能时，commit 自动交接回合", () => {
    const weak = mkMelee({ id: "miss", atk: 1, hit: 6, dmgNormal: 1, dmgCrit: 1 });
    const killer = mkMelee({ id: "k", atk: 1, hit: 2, dmgNormal: 1, dmgCrit: 1 });
    let s = closeState();
    s = withOp(s, "a1", { weapons: [weak], woundsCurrent: 1 });
    s = withOp(s, "b1", { weapons: [killer] });
    s = { ...s, rng: { seed: findSeed((seed) => d6At(seed, 0) !== 6 && d6At(seed, 1) >= 2), drawn: 0 } };
    const r = commit(s, fight("a1", "b1", PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")).toBeUndefined();
    expect(r.state.casualties).toEqual(["a1"]);
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.activeTeam).toBe("beta");
    expect(r.step.rngDraws).toBe(2);
  });
});
