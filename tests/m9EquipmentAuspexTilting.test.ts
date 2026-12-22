import { describe, expect, it } from "vitest";
import { AUSPEX_RANGE_IN } from "../src/engine/equipment";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import {
  declineTiltingShields,
  endActivation,
  fight,
  passCommandReroll,
  shoot,
  useTiltingShields,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import {
  attackResultFromPool,
  rollAttackDiceWithPool,
  resolveShoot,
  resolveShootSequence,
} from "../src/engine/combat";
import { commit, enterTurningPoint, findOperative, isObscured } from "../src/engine/engine";
import { d6At } from "../src/engine/rng";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { ActionKind, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { legalActionsFor } from "../src/ui/engineBridge";
import { describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, terrain, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 66 补齐：Obscured（[LR] p.2–3）+ AUSPEX / TILTING SHIELDS（[AOD] p.8, p.10）。
 * - Obscured：目标被 intervening heavy terrain（>1″ from both）遮蔽时，弃 1 个成功，
 *   全部 critical 按 normal 保留且不能改为 critical；Blast 次要目标沿用主目标结论。
 * - AUSPEX：Shoot 选目标时使用（每 TP 一次），至本次激活/反制结束，该干员 8″ 内敌方不能被遮蔽。
 * - TILTING SHIELDS：Fight 对手掷初始攻击骰后、重掷前响应（每 TP 一次），
 *   该对手本序列攻击骰结果 <6 不能保留为 critical（Lethal / Rending / Severe 停用）。
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

/** a1(4,10) → b1(10,10) 之间、距双方基座均 >1″ 的竖直墙：目标被遮蔽。 */
const FAR_WALL = terrain("far_wall", "heavy", [
  { x: 7, y: 7 },
  { x: 7.4, y: 7 },
  { x: 7.4, y: 13 },
  { x: 7, y: 13 },
]);

/** 贴着目标基座（<1″，且整段都在 1″ 内）的墙：不造成遮蔽（1″ 例外）。 */
const NEAR_TARGET_WALL = terrain("near_target_wall", "heavy", [
  { x: 8.6, y: 9.4 },
  { x: 8.8, y: 9.4 },
  { x: 8.8, y: 10.6 },
  { x: 8.6, y: 10.6 },
]);

/** 贴着攻击方基座（<1″）的墙：不造成遮蔽（1″ 例外对双方生效）。 */
const NEAR_ATTACKER_WALL = terrain("near_attacker_wall", "heavy", [
  { x: 5.2, y: 9.4 },
  { x: 5.4, y: 9.4 },
  { x: 5.4, y: 10.6 },
  { x: 5.2, y: 10.6 },
]);

const BLADE: Weapon = {
  id: "blade",
  name: "Blade",
  kind: "melee",
  atk: 3,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

const LETHAL_BLADE: Weapon = {
  ...BLADE,
  id: "lethal_blade",
  name: "Lethal blade",
  rules: [{ type: "lethal", x: 5 }],
};

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call];
    call += 1;
    if (!batch || batch.length !== count) {
      throw new Error(`预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`);
    }
    return batch;
  };
}

/** 遮蔽/AUSPEX 场景：a1(4,10) AOD 持 boltgun；b1(10,10) 在 8″ 内；b2(20,10) 在 8″ 外。 */
function obscuredScene(equipment?: { alpha: string[]; beta: string[] }, terrainFeatures = [FAR_WALL]): GameState {
  const base = makeDeployedState({
    cp: { alpha: 0, beta: 0 },
    terrain: terrainFeatures,
    ...(equipment ? { equipment } : {}),
    rng: { seed: "stage66-obscured", drawn: 0 },
  });
  return patchOps(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      weapons: [TEST_BOLTGUN],
      position: { x: 4, y: 10 },
      woundsCurrent: 20,
      woundsMax: 20,
    },
    b1: {
      keywords: [...LEG_KEYWORDS],
      position: { x: 10, y: 10 },
      woundsCurrent: 20,
      woundsMax: 20,
      order: "engage",
    },
    b2: {
      keywords: [...LEG_KEYWORDS],
      position: { x: 20, y: 10 },
      woundsCurrent: 20,
      woundsMax: 20,
      order: "engage",
    },
  });
}

