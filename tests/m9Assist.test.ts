import { describe, expect, it } from "vitest";
import { observe } from "../src/ai/observation";
import { expectedFightDamage } from "../src/ai/utility";
import { teamOperativeToEngine } from "../src/data/roster";
import { LEGIONARIES_TEAM } from "../src/data/teams";
import { blocksEnemyAssist, countAssistingOperatives } from "../src/engine/assist";
import { tacticBlocksEnemyAssist } from "../src/engine/chapterTactics";
import { resolveFight } from "../src/engine/combat";
import { KT3_PARAMS } from "../src/engine/params";
import type { ActionKind, GameState, Operative, Weapon } from "../src/engine/types";
import { makeDeployedState, PARAMS } from "./fixtures";

/**
 * Stage 49（§54）：Fight assist 内核。
 *
 * 规则来源：Wahapedia KT3 Core Rules › Fight › 3. Roll Attack Dice（`[W-CR]` 二手转录，
 * 待官方核心书 PDF 页码核对）：「While a friendly operative is assisted by other friendly
 * operatives, improve the Hit stat of its melee weapons by 1 for each doing so. For a friendly
 * operative to assist them, it must be within control range of the enemy operative in that fight
 * and not within control range of another enemy operative.」
 *
 * 另接两条官方 PDF 原文的「敌人不能 assist」：
 * - [AOD] p.5 SIEGE SPECIALIST 后半；
 * - [LG] p.2 Legionary Butcher · Devastating Onslaught 第一条。
 *
 * 几何：baseRadius = 1，control range = 1" ⇒ 圆心距离 ≤ 3 即双方 baseGap ≤ 1（无地形，互相可见）。
 */

const blade4: Weapon = {
  id: "blade4",
  name: "Blade (Hit 4+)",
  kind: "melee",
  atk: 4,
  hit: 4,
  dmgNormal: 2,
  dmgCrit: 3,
  rangeIn: null,
  rules: [],
};

const weakBlade: Weapon = {
  id: "weak_blade",
  name: "Weak blade (Hit 4+)",
  kind: "melee",
  atk: 1,
  hit: 4,
  dmgNormal: 1,
  dmgCrit: 2,
  rangeIn: null,
  rules: [],
};

function op(over: Partial<Operative> = {}): Operative {
  return {
    id: "a1",
    team: "alpha",
    deployed: true,
    position: { x: 4, y: 2 },
    baseRadius: 1,
    weapons: [blade4, weakBlade],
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
    activationStarted: false,
    order: "engage",
    statuses: new Set<string>(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: false,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
    ...over,
  };
}

function scriptedRoller(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call++];
    if (!batch || batch.length !== count) {
      throw new Error(
        `预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`,
      );
    }
    return batch;
  };
}

/** 基准站位：a1（alpha 攻击方 4,2）固定为当前激活干员；其余干员由各用例摆位。 */
function fightState(operatives: Operative[]): GameState {
  const rest = operatives.filter((o) => o.id !== "a1");
  const a1 =
    operatives.find((o) => o.id === "a1") ??
    op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true });
  return makeDeployedState({ operatives: [a1, ...rest] });
}

