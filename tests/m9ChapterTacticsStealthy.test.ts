import { describe, expect, it } from "vitest";
import { AOD_CHAPTER_TACTICS, AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { tacticStealthyCoverSave } from "../src/engine/chapterTactics";
import { rollDefenceDice, resolveShootSequence } from "../src/engine/combat";
import { KT3_PARAMS } from "../src/engine/params";
import type { ActionKind, GameState, Operative } from "../src/engine/types";
import { makeDeployedState } from "./fixtures";

/**
 * Stage 45（§50）：Chapter Tactics 最后一项 —— STEALTHY（[AOD] p.5）。
 *
 * 「Whenever an operative is shooting this operative, if you can retain any cover saves, you can
 * retain one additional cover save, or you can retain one cover save as a critical success instead.
 * This isn't cumulative with improved cover saves from Vantage terrain.」
 *
 * 引擎固定策略：能保留 cover save 时，保留 1 枚为 critical success（instead of normal），其余骰照常掷
 * （critical 可挡 normal 或 critical，敌方带 Brutal 时仍有效）；Saturate 时不能保留；
 * Vantage 的改进掩体未建模（无交互位）。
 */

function op(over: Partial<Operative> = {}): Operative {
  return {
    id: "b1",
    team: "beta",
    deployed: true,
    position: { x: 8, y: 2 },
    baseRadius: 1,
    weapons: [AOD_WEAPONS.bolt_rifle!, AOD_WEAPONS.fists!],
    weaponsUsed: [],
    weaponUses: {},
    moveIn: 6,
    aplBase: 3,
    save: 3,
    woundsMax: 40,
    woundsCurrent: 40,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    repeatExceptions: new Set<ActionKind>(),
    activationState: "ready",
    activationStarted: false,
    order: "engage",
    statuses: new Set<string>(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: true,
    keywords: ["ANGEL OF DEATH", "ADEPTUS ASTARTES"],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
    ...over,
  };
}

const baseMods = {
  inCover: true,
  saturate: false,
  piercing: 0,
  piercingCrits: 0,
  attackerCriticals: 0,
};

describe("Stage 45 Chapter Tactics：STEALTHY（§50）", () => {
  it("有掩体时可把 1 枚 cover save 保留为 critical success（少掷 1 颗）；未选时仍保留为 normal", () => {
    const stealthy = op({ chapterTactics: ["stealthy"] });
    expect(tacticStealthyCoverSave(stealthy)).toBe(true);
    expect(tacticStealthyCoverSave(op())).toBe(false);

    // 掷 2 颗全 2（< SAVE 3+ 失败）：STEALTHY 保留的 1 枚 critical 是唯一成功
    const counts: number[] = [];
    const roller = (n: number) => {
      counts.push(n);
      return [2, 2];
    };
    const res = rollDefenceDice(stealthy, KT3_PARAMS, baseMods, roller);
    expect(counts).toEqual([2]);
    expect(res.coverNormals).toBe(0);
    expect(res.criticals).toBe(1);
    expect(res.normals).toBe(0);
    expect(res.rolls).toEqual([2, 2]);

    // 对照：无 STEALTHY 时保留 1 枚 normal，同样掷 2 颗
    counts.length = 0;
    const plain = rollDefenceDice(op(), KT3_PARAMS, baseMods, roller);
    expect(counts).toEqual([2]);
    expect(plain.coverNormals).toBe(1);
    expect(plain.criticals).toBe(0);
    expect(plain.normals).toBe(1);

    // 掷出 [6,4]：保留的 critical + 掷出的 6（critical）+ 4（≥3+ normal）
    const mixed = rollDefenceDice(stealthy, KT3_PARAMS, baseMods, () => [6, 4]);
    expect(mixed.criticals).toBe(2);
    expect(mixed.normals).toBe(1);
    expect(mixed.rolls).toEqual([6, 4]);
  });

  it("不在掩体时不保留（照常掷 3 颗）；Saturate 时不能保留", () => {
    const stealthy = op({ chapterTactics: ["stealthy"] });
    const noCover = rollDefenceDice(
      stealthy,
      KT3_PARAMS,
      { ...baseMods, inCover: false },
      (n) => Array.from({ length: n }, () => 2),
    );
    expect(noCover.rolls).toHaveLength(3);
    expect(noCover.criticals).toBe(0);
    expect(noCover.coverNormals).toBe(0);

    const saturated = rollDefenceDice(
      stealthy,
      KT3_PARAMS,
      { ...baseMods, saturate: true },
      (n) => Array.from({ length: n }, () => 2),
    );
    expect(saturated.rolls).toHaveLength(3);
    expect(saturated.criticals).toBe(0);
    expect(saturated.normals).toBe(0);
    // 对照：无 STEALTHY 但 Saturate 同样不能保留
    const plainSaturated = rollDefenceDice(
      op(),
      KT3_PARAMS,
      { ...baseMods, saturate: true },
      (n) => Array.from({ length: n }, () => 2),
    );
    expect(plainSaturated.rolls).toHaveLength(3);
    expect(plainSaturated.coverNormals).toBe(0);
  });

  it("Piercing 减少防御骰池：池 1 时保留 1 枚 critical 且不再掷骰；池 0 时无保留", () => {
    const stealthy = op({ chapterTactics: ["stealthy"] });
    let called = false;
    const neverRoll = (n: number): number[] => {
      called = true;
      return Array.from({ length: n }, () => 2);
    };
    // Piercing 2：3 − 2 = 1 枚 → 保留为 critical，不掷
    const one = rollDefenceDice(stealthy, KT3_PARAMS, { ...baseMods, piercing: 2 }, neverRoll);
    expect(called).toBe(false);
    expect(one.criticals).toBe(1);
    expect(one.rolls).toEqual([]);
    // Piercing 3：池 0 → 无骰可保留
    const zero = rollDefenceDice(stealthy, KT3_PARAMS, { ...baseMods, piercing: 3 }, neverRoll);
    expect(zero.criticals).toBe(0);
    expect(zero.normals).toBe(0);
    expect(zero.rolls).toEqual([]);
    // Piercing 1：池 2 → 保留 1 枚 critical + 掷 1 颗
    const two = rollDefenceDice(stealthy, KT3_PARAMS, { ...baseMods, piercing: 1 }, () => [6]);
    expect(two.criticals).toBe(2);
    expect(two.rolls).toEqual([6]);
  });

  it("敌方武器带 Brutal 时：STEALTHY 保留的 critical 仍有效（普通 cover save 不能挡，但 critical 可以）", () => {
    const stealthy = op({ chapterTactics: ["stealthy"] });
    const brutalMods = { ...baseMods, brutal: true };
    const stealthyRes = rollDefenceDice(stealthy, KT3_PARAMS, brutalMods, (n) =>
      Array.from({ length: n }, () => 2),
    );
    // 保留 1 枚 critical + 掷 2 颗
    expect(stealthyRes.criticals).toBe(1);
    expect(stealthyRes.rolls).toHaveLength(2);
    // 对照：无 STEALTHY 时 Brutal 让 normal cover save 派不上用场 → 全部掷出、无保留
    const plainRes = rollDefenceDice(op(), KT3_PARAMS, brutalMods, (n) =>
      Array.from({ length: n }, () => 2),
    );
    expect(plainRes.criticals).toBe(0);
    expect(plainRes.coverNormals).toBe(0);
    expect(plainRes.rolls).toHaveLength(3);
  });

  it("resolveShootSequence 集成：掩体里的 STEALTHY 目标防御骰为 1 枚保留 critical + 掷 2 颗", () => {
    const makeState = (defenderTactics?: string[]): GameState =>
      makeDeployedState({
        operatives: [
          op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true }),
          op({ id: "a2", team: "alpha", position: { x: 20, y: 18 } }),
          op({
            id: "b1",
            team: "beta",
            position: { x: 8, y: 2 },
            ...(defenderTactics ? { chapterTactics: defenderTactics } : {}),
          }),
          op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
        ],
      });
    const rifle = AOD_WEAPONS.bolt_rifle!;
    const roller = (n: number) => Array.from({ length: n }, () => 2); // 攻击骰与防御骰全失败

    const plain = resolveShootSequence(makeState(), "a1", "b1", rifle, KT3_PARAMS, roller, {
      coverOverride: true,
    });
    expect(plain.defence?.coverNormals).toBe(1);
    expect(plain.defence?.rolls).toHaveLength(2);
    expect(plain.defence?.criticals).toBe(0);

    const stealthy = resolveShootSequence(makeState(["stealthy"]), "a1", "b1", rifle, KT3_PARAMS, roller, {
      coverOverride: true,
    });
    expect(stealthy.defence?.coverNormals).toBe(0);
    expect(stealthy.defence?.criticals).toBe(1);
    expect(stealthy.defence?.normals).toBe(0);
    expect(stealthy.defence?.rolls).toHaveLength(2);
  });

  it("数据表：8 项 Chapter Tactics 全部 implemented；STEALTHY 出处 [AOD] p.5", () => {
    expect(AOD_CHAPTER_TACTICS.every((t) => t.implemented)).toBe(true);
    const stealthy = AOD_CHAPTER_TACTICS.find((t) => t.id === "stealthy")!;
    expect(stealthy.name).toBe("STEALTHY");
    expect(stealthy.source).toBe("[AOD] p.5");
  });
});
