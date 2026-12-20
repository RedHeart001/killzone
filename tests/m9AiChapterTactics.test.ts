import { describe, expect, it } from "vitest";
import { observe } from "../src/ai/observation";
import {
  attackExpectation,
  defenceExpectation,
  expectedFightDamage,
  scoreAction,
  type CombatantView,
} from "../src/ai/utility";
import { AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { fallBack } from "../src/engine/actions";
import { KT3_PARAMS } from "../src/engine/params";
import type { ActionKind, GameState, Operative, Weapon } from "../src/engine/types";
import { makeDeployedState, PARAMS } from "./fixtures";

/**
 * Stage 46（§51）：AI 效用估值计入 Chapter Tactics。
 *
 * 只改 `src/ai/utility.ts` 的期望近似（不影响引擎合法性 / 状态哈希 / 旧回放）；
 * 与引擎同口径：AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST / HARDY / STEALTHY /
 * DUELLER / RESOLUTE（APL 已在前一阶段处理，本阶段补 Fight 的 Shock 与 DUELLER 格挡）/ MOBILE。
 */

function view(over: Partial<CombatantView> = {}): CombatantView {
  return {
    id: "a1",
    team: "alpha",
    position: { x: 4, y: 2 },
    baseRadius: 1,
    save: 3,
    woundsMax: 14,
    woundsCurrent: 14,
    weapons: [AOD_WEAPONS.bolt_rifle!, AOD_WEAPONS.chainsword!],
    statuses: [],
    ...over,
  };
}

const chainsword = AOD_WEAPONS.chainsword!; // melee 5 3+ 4/5，无规则
const fists = AOD_WEAPONS.fists!; // melee 4 3+ 3/4，无规则
const boltRifle = AOD_WEAPONS.bolt_rifle!; // ranged 4 3+ 3/4，Piercing Crits 1
const plasma = AOD_WEAPONS.plasma_pistol_standard!; // ranged 4 3+ 3/5，Piercing 1（非 bolt）
const powerFist = AOD_WEAPONS.power_fist!; // melee 5 3+ 5/7，Brutal
const thunderHammer = AOD_WEAPONS.thunder_hammer!; // melee 5 4+ 5/6，Shock+Stun

describe("Stage 46 AI 效用：攻击/防御期望计入 Chapter Tactics（§51）", () => {
  it("AGGRESSIVE：近战期望按 Rending 提高 critical/降低 normal；远程武器无影响", () => {
    const plain = attackExpectation(view(), chainsword, PARAMS);
    const aggressive = attackExpectation(view({ chapterTactics: ["aggressive"] }), chainsword, PARAMS);
    expect(aggressive.criticals).toBeGreaterThan(plain.criticals);
    expect(aggressive.normals).toBeLessThan(plain.normals);
    // 远程武器不受 AGGRESSIVE 影响
    const plainRifle = attackExpectation(view(), boltRifle, PARAMS);
    const aggRifle = attackExpectation(view({ chapterTactics: ["aggressive"] }), boltRifle, PARAMS);
    expect(aggRifle).toEqual(plainRifle);
  });

  it("SHARPSHOOTER：未移动的 bolt 远程武器按 Accurate 1 + Severe；移动后/非 bolt/近战无影响", () => {
    const plain = attackExpectation(view(), boltRifle, PARAMS);
    const sharp = attackExpectation(view({ chapterTactics: ["sharpshooter"] }), boltRifle, PARAMS);
    // 总成功数更高（Accurate 1 少掷 1 颗但直接保留）且 Severe 提升 critical
    expect(sharp.criticals).toBeGreaterThan(plain.criticals);
    expect(sharp.normals + sharp.criticals).toBeGreaterThan(plain.normals + plain.criticals);
    expect(sharp.normals + sharp.criticals + sharp.fails).toBeCloseTo(boltRifle.atk, 6);

    // 本次激活做过 Charge / Fall Back / Reposition → 与无战规一致
    for (const move of ["charge", "fall_back", "reposition"] as ActionKind[]) {
      const moved = attackExpectation(
        view({ chapterTactics: ["sharpshooter"], actionsUsed: [move] }),
        boltRifle,
        PARAMS,
      );
      expect(moved).toEqual(plain);
    }
    // 非 bolt 远程武器无影响
    const plainPlasma = attackExpectation(view(), plasma, PARAMS);
    expect(attackExpectation(view({ chapterTactics: ["sharpshooter"] }), plasma, PARAMS)).toEqual(plainPlasma);
    // 近战无影响
    const plainSword = attackExpectation(view(), chainsword, PARAMS);
    expect(attackExpectation(view({ chapterTactics: ["sharpshooter"] }), chainsword, PARAMS)).toEqual(plainSword);
  });

  it("SIEGE SPECIALIST：远程武器视为带 Saturate（有掩体时防御期望不再保留 cover save）", () => {
    const target = view();
    const plain = defenceExpectation(target, boltRifle, PARAMS, true, 0);
    const siege = defenceExpectation(target, boltRifle, PARAMS, true, 0, view({ chapterTactics: ["siege_specialist"] }));
    // 无 Saturate：1 枚 cover normal + 掷 2 颗；有 Saturate：3 颗全掷
    expect(plain.normals).toBeCloseTo(1 + 2 * 0.5, 6);
    expect(plain.criticals).toBeCloseTo(2 / 6, 6);
    expect(siege.normals).toBeCloseTo(3 * 0.5, 6);
    expect(siege.criticals).toBeCloseTo(3 / 6, 6);
    // 没有掩体时 Saturate 无差异
    expect(defenceExpectation(target, boltRifle, PARAMS, false, 0, view({ chapterTactics: ["siege_specialist"] }))).toEqual(
      defenceExpectation(target, boltRifle, PARAMS, false, 0),
    );
    // 近战武器不触发（Saturate 只在远程）
    expect(defenceExpectation(target, chainsword, PARAMS, true, 0, view({ chapterTactics: ["siege_specialist"] }))).toEqual(
      defenceExpectation(target, chainsword, PARAMS, true, 0),
    );
  });

  it("HARDY：被射击时防御期望按 5+ critical（critical 升高、normal 降低、总成功数不变）", () => {
    const plain = defenceExpectation(view(), boltRifle, PARAMS, false, 0);
    const hardy = defenceExpectation(view({ chapterTactics: ["hardy"] }), boltRifle, PARAMS, false, 0);
    expect(plain.normals).toBeCloseTo(3 * 0.5, 6);
    expect(plain.criticals).toBeCloseTo(3 / 6, 6);
    expect(hardy.normals).toBeCloseTo(3 * (2 / 6), 6);
    expect(hardy.criticals).toBeCloseTo(3 * (2 / 6), 6);
    expect(hardy.normals + hardy.criticals).toBeCloseTo(plain.normals + plain.criticals, 6);
  });

  it("STEALTHY：有掩体时按保留 1 枚 critical 少掷 1 颗（Brutal 仍有效；Saturate 时不保留）", () => {
    const stealthy = view({ chapterTactics: ["stealthy"] });
    const plain = defenceExpectation(view(), boltRifle, PARAMS, true, 0);
    const res = defenceExpectation(stealthy, boltRifle, PARAMS, true, 0);
    expect(res.criticals).toBeCloseTo(1 + 2 / 6, 6);
    expect(res.normals).toBeCloseTo(2 * 0.5, 6);
    expect(plain.criticals).toBeCloseTo(2 / 6, 6);
    expect(res.criticals).toBeGreaterThan(plain.criticals);

    // Brutal：普通目标不再保留 cover save，STEALTHY 仍保留 critical
    const brutalPlain = defenceExpectation(view(), powerFist, PARAMS, true, 0);
    const brutalStealthy = defenceExpectation(stealthy, powerFist, PARAMS, true, 0);
    expect(brutalPlain.criticals).toBeCloseTo(3 / 6, 6);
    expect(brutalStealthy.criticals).toBeCloseTo(1 + 2 / 6, 6);

    // Saturate：STEALTHY 也不能保留 cover save（与普通目标一致）
    const saturateWeapon = AOD_WEAPONS.hand_flamer!;
    expect(defenceExpectation(stealthy, saturateWeapon, PARAMS, true, 0)).toEqual(
      defenceExpectation(view(), saturateWeapon, PARAMS, true, 0),
    );

    // 无掩体：与普通目标一致
    expect(defenceExpectation(stealthy, boltRifle, PARAMS, false, 0)).toEqual(
      defenceExpectation(view(), boltRifle, PARAMS, false, 0),
    );
  });
});

describe("Stage 46 AI 效用：Fight 期望与 MOBILE（§51）", () => {
  const obs = observe(makeDeployedState(), "alpha", [], KT3_PARAMS);

  it("DUELLER：可用 normal 挡对方 killer critical（保留自己的 critical 用于输出）；敌方 Brutal 时失效", () => {
    // 低骰数测试武器：攻击方 1 骰 1/2 伤；防守方 1 骰 1/5 伤（critical 足以击杀 5 血攻击方）
    const littleBlade: Weapon = {
      id: "little_blade",
      name: "Little blade",
      kind: "melee",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 2,
      rangeIn: null,
      rules: [],
    };
    const bigBlade: Weapon = {
      id: "big_blade",
      name: "Big blade",
      kind: "melee",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 5,
      rangeIn: null,
      rules: [],
    };
    const attacker = view({ woundsMax: 5, woundsCurrent: 5 });
    const defender = view({ id: "b1", team: "beta", weapons: [bigBlade] });

    // 无 DUELLER：攻击方只能用 critical 去挡防守方的 killer critical（消耗自己的 critical）
    const plain = expectedFightDamage(obs, attacker, defender, littleBlade, bigBlade);
    // 有 DUELLER：用 normal 挡掉 killer critical，保留 critical 继续输出 → 对目标期望伤害更高
    const dueller = expectedFightDamage(
      obs,
      { ...attacker, chapterTactics: ["dueller"] },
      defender,
      littleBlade,
      bigBlade,
    );
    expect(dueller.toTarget).toBeGreaterThan(plain.toTarget);
    expect(dueller.toSelf).toBeLessThanOrEqual(plain.toSelf);

    // 敌方武器带 Brutal（power fist）时 DUELLER 失效：与无战规结果一致
    const brutalPlain = expectedFightDamage(obs, attacker, defender, fists, powerFist);
    const brutalDueller = expectedFightDamage(
      obs,
      { ...attacker, chapterTactics: ["dueller"] },
      defender,
      fists,
      powerFist,
    );
    expect(brutalDueller).toEqual(brutalPlain);
  });

  it("RESOLUTE：对手带 Shock 武器时不会弃掉 RESOLUTE 方的 normal（自身期望受伤更高）", () => {
    const attacker = view({ weapons: [thunderHammer] });
    const defender = view({ id: "b1", team: "beta", weapons: [fists] });
    const plain = expectedFightDamage(obs, attacker, defender, thunderHammer, fists);
    const resolute = expectedFightDamage(
      obs,
      attacker,
      { ...defender, chapterTactics: ["resolute"] },
      thunderHammer,
      fists,
    );
    expect(resolute.toSelf).toBeGreaterThan(plain.toSelf);
  });

  it("MOBILE：AI 评分里 Fall Back 的 AP 效率按 1AP 计（与引擎少 1AP 同口径）", () => {
    const aodOp = (over: Partial<Operative> = {}): Operative => ({
      id: "a1",
      team: "alpha",
      deployed: true,
      position: { x: 4, y: 2 },
      baseRadius: 1,
      weapons: [AOD_WEAPONS.bolt_rifle!, AOD_WEAPONS.chainsword!],
      weaponsUsed: [],
      weaponUses: {},
      moveIn: 6,
      aplBase: 3,
      save: 3,
      woundsMax: 14,
      woundsCurrent: 14,
      aplSpent: 0,
      actionsUsed: new Set<ActionKind>(),
      repeatExceptions: new Set<ActionKind>(),
      activationState: "ready",
      activationStarted: true,
      order: "engage",
      statuses: new Set<string>(),
      stunTurns: 0,
      counteractedThisTp: false,
      counteractAnyOrder: true,
      keywords: ["ANGEL OF DEATH"],
      breachAtReducedCost: false,
      teleportedThisActivation: false,
      aplPenalties: [],
      onGuard: false,
      cannotCounteractThisTp: false,
      cannotRetaliate: false,
      ...over,
    });
    const stateWith = (tactics?: string[]): GameState =>
      makeDeployedState({
        operatives: [
          aodOp(tactics ? { chapterTactics: tactics } : {}),
          aodOp({ id: "a2", position: { x: 20, y: 18 }, activationStarted: false }),
          aodOp({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
          aodOp({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
        ],
      });
    const plainObs = observe(stateWith(), "alpha", [], KT3_PARAMS);
    const mobileObs = observe(stateWith(["mobile"]), "alpha", [], KT3_PARAMS);
    const action = fallBack("a1", { x: 1, y: 2 }, PARAMS, "fb-ai");
    // 静态 action.cost.ap 仍是 2（effectiveCost 需要 GameState）；效用层按 MOBILE 修正为 1
    expect(action.cost.ap).toBe(2);
    const plainScore = scoreAction(plainObs, action);
    const mobileScore = scoreAction(mobileObs, action);
    expect(plainScore.apl).toBeCloseTo(2 / 3, 6);
    expect(mobileScore.apl).toBeCloseTo(1 / 3, 6);
    // 不改变引擎动作本身（AP 结算仍由引擎 effectiveCost 决定）
    expect(action.cost.ap).toBe(2);
  });
});