function findSeed(pred: (seed: string) => boolean, base = "stage66-tilting"): string {
  for (let i = 0; i < 300_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

function fightScene(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 0, beta: 0 },
    rng: { seed: "stage66-tilting-base", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      weapons: [BLADE],
      position: { x: 4, y: 2 },
      woundsCurrent: 40,
      woundsMax: 40,
      ...(patches.a1 ?? {}),
    },
    b1: {
      keywords: [...LEG_KEYWORDS],
      weapons: [LETHAL_BLADE],
      position: { x: 6, y: 2 },
      woundsCurrent: 40,
      woundsMax: 40,
      ...(patches.b1 ?? {}),
    },
    ...Object.fromEntries(Object.entries(patches).filter(([id]) => !["a1", "b1"].includes(id))),
  });
}

describe("Stage 66 Obscured（[LR] p.2–3）", () => {
  it("intervening heavy terrain 距双方 >1″ → 目标被遮蔽；弃 1 成功、critical 全部按 normal 保留", () => {
    const state = obscuredScene();
    const a1 = findOperative(state, "a1")!;
    const b1 = findOperative(state, "b1")!;
    expect(isObscured(state, a1, b1, PARAMS)).toBe(true);

    const res = resolveShootSequence(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 4, 6, 1], [1, 1]),
    );
    expect(res.obscured).toBe(true);
    expect(res.obscured && res.attack.obscured).toBe(true);
    // 原 3 normal（3/4/6→6 降为 normal）共 3 成功 → 弃 1 → 2 normal、0 critical
    expect(res.attack.normals).toBe(2);
    expect(res.attack.criticals).toBe(0);
    expect(res.attack.fails).toBe(1);
    expect(res.attack.rendingCrits).toBe(0);
    expect(res.attack.severeCrits).toBe(0);
    // 重地形墙同时让目标有 1 枚 cover save（挡掉 1 个 normal）
    expect(res.defence!.coverNormals).toBe(1);
    expect(res.unblocked).toEqual({ normals: 1, criticals: 0 });
    expect(res.damageFromAttackDice).toBe(3);

    // 同一掷骰、无遮蔽：normal 2 + critical 1
    const clear = resolveShootSequence(
      { ...state, terrain: [] },
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 4, 6, 1], [1, 1, 1]),
    );
    expect(clear.obscured).toBeUndefined();
    expect(clear.attack).toMatchObject({ normals: 2, criticals: 1, fails: 1 });
  });

  it("1″ 例外对双方生效：墙整段在目标或攻击方 1″ 内 → 不遮蔽", () => {
    const nearTarget = obscuredScene(undefined, [NEAR_TARGET_WALL]);
    expect(
      isObscured(nearTarget, findOperative(nearTarget, "a1")!, findOperative(nearTarget, "b1")!, PARAMS),
    ).toBe(false);
    const nearAttacker = obscuredScene(undefined, [NEAR_ATTACKER_WALL]);
    expect(
      isObscured(nearAttacker, findOperative(nearAttacker, "a1")!, findOperative(nearAttacker, "b1")!, PARAMS),
    ).toBe(false);
    // 参数由 RuleParams 提供（不是几何常量）
    const widened = { ...PARAMS, obscuredExemptIn: 2.5 };
    const far = obscuredScene();
    expect(isObscured(far, findOperative(far, "a1")!, findOperative(far, "b1")!, widened)).toBe(false);
  });

  it("RollWindowAttackPool：Obscured 停用 Lethal/Rending/Severe/Punishing 并弃 1 成功", () => {
    const state = obscuredScene();
    const op = findOperative(state, "a1")!;
    const weapon: Weapon = {
      id: "combo",
      name: "Combo",
      kind: "ranged",
      atk: 4,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rangeIn: null,
      rules: [
        { type: "lethal", x: 5 },
        { type: "rending" },
        { type: "severe" },
        { type: "punishing" },
      ],
    };
    const bundle = rollAttackDiceWithPool(op, weapon, PARAMS, () => [6, 5, 3, 1], 0, 0, state, {
      obscured: true,
    });
    expect(bundle.pool.obscured).toBe(true);
    expect(bundle.attack.obscured).toBe(true);
    // 6/5/3 原本都是成功（6→normal、5→normal（Lethal 停用）、3→normal），弃 1 → 2 normal
    expect(bundle.attack.normals).toBe(2);
    expect(bundle.attack.criticals).toBe(0);
    expect(bundle.attack.fails).toBe(1);
    expect(bundle.attack.rendingCrits).toBe(0);
    expect(bundle.attack.severeCrits).toBe(0);
    expect(bundle.attack.punishingNormals).toBe(0);
    expect(attackResultFromPool(op, weapon, bundle.pool)).toEqual(bundle.attack);
  });

  it("Blast 次要目标沿用主目标 Obscured 结论（即使次要目标自身不被遮蔽）", () => {
    const state = patchOps(obscuredScene(), {
      b2: {
        keywords: [...LEG_KEYWORDS],
        position: { x: 8.5, y: 10 },
        woundsCurrent: 20,
        woundsMax: 20,
        order: "engage",
      },
    });
    const a1 = findOperative(state, "a1")!;
    const primary = findOperative(state, "b1")!;
    const secondary = findOperative(state, "b2")!;
    expect(isObscured(state, a1, primary, PARAMS)).toBe(true);
    expect(isObscured(state, a1, secondary, PARAMS)).toBe(false);

    const weapon: Weapon = {
      id: "blast_gun",
      name: "Blast gun",
      kind: "ranged",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rangeIn: null,
      rules: [{ type: "blast", x: 2 }],
    };
    const res = resolveShoot(
      state,
      "a1",
      "b1",
      weapon,
      PARAMS,
      scripted([3], [1, 1], [3], [1, 1]),
    );
    expect(res.primary.obscured).toBe(true);
    expect(res.primary.attack.normals).toBe(0);
    expect(res.secondary).toHaveLength(1);
    expect(res.secondary[0]!.obscured).toBe(true);
    expect(res.secondary[0]!.attack.normals).toBe(0);
    expect(findOperative(state, "b2")!.woundsCurrent).toBe(20);
  });
});