describe("Stage 49 Fight assist：引擎结算（§54）", () => {
  it("攻击方获得 1 名助手：Hit 4+ → 3+，掷出 3 由失败变为 normal success", () => {
    const without = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 12, y: 2 } }), // 距 b1 6" ⇒ baseGap 4" 超出
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    const plain = resolveFight(
      without,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [1]),
    );
    expect(plain.attackerAttack.hitStat).toBe(4);
    expect(plain.attackerAttack.normals).toBe(0);
    expect(plain.damageToDefender).toBe(0);

    const withAssist = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 } }), // 距 b1 2" ⇒ baseGap 0" ≤ 1"
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    const assisted = resolveFight(
      withAssist,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [1]),
    );
    expect(assisted.attackerAttack.hitStat).toBe(3);
    expect(assisted.attackerAttack.normals).toBe(1);
    expect(assisted.defenderAttack.hitStat).toBe(4);
    expect(assisted.damageToDefender).toBe(2);
  });

  it("防守方（retaliating）同样获得 assist：Hit 4+ → 3+", () => {
    // b2 在 a1 (4,2) 东南 2"（4,4）⇒ 在攻击方 a1 control range 内；远离另一名 alpha 干员 a2。
    const without = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 20, y: 20 } }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    const plain = resolveFight(
      without,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([1, 1, 1, 1], [3]),
    );
    expect(plain.defenderAttack.hitStat).toBe(4);
    expect(plain.defenderAttack.normals).toBe(0);
    expect(plain.damageToAttacker).toBe(0);

    const withAssist = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 20, y: 20 } }),
      op({ id: "b2", team: "beta", position: { x: 4, y: 4 } }),
    ]);
    const assisted = resolveFight(
      withAssist,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([1, 1, 1, 1], [3]),
    );
    expect(assisted.attackerAttack.hitStat).toBe(4);
    expect(assisted.defenderAttack.hitStat).toBe(3);
    expect(assisted.defenderAttack.normals).toBe(1);
    expect(assisted.damageToAttacker).toBe(1);
  });

  it("多名助手线性叠加：2 名助手 Hit 4+ → 2+，掷出 2 成功", () => {
    const one = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 } }), // 距 b1 2"
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    const oneAssist = resolveFight(
      one,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([2, 1, 1, 1], [1]),
    );
    expect(oneAssist.attackerAttack.hitStat).toBe(3);
    expect(oneAssist.attackerAttack.normals).toBe(0);

    const two = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 } }), // 距 b1 2"
      op({ id: "a3", team: "alpha", position: { x: 4, y: 3.5 } }), // 距 b1 2.5" ⇒ baseGap 0.5"
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    const twoAssist = resolveFight(
      two,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([2, 1, 1, 1], [1]),
    );
    expect(twoAssist.attackerAttack.hitStat).toBe(2);
    expect(twoAssist.attackerAttack.normals).toBe(1);
    expect(twoAssist.damageToDefender).toBe(2);
  });

  it("助手资格排除：在另一名敌方 control range 内 / 不在 Fight 敌方 control range 内 / 未部署 / 已失能", () => {
    const roll = () => scriptedRoller([3, 1, 1, 1], [1]);
    const run = (helpers: Operative[]) => {
      const s = fightState([
        op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
        ...helpers,
      ]);
      return resolveFight(s, "a1", "b1", blade4, weakBlade, PARAMS, roll());
    };

    // 对照：合格助手
    const qualified = run([
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 } }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    expect(qualified.attackerAttack.hitStat).toBe(3);

    // 助手同时处于另一名敌方 b2(6,6) 的 control range 内（a2 距 b2 2"）⇒ 不合格
    const otherEnemy = run([
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 } }),
      op({ id: "b2", team: "beta", position: { x: 6, y: 6 } }),
    ]);
    expect(otherEnemy.attackerAttack.hitStat).toBe(4);
    expect(otherEnemy.attackerAttack.normals).toBe(0);

    // 不在 Fight 敌方 b1 的 control range 内（a2 距 b1 4" ⇒ baseGap 2"）
    const outOfRange = run([
      op({ id: "a2", team: "alpha", position: { x: 6, y: 6 } }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    expect(outOfRange.attackerAttack.hitStat).toBe(4);

    // 未部署
    const undeployed = run([
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 }, deployed: false }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    expect(undeployed.attackerAttack.hitStat).toBe(4);

    // 已失能（woundsCurrent = 0；正常流程会移出 state，这里直接测计数口径）
    const dead = run([
      op({ id: "a2", team: "alpha", position: { x: 6, y: 4 }, woundsCurrent: 0 }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ]);
    expect(dead.attackerAttack.hitStat).toBe(4);
  });

  it("SIEGE SPECIALIST：自己 fighting 时挡住敌方 assist；自己 retaliating 时也挡住；己方助手不受影响", () => {
    const base = [
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      // a2 靠近 b1（6,0），远离 b2；b2 靠近 a1（2,2），远离 a2。
      op({ id: "a2", team: "alpha", position: { x: 6, y: 0 } }),
      op({ id: "b2", team: "beta", position: { x: 2, y: 2 } }),
    ];

    // a1 选 SIEGE SPECIALIST（攻击方）：b1 的助手 b2 被挡 ⇒ 防守方 Hit 4；己方助手 a2 仍有效 ⇒ 攻击方 Hit 3。
    const attackerSiege = fightState([
      op({
        id: "a1",
        team: "alpha",
        position: { x: 4, y: 2 },
        activationStarted: true,
        chapterTactics: ["siege_specialist"],
      }),
      ...base,
    ]);
    expect(tacticBlocksEnemyAssist(attackerSiege.operatives[0]!)).toBe(true);
    const res1 = resolveFight(
      attackerSiege,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [3]),
    );
    expect(res1.attackerAttack.hitStat).toBe(3);
    expect(res1.defenderAttack.hitStat).toBe(4);
    expect(res1.defenderAttack.normals).toBe(0);
    expect(res1.damageToDefender).toBe(2);
    expect(res1.damageToAttacker).toBe(0);

    // b1 选 SIEGE SPECIALIST（防守方）：a1 的助手 a2 被挡 ⇒ 攻击方 Hit 4；b1 的助手 b2 仍有效 ⇒ 防守方 Hit 3。
    const defenderSiege = fightState([
      ...base.slice(0, 1).map((o) => ({ ...o, chapterTactics: ["siege_specialist"] })),
      ...base.slice(1),
    ]);
    const res2 = resolveFight(
      defenderSiege,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [3]),
    );
    expect(res2.attackerAttack.hitStat).toBe(4);
    expect(res2.attackerAttack.normals).toBe(0);
    expect(res2.defenderAttack.hitStat).toBe(3);
    expect(res2.defenderAttack.normals).toBe(1);
    expect(res2.damageToDefender).toBe(0);
    expect(res2.damageToAttacker).toBe(1);
  });

  it("Legionary Butcher（keywords 含 BUTCHER）：双向挡住敌方 assist，且转换出的 Operative 不新增状态字段", () => {
    const butcherKeywords = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "BUTCHER"];
    expect(blocksEnemyAssist(op({ keywords: ["LEGIONARY"] }))).toBe(false);
    expect(blocksEnemyAssist(op({ keywords: butcherKeywords }))).toBe(true);
    expect(blocksEnemyAssist(op({ keywords: ["butcher"] }))).toBe(true);

    // 防守方 b1 是 Butcher：攻击方助手 a2 被挡，防守方助手 b2 仍有效。
    const defenderButcher = fightState([
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 }, keywords: butcherKeywords }),
      op({ id: "a2", team: "alpha", position: { x: 6, y: 0 } }),
      op({ id: "b2", team: "beta", position: { x: 2, y: 2 } }),
    ]);
    const res = resolveFight(
      defenderButcher,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [3]),
    );
    expect(res.attackerAttack.hitStat).toBe(4);
    expect(res.attackerAttack.normals).toBe(0);
    expect(res.defenderAttack.hitStat).toBe(3);
    expect(res.defenderAttack.normals).toBe(1);
    expect(res.damageToDefender).toBe(0);
    expect(res.damageToAttacker).toBe(1);

    // 攻击方 a1 是 Butcher：防守方助手 b2 被挡。
    const attackerButcher = fightState([
      op({
        id: "a1",
        team: "alpha",
        position: { x: 4, y: 2 },
        activationStarted: true,
        keywords: butcherKeywords,
      }),
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "a2", team: "alpha", position: { x: 6, y: 0 } }),
      op({ id: "b2", team: "beta", position: { x: 2, y: 2 } }),
    ]);
    const res2 = resolveFight(
      attackerButcher,
      "a1",
      "b1",
      blade4,
      weakBlade,
      PARAMS,
      scriptedRoller([3, 1, 1, 1], [3]),
    );
    expect(res2.attackerAttack.hitStat).toBe(3);
    expect(res2.defenderAttack.hitStat).toBe(4);
    expect(res2.defenderAttack.normals).toBe(0);

    // 军表转换：Butcher 的既有 keywords 足以派生阻挡判定，不写新 Operative 键（旧状态哈希不变）。
    const butcher = teamOperativeToEngine(
      LEGIONARIES_TEAM,
      { id: "a-butcher", role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "KHORNE" },
      "alpha",
    );
    expect(butcher.keywords).toContain("BUTCHER");
    expect("abilities" in butcher).toBe(false);
    expect(blocksEnemyAssist(butcher)).toBe(true);
  });

  it("countAssistingOperatives 纯函数口径：同队/已部署/未失能（边界：恰好 1\" 间隙计入，超过不计）", () => {
    const subject = (id: string, team: string, x: number, over: Partial<Operative> = {}) =>
      op({ id, team, position: { x, y: 0 }, ...over });
    const assisted = subject("a1", "alpha", 0);
    const opponent = subject("b1", "beta", 2);
    const near = subject("a2", "alpha", 3); // 距 b1 1" ⇒ baseGap = 1 - 2 < 0（在 control range）
    const exactly = subject("a3", "alpha", 5); // 距 b1 3" ⇒ baseGap = 1"（边界计入）
    const tooFar = subject("a4", "alpha", 5.01); // baseGap > 1"
    const inControl = (a: Operative, b: Operative) =>
      Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) -
        a.baseRadius -
        b.baseRadius <=
      1 + 1e-9;
    expect(countAssistingOperatives([assisted, opponent, near], assisted, opponent, inControl)).toBe(1);
    expect(countAssistingOperatives([assisted, opponent, exactly], assisted, opponent, inControl)).toBe(1);
    expect(countAssistingOperatives([assisted, opponent, tooFar], assisted, opponent, inControl)).toBe(0);
  });
});