describe("Stage 66 AUSPEX（[AOD] p.8）", () => {
  it("Shoot 选目标时使用：8″ 内敌人不再被遮蔽、写使用记录与持续效果；8″ 外仍被遮蔽", () => {
    expect(AUSPEX_RANGE_IN).toBe(8);
    const state = obscuredScene({ alpha: ["auspex"], beta: [] });
    const a1 = findOperative(state, "a1")!;
    const b1 = findOperative(state, "b1")!;
    const b2 = findOperative(state, "b2")!;
    expect(isObscured(state, a1, b1, PARAMS)).toBe(true);

    const candidates = legalActionsFor(state, PARAMS).filter(
      (a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.auspex === true && a.spec.targetId === "b1",
    );
    expect(candidates).toHaveLength(1);
    const action = candidates[0]!;
    expect(describeAction(action, state, PARAMS)).toContain("AUSPEX");

    const res = commit(state, action, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.auspexEffect).toEqual({ team: "alpha", operativeId: "a1" });
    expect(res.state.equipmentUsedThisTp).toEqual({ alpha: ["auspex"], beta: [] });
    const a1After = findOperative(res.state, "a1")!;
    expect(isObscured(res.state, a1After, findOperative(res.state, "b1")!, PARAMS)).toBe(false);
    // b2 距 a1 基座 > 8″：不在 AUSPEX 保护内
    expect(isObscured(res.state, a1After, findOperative(res.state, "b2")!, PARAMS)).toBe(true);

    // 本次激活中同阵营本 TP 已用：不再生成 AUSPEX 变体 / 也不能直接提交
    const again = legalActionsFor(res.state, PARAMS).filter(
      (a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.auspex === true,
    );
    expect(again).toHaveLength(0);
    const illegal = commit(
      res.state,
      shoot("a1", "b1", PARAMS, "test:auspex-again", { weaponId: "boltgun", auspex: true }),
      ctx,
    );
    expect(illegal.ok).toBe(false);

    // 激活结束 → 持续效果清除
    const ended = commit(res.state, endActivation("a1"), ctx);
    expect(ended.ok).toBe(true);
    if (ended.ok) expect("auspexEffect" in ended.state).toBe(false);

    // 新 TP：使用记录清除，可再次使用
    const nextTp = structuredClone(res.state);
    enterTurningPoint(nextTp, 2);
    expect("equipmentUsedThisTp" in nextTp).toBe(false);
    expect("auspexEffect" in nextTp).toBe(false);
  });

  it("纯结算口径：AUSPEX 生效时目标不被遮蔽，critical 与全部成功保留；未生效时按 Obscured 弃 1", () => {
    const plain = obscuredScene({ alpha: ["auspex"], beta: [] });
    const withEffect: GameState = {
      ...plain,
      auspexEffect: { team: "alpha", operativeId: "a1" },
    };
    const roller = () => scripted([3, 4, 6, 1], [1, 1]);
    const obscured = resolveShootSequence(plain, "a1", "b1", TEST_BOLTGUN, PARAMS, roller());
    const protectedRes = resolveShootSequence(withEffect, "a1", "b1", TEST_BOLTGUN, PARAMS, roller());
    expect(obscured.obscured).toBe(true);
    expect(obscured.attack).toMatchObject({ normals: 2, criticals: 0 });
    expect(protectedRes.obscured).toBeUndefined();
    expect(protectedRes.attack).toMatchObject({ normals: 2, criticals: 1, fails: 1 });
    // 重地形墙提供的 cover save 挡掉 1 个 normal；AUSPEX 保住 critical 与另一个 normal
    expect(protectedRes.unblocked).toEqual({ normals: 1, criticals: 1 });
  });

  it("触发条件：未装备 / 非 ANGEL OF DEATH / 非当前激活干员均拒绝 AUSPEX 变体", () => {
    const noEq = obscuredScene();
    expect(
      legalActionsFor(noEq, PARAMS).some(
        (a) => a.kind === "shoot" && a.spec?.kind === "shoot" && a.spec.auspex === true,
      ),
    ).toBe(false);
    expect(
      commit(noEq, shoot("a1", "b1", PARAMS, "no-eq", { weaponId: "boltgun", auspex: true }), ctx).ok,
    ).toBe(false);

    const notAod = patchOps(obscuredScene({ alpha: ["auspex"], beta: [] }), {
      a1: { keywords: [...LEG_KEYWORDS] },
    });
    expect(
      commit(notAod, shoot("a1", "b1", PARAMS, "not-aod", { weaponId: "boltgun", auspex: true }), ctx).ok,
    ).toBe(false);

    const inactive = patchOps(obscuredScene({ alpha: ["auspex"], beta: [] }), {
      a2: { keywords: [...AOD_KEYWORDS], weapons: [TEST_BOLTGUN], deployed: true, position: { x: 12, y: 2 } },
    });
    expect(
      commit(inactive, shoot("a2", "b1", PARAMS, "not-active", { weaponId: "boltgun", auspex: true }), ctx).ok,
    ).toBe(false);
  });

  it("ActionSpec 校验与重建：auspex 只能缺省或为 true，并可逐字段重建", () => {
    const action = shoot("a1", "b1", PARAMS, "spec:auspex", { weaponId: "boltgun", auspex: true });
    const checked = checkActionSpec(action.spec);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.spec.kind === "shoot" && checked.spec.auspex).toBe(true);
    const rebuilt = actionFromSpec(action.spec, PARAMS);
    expect(rebuilt.kind).toBe("shoot");
    expect(rebuilt.spec).toEqual(action.spec);

    expect(checkActionSpec({ ...action.spec, auspex: "yes" }).ok).toBe(false);
  });
});

describe("Stage 66 TILTING SHIELDS（[AOD] p.8, p.10）", () => {
  it("纯骰池口径：<6 不能保留为 critical（Lethal / Rending / Severe 停用；6 与 Punishing 照常）", () => {
    const state = fightScene();
    const op = findOperative(state, "a1")!;
    const lethalWeapon: Weapon = { ...BLADE, atk: 2, rules: [{ type: "lethal", x: 5 }] };
    const plainLethal = rollAttackDiceWithPool(op, lethalWeapon, PARAMS, () => [5, 5]);
    expect(plainLethal.attack).toMatchObject({ normals: 0, criticals: 2 });
    const blockedLethal = rollAttackDiceWithPool(op, lethalWeapon, PARAMS, () => [5, 5], 0, 0, state, {
      noCritConversion: true,
    });
    expect(blockedLethal.pool.noCritConversion).toBe(true);
    expect(blockedLethal.attack).toMatchObject({ normals: 2, criticals: 0 });

    const rendingWeapon: Weapon = { ...BLADE, atk: 2, rules: [{ type: "rending" }] };
    const plainRending = rollAttackDiceWithPool(op, rendingWeapon, PARAMS, () => [6, 4]);
    expect(plainRending.attack).toMatchObject({ normals: 0, criticals: 2, rendingCrits: 1 });
    const blockedRending = rollAttackDiceWithPool(op, rendingWeapon, PARAMS, () => [6, 4], 0, 0, state, {
      noCritConversion: true,
    });
    expect(blockedRending.attack).toMatchObject({
      normals: 1,
      criticals: 1,
      rendingCrits: 0,
    });

    const severeWeapon: Weapon = { ...BLADE, atk: 2, rules: [{ type: "severe" }] };
    const plainSevere = rollAttackDiceWithPool(op, severeWeapon, PARAMS, () => [3, 3]);
    expect(plainSevere.attack).toMatchObject({ normals: 1, criticals: 1, severeCrits: 1 });
    const blockedSevere = rollAttackDiceWithPool(op, severeWeapon, PARAMS, () => [3, 3], 0, 0, state, {
      noCritConversion: true,
    });
    expect(blockedSevere.attack).toMatchObject({ normals: 2, criticals: 0, severeCrits: 0 });

    const punishingWeapon: Weapon = { ...BLADE, atk: 2, rules: [{ type: "punishing" }] };
    const punished = rollAttackDiceWithPool(op, punishingWeapon, PARAMS, () => [6, 1], 0, 0, state, {
      noCritConversion: true,
    });
    expect(punished.attack).toMatchObject({
      normals: 1,
      criticals: 1,
      punishingNormals: 1,
    });
  });

  it("AOD 攻击方 fighting：对手掷初始攻击骰后暂停（重掷前）；使用后对手 5+ Lethal 变 normal、每 TP 一次", () => {
    const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
    const initial = fightScene(
      {
        equipment: { alpha: ["tilting_shields"], beta: [] },
        rng: { seed, drawn: 0 },
      },
    );
    const fightAction = fight("a1", "b1", PARAMS, "stage66:fight");
    const first = commit(initial, fightAction, ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const window = first.state.pendingTiltingShields;
    expect(window).toBeDefined();
    expect(window!.turn).toBe("alpha");
    expect(window!.eligibleTeams).toEqual(["alpha"]);
    expect(window!.attackerInitial).toHaveLength(3);
    expect(window!.defenderInitial).toEqual([5, 5, 1]);
    expect(first.state.pendingRollWindow).toBeUndefined();
    expect("equipmentUsedThisTp" in first.state).toBe(false);

    // 窗口期间只能使用或放弃 TILTING SHIELDS
    const duringKinds = [...new Set(legalActionsFor(first.state, PARAMS).map((a) => a.kind))].sort();
    expect(duringKinds).toEqual(["decline_tilting_shields", "use_tilting_shields"]);
    const useAction = legalActionsFor(first.state, PARAMS).find(
      (a) => a.kind === "use_tilting_shields",
    )!;
    const declineAction = legalActionsFor(first.state, PARAMS).find(
      (a) => a.kind === "decline_tilting_shields",
    )!;
    expect(describeAction(useAction, first.state, PARAMS)).toContain("TILTING SHIELDS");
    expect(describeAction(declineAction, first.state, PARAMS)).toContain("放弃 TILTING SHIELDS");

    // 窗口未关闭前其它动作被闸门挡下
    expect(commit(first.state, endActivation("a1"), ctx).ok).toBe(false);

    const used = commit(first.state, useAction, ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.pendingTiltingShields).toBeUndefined();
    expect(used.state.equipmentUsedThisTp).toEqual({ alpha: ["tilting_shields"], beta: [] });

    // 对照：同一随机数下，对手武器不带 Lethal 的普通 Fight 结果应与「使用 TILTING SHIELDS」一致
    const plainInitial = fightScene(
      { rng: { seed, drawn: 0 } },
      { b1: { weapons: [BLADE] } },
    );
    const plain = commit(plainInitial, fight("a1", "b1", PARAMS, "stage66:fight-plain"), ctx);
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    expect(plain.state.pendingTiltingShields).toBeUndefined();
    expect(findOperative(used.state, "a1")!.woundsCurrent).toBe(
      findOperative(plain.state, "a1")!.woundsCurrent,
    );
    expect(findOperative(used.state, "b1")!.woundsCurrent).toBe(
      findOperative(plain.state, "b1")!.woundsCurrent,
    );

    // 未使用（放弃）：Lethal 5+ 保留 2 个 critical，AOD 方承受更多伤害
    const declined = commit(first.state, declineAction, ctx);
    expect(declined.ok).toBe(true);
    if (!declined.ok) return;
    expect("equipmentUsedThisTp" in declined.state).toBe(false);
    expect(findOperative(declined.state, "a1")!.woundsCurrent).toBeLessThan(
      findOperative(used.state, "a1")!.woundsCurrent,
    );
  });

  it("AOD 防守方 retaliating：对手（攻击方）的 Lethal 被封锁；窗口归 AOD 防守方阵营", () => {
    const seed = findSeed((s) => d6At(s, 0) === 5 && d6At(s, 1) === 5 && d6At(s, 2) === 1);
    const initial = fightScene(
      {
        equipment: { alpha: [], beta: ["tilting_shields"] },
        rng: { seed, drawn: 0 },
      },
      {
        a1: { keywords: [...LEG_KEYWORDS], weapons: [LETHAL_BLADE] },
        b1: { keywords: [...AOD_KEYWORDS], weapons: [BLADE] },
      },
    );
    const first = commit(initial, fight("a1", "b1", PARAMS, "stage66:fight-retaliate"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.pendingTiltingShields).toBeDefined();
    expect(first.state.pendingTiltingShields!.turn).toBe("beta");
    expect(first.state.pendingTiltingShields!.eligibleTeams).toEqual(["beta"]);
    expect(first.state.pendingTiltingShields!.attackerInitial).toEqual([5, 5, 1]);

    const useAction = legalActionsFor(first.state, PARAMS).find(
      (a) => a.kind === "use_tilting_shields",
    )!;
    const used = commit(first.state, useAction, ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.equipmentUsedThisTp).toEqual({ alpha: [], beta: ["tilting_shields"] });

    const plainInitial = fightScene(
      { rng: { seed, drawn: 0 } },
      {
        a1: { keywords: [...LEG_KEYWORDS], weapons: [BLADE] },
        b1: { keywords: [...AOD_KEYWORDS], weapons: [BLADE] },
      },
    );
    const plain = commit(plainInitial, fight("a1", "b1", PARAMS, "stage66:fight-retaliate-plain"), ctx);
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    expect(findOperative(used.state, "a1")!.woundsCurrent).toBe(
      findOperative(plain.state, "a1")!.woundsCurrent,
    );
    expect(findOperative(used.state, "b1")!.woundsCurrent).toBe(
      findOperative(plain.state, "b1")!.woundsCurrent,
    );
  });

  it("使用后如可 Command Re-roll：进入掷骰窗口，对手骰池带 noCritConversion 且重掷仍不产生 <6 critical", () => {
    const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
    const initial = fightScene({
      cp: { alpha: 2, beta: 2 },
      equipment: { alpha: ["tilting_shields"], beta: [] },
      rng: { seed, drawn: 0 },
    });
    const first = commit(initial, fight("a1", "b1", PARAMS, "stage66:fight-cr"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const useAction = legalActionsFor(first.state, PARAMS).find(
      (a) => a.kind === "use_tilting_shields",
    )!;
    const used = commit(first.state, useAction, ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    const rollWindow = used.state.pendingRollWindow;
    expect(rollWindow?.kind).toBe("fight_attack");
    if (rollWindow?.kind === "fight_attack") {
      expect(rollWindow.defenderPool.noCritConversion).toBe(true);
      expect(rollWindow.attackerPool.noCritConversion).toBeUndefined();
    }
    // 顺序放弃掷骰窗口直至关闭
    let state = used.state;
    let passes = 0;
    while (state.pendingRollWindow !== undefined) {
      const turn = state.pendingRollWindow.turn;
      const res = commit(state, { ...passOf(turn, passes) }, ctx);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      passes += 1;
      expect(passes).toBeLessThan(10);
    }
    expect(state.pendingRollWindow).toBeUndefined();
  });

  it("每 TP 一次与下一 TP 重置；未装备 / 非 AOD / 不能 retaliate 不打开窗口", () => {
    const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
    const withEq = fightScene({
      equipment: { alpha: ["tilting_shields"], beta: [] },
      rng: { seed, drawn: 0 },
    });
    const first = commit(withEq, fight("a1", "b1", PARAMS, "stage66:fight-once"), ctx);
    if (!first.ok || !first.state.pendingTiltingShields) throw new Error("应停在 TILTING SHIELDS 窗口");
    const useAction = legalActionsFor(first.state, PARAMS).find((a) => a.kind === "use_tilting_shields")!;
    const used = commit(first.state, useAction, ctx);
    if (!used.ok) throw new Error(used.detail);
    // 同 TP 再打一次（重置激活/移动使双方再次可战）：装备记录仍在，不再开窗
    const again = structuredClone(used.state);
    again.operatives = again.operatives.map((o) => ({ ...o, position: o.id === "b1" ? { x: 6, y: 2 } : o.position }));
    again.activeOperativeId = "a1";
    again.activeTeam = "alpha";
    again.counteracting = false;
    again.operatives = again.operatives.map((o) =>
      o.id === "a1"
        ? { ...o, order: "engage", activationStarted: true, activationState: "ready", actionsUsed: new Set<ActionKind>() as Set<ActionKind>, aplSpent: 0 }
        : o,
    );
    const second = commit(again, fight("a1", "b1", PARAMS, "stage66:fight-second"), ctx);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.state.pendingTiltingShields).toBeUndefined();
    // 新 TP 重置使用记录
    const nextTp = structuredClone(withEq);
    enterTurningPoint(nextTp, 2);
    expect("equipmentUsedThisTp" in nextTp).toBe(false);

    // 未装备：直接结算
    const noEq = fightScene({ rng: { seed, drawn: 0 } });
    const noEqRes = commit(noEq, fight("a1", "b1", PARAMS, "stage66:fight-noeq"), ctx);
    expect(noEqRes.ok).toBe(true);
    if (noEqRes.ok) expect(noEqRes.state.pendingTiltingShields).toBeUndefined();

    // 非 AOD：不打开
    const nonAod = fightScene(
      { equipment: { alpha: ["tilting_shields"], beta: [] }, rng: { seed, drawn: 0 } },
      { a1: { keywords: [...LEG_KEYWORDS] } },
    );
    const nonAodRes = commit(nonAod, fight("a1", "b1", PARAMS, "stage66:fight-nonaod"), ctx);
    expect(nonAodRes.ok).toBe(true);
    if (nonAodRes.ok) expect(nonAodRes.state.pendingTiltingShields).toBeUndefined();

    // 不能 retaliate（对手不掷攻击骰）：不触发
    const cannot = fightScene(
      {
        equipment: { alpha: ["tilting_shields"], beta: [] },
        rng: { seed, drawn: 0 },
      },
      { b1: { cannotRetaliate: true } },
    );
    const cannotRes = commit(cannot, fight("a1", "b1", PARAMS, "stage66:fight-cannot"), ctx);
    expect(cannotRes.ok).toBe(true);
    if (cannotRes.ok) expect(cannotRes.state.pendingTiltingShields).toBeUndefined();
  });

  it("双方均为 AOD 且都装备：依次响应；放弃一方后轮到另一方，全部放弃才继续结算", () => {
    const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
    const initial = fightScene(
      {
        equipment: { alpha: ["tilting_shields"], beta: ["tilting_shields"] },
        rng: { seed, drawn: 0 },
      },
      {
        a1: { keywords: [...AOD_KEYWORDS], weapons: [BLADE] },
        b1: { keywords: [...AOD_KEYWORDS], weapons: [LETHAL_BLADE] },
      },
    );
    const first = commit(initial, fight("a1", "b1", PARAMS, "stage66:fight-mirror"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.pendingTiltingShields!.eligibleTeams).toEqual(["alpha", "beta"]);
    expect(first.state.pendingTiltingShields!.turn).toBe("alpha");
    const declineAlpha = legalActionsFor(first.state, PARAMS).find(
      (a) => a.kind === "decline_tilting_shields" && a.actorId === "alpha",
    )!;
    const afterAlpha = commit(first.state, declineAlpha, ctx);
    expect(afterAlpha.ok).toBe(true);
    if (!afterAlpha.ok) return;
    expect(afterAlpha.state.pendingTiltingShields?.turn).toBe("beta");
    expect(afterAlpha.state.pendingTiltingShields?.resolvedTeams).toEqual(["alpha"]);
    expect("equipmentUsedThisTp" in afterAlpha.state).toBe(false);

    // 轮到 beta 时 alpha 不能抢答
    expect(commit(afterAlpha.state, declineTiltingShields("alpha"), ctx).ok).toBe(false);
    const declineBeta = legalActionsFor(afterAlpha.state, PARAMS).find(
      (a) => a.kind === "decline_tilting_shields" && a.actorId === "beta",
    )!;
    const closed = commit(afterAlpha.state, declineBeta, ctx);
    expect(closed.ok).toBe(true);
    if (closed.ok) {
      expect(closed.state.pendingTiltingShields).toBeUndefined();
      expect("equipmentUsedThisTp" in closed.state).toBe(false);
    }
    // 非窗口时使用动作非法
    expect(commit(initial, useTiltingShields("alpha"), ctx).ok).toBe(false);
  });

  it("快照往返 / 回放：pendingTiltingShields 可恢复并继续提交；畸形字段被拒", () => {
    const seed = findSeed((s) => d6At(s, 3) === 5 && d6At(s, 4) === 5 && d6At(s, 5) === 1);
    const initial = fightScene({
      cp: { alpha: 2, beta: 2 },
      equipment: { alpha: ["tilting_shields"], beta: [] },
      rng: { seed, drawn: 0 },
    });
    const first = commit(initial, fight("a1", "b1", PARAMS, "stage66:fight-snap"), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const replay: ReplayLog = appendStep(createReplay(initial.rng.seed, initial.edition), first.step);
    const raw = exportSnapshot(first.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(first.state));
    expect(restored.state.pendingTiltingShields).toEqual(first.state.pendingTiltingShields);

    const useAction = legalActionsFor(restored.state, PARAMS).find(
      (a) => a.kind === "use_tilting_shields",
    )!;
    const used = commit(restored.state, useAction, ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    const replay2 = appendStep(restored.replay, used.step);
    const replayed = replayGame(initial, replay2, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(used.state));
    expect(replayed.state.equipmentUsedThisTp).toEqual({ alpha: ["tilting_shields"], beta: [] });

    // 畸形快照：turn 不在 eligibleTeams / 初始骰面非法
    const badTurn = JSON.parse(raw) as { state: { pendingTiltingShields: { turn: string } } };
    badTurn.state.pendingTiltingShields.turn = "beta";
    expect(() => importSnapshot(JSON.stringify(badTurn), PARAMS.edition, PARAMS)).toThrow();
    const badDie = JSON.parse(raw) as { state: { pendingTiltingShields: { defenderInitial: number[] } } };
    badDie.state.pendingTiltingShields.defenderInitial[0] = 7;
    expect(() => importSnapshot(JSON.stringify(badDie), PARAMS.edition, PARAMS)).toThrow();
    // 旧状态不含新键
    const fresh = makeDeployedState();
    expect("pendingTiltingShields" in fresh).toBe(false);
    expect("auspexEffect" in fresh).toBe(false);
  });
});

function passOf(team: string, index: number) {
  return passCommandReroll(team, `stage66:pass:${team}:${index}`);
}