describe("Stage 49 Fight assist：AI 期望估值同口径（§54）", () => {
  function obsFor(operatives: Operative[]) {
    const state = makeDeployedState({ operatives });
    return observe(state, "alpha", [], KT3_PARAMS);
  }

  it("攻击方助手提高期望伤害；对手 SIEGE SPECIALIST / Butcher 时回落到无助手基线", () => {
    const baselineOps = [
      op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true }),
      op({ id: "a2", team: "alpha", position: { x: 12, y: 2 } }),
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ];
    const baselineObs = obsFor(baselineOps);
    const baseAttacker = baselineObs.myOperatives.find((o) => o.id === "a1")!;
    const baseDefender = baselineObs.enemyOperatives.find((o) => o.id === "b1")!;
    const base = expectedFightDamage(baselineObs, baseAttacker, baseDefender, blade4, weakBlade);

    const assistOps = baselineOps.map((o) =>
      o.id === "a2" ? { ...o, position: { x: 6, y: 4 } } : o,
    );
    const assistObs = obsFor(assistOps);
    const attacker = assistObs.myOperatives.find((o) => o.id === "a1")!;
    const defender = assistObs.enemyOperatives.find((o) => o.id === "b1")!;
    expect(defender.keywords).toEqual(baseDefender.keywords);
    const assisted = expectedFightDamage(assistObs, attacker, defender, blade4, weakBlade);
    expect(assisted.toTarget).toBeGreaterThan(base.toTarget);

    // 对手 b1 选 SIEGE SPECIALIST：挡住攻击方助手 ⇒ 与无助手基线一致。
    const siegeOps = assistOps.map((o) =>
      o.id === "b1" ? { ...o, chapterTactics: ["siege_specialist"] } : o,
    );
    const siegeObs = obsFor(siegeOps);
    const siegeDefender = siegeObs.enemyOperatives.find((o) => o.id === "b1")!;
    const siege = expectedFightDamage(siegeObs, attacker, siegeDefender, blade4, weakBlade);
    expect(siege).toEqual(base);

    // 对手 b1 是 Butcher（keywords 含 BUTCHER）：同样挡住攻击方助手。
    const butcherOps = assistOps.map((o) =>
      o.id === "b1" ? { ...o, keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "BUTCHER"] } : o,
    );
    const butcherObs = obsFor(butcherOps);
    const butcherDefender = butcherObs.enemyOperatives.find((o) => o.id === "b1")!;
    const butcher = expectedFightDamage(butcherObs, attacker, butcherDefender, blade4, weakBlade);
    expect(butcher).toEqual(base);
  });

  it("防守方助手提高攻击方期望承伤（toSelf）", () => {
    // b2 在 a1 (4,2) 附近 (4,4)；a2 远离 b2。
    const ops = (b2x: number, b2y: number) => [
      op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true }),
      op({ id: "a2", team: "alpha", position: { x: 20, y: 20 } }),
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "b2", team: "beta", position: { x: b2x, y: b2y } }),
    ];
    const plainObs = obsFor(ops(28, 20));
    const assistObs = obsFor(ops(4, 4));
    const attacker = assistObs.myOperatives.find((o) => o.id === "a1")!;
    const defender = assistObs.enemyOperatives.find((o) => o.id === "b1")!;
    const plain = expectedFightDamage(
      plainObs,
      plainObs.myOperatives.find((o) => o.id === "a1")!,
      plainObs.enemyOperatives.find((o) => o.id === "b1")!,
      blade4,
      weakBlade,
    );
    const assisted = expectedFightDamage(assistObs, attacker, defender, blade4, weakBlade);
    expect(assisted.toSelf).toBeGreaterThan(plain.toSelf);
  });
});
