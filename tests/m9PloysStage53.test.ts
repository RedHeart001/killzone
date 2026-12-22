import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import { stateHash } from "../src/engine/canonical";
import {
  rollDefenceDice,
  resolveFight,
  resolveShootSequence,
  type DefenceModifiers,
} from "../src/engine/combat";
import { KT3_PARAMS } from "../src/engine/params";
import { parse, replayGame } from "../src/engine/replay";
import type {
  DamageEvent,
  GameState,
  Operative,
  ReplayLog,
  Weapon,
} from "../src/engine/types";
import { ployDisplayName } from "../src/ui/engineBridge";
import { PARAMS, TEST_BOLTGUN, TEST_CHAINSWORD, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 53（§58）：Legionaries Strategy ploy 剩余两段
 * - BLOOD FOR THE BLOOD GOD 第一段（[LG] p.6, p.11）：友方非 KHORNE LEGIONARY 作为攻击方
 *   fighting 时，本次序列首次 strike +1 伤害（上限 7）；不含 retaliating。
 * - FICKLE FATES 第二段（[LG] p.7）：射击 ready 的友方 LEGIONARY TZEENTCH 干员，
 *   Roll Defence Dice 保有 critical success 时，可将一枚 fail 保留为 normal success。
 */

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call];
    call += 1;
    if (!batch || batch.length !== count) {
      throw new Error(
        `预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`,
      );
    }
    return batch;
  };
}

const WEAK_BLADE: Weapon = {
  id: "weak_blade",
  name: "Weak blade",
  kind: "melee",
  atk: 1,
  hit: 4,
  dmgNormal: 1,
  dmgCrit: 2,
  rangeIn: null,
  rules: [],
};

const THREAT_BLADE: Weapon = {
  id: "threat_blade",
  name: "Threat blade",
  kind: "melee",
  atk: 1,
  hit: 3,
  dmgNormal: 5,
  dmgCrit: 6,
  rangeIn: null,
  rules: [],
};

function fightState(
  over: Partial<GameState> = {},
  attackerKeywords: string[] = ["LEGIONARY", "CHAOS"],
  defenderKeywords: string[] = ["LEGIONARY", "CHAOS"],
  attackerOver: Partial<Operative> = {},
  defenderOver: Partial<Operative> = {},
): GameState {
  const base = makeDeployedState(over);
  return {
    ...base,
    operatives: base.operatives.map((o) => {
      if (o.id === "a1") {
        return { ...o, position: { x: 4, y: 2 }, keywords: [...attackerKeywords], ...attackerOver };
      }
      if (o.id === "b1") {
        return { ...o, position: { x: 6, y: 2 }, keywords: [...defenderKeywords], ...defenderOver };
      }
      if (o.id === "a2") return { ...o, position: { x: 12, y: 2 } };
      if (o.id === "b2") return { ...o, position: { x: 28, y: 20 } };
      return o;
    }),
  };
}

function strikesOf(result: ReturnType<typeof resolveFight>) {
  return result.log.filter(
    (entry): entry is Extract<(typeof result.log)[number], { action: "strike" }> =>
      entry.action === "strike",
  );
}

describe("Stage 53 BLOOD FOR THE BLOOD GOD 第一段（§58，[LG] p.6, p.11）", () => {
  const withPloy = (over: Partial<GameState> = {}) =>
    fightState({ gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] }, ...over });

  it("非 KHORNE LEGIONARY 攻击方首次 strike +1，后续 strike 回到基础伤害", () => {
    const events: DamageEvent[] = [];
    const result = resolveFight(
      withPloy(),
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [1]),
      {},
      (event) => events.push(event),
    );
    // 基础 4/5：首次 normal strike 5，之后 4（上限内）。
    expect(strikesOf(result).map((entry) => `${entry.die}:${entry.damage}`)).toEqual([
      "normal:5",
      "normal:4",
      "normal:4",
      "normal:4",
    ]);
    expect(result.damageToDefender).toBe(17);
    expect(result.incapacitated.map((o) => o.id)).toEqual(["b1"]);
    // 观察者收到与日志一致的名义伤害（实际扣伤受剩余伤口限制）。
    expect(events.filter((e) => e.kind === "fight").map((e) => e.rawAmount)).toEqual([
      5, 4, 4, 4,
    ]);

    const plain = resolveFight(
      fightState(),
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [1]),
    );
    expect(strikesOf(plain).map((entry) => entry.damage)).toEqual([4, 4, 4, 4]);
    expect(plain.damageToDefender).toBe(16);
  });

  it("首次 strike 为 critical 时也 +1，结果伤害上限 7", () => {
    const critBlade: Weapon = {
      ...TEST_CHAINSWORD,
      id: "crit_blade",
      atk: 2,
      dmgNormal: 5,
      dmgCrit: 6,
    };
    const result = resolveFight(
      withPloy(),
      "a1",
      "b1",
      critBlade,
      WEAK_BLADE,
      PARAMS,
      scripted([6, 3], [1]),
    );
    // atk2：critical 6+1=7 首次，随后 normal 5。
    expect(strikesOf(result).map((entry) => `${entry.die}:${entry.damage}`)).toEqual([
      "critical:7",
      "normal:5",
    ]);
    expect(result.damageToDefender).toBe(12);

    const capBlade: Weapon = {
      ...TEST_CHAINSWORD,
      id: "cap_blade",
      atk: 2,
      dmgNormal: 6,
      dmgCrit: 7,
    };
    const capped = resolveFight(
      withPloy(),
      "a1",
      "b1",
      capBlade,
      WEAK_BLADE,
      PARAMS,
      scripted([6, 3], [1]),
    );
    // 7+1 被上限截为 7，不出现 8。
    expect(strikesOf(capped).map((entry) => `${entry.die}:${entry.damage}`)).toEqual([
      "critical:7",
      "normal:6",
    ]);
    expect(capped.damageToDefender).toBe(13);
  });

  it("首次行动 Block 不消耗加成：随后第一次 strike 仍 +1", () => {
    // 攻击方 5 血（woundsMax 10 → 5 血未 Injured），敌方威胁剑 normal 5 可击倒；
    // 攻击方 2 normal + 3 fail vs 防守方 1 normal：先用 1 normal 格挡，剩余 1 normal 首次 strike 生效。
    const state = fightState(
      { gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] } },
      ["LEGIONARY", "CHAOS"],
      ["LEGIONARY", "CHAOS"],
      { woundsCurrent: 5, woundsMax: 10 },
    );
    const result = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      THREAT_BLADE,
      PARAMS,
      scripted([3, 3, 1, 1, 1], [3]),
    );
    expect(result.log).toEqual([
      { actor: "attacker", action: "block", die: "normal", blocked: "normal" },
      { actor: "attacker", action: "strike", die: "normal", damage: 5 },
    ]);
    expect(result.damageToDefender).toBe(5);
  });

  it("固定策略按加成后的首次 strike 伤害判定击倒", () => {
    const defenderLow = { woundsCurrent: 5 };
    const boostedState = fightState(
      { gambitsUsed: { alpha: ["blood_for_the_blood_god"], beta: [] } },
      ["LEGIONARY", "CHAOS"],
      ["LEGIONARY", "CHAOS"],
      {},
      defenderLow,
    );
    const boosted = resolveFight(
      boostedState,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 6, 1, 1, 1], [1]),
    );
    // 加成后 normal 5 已足够击倒 5 血目标 → 固定策略优先使用 normal success。
    expect(boosted.log[0]).toEqual({
      actor: "attacker",
      action: "strike",
      die: "normal",
      damage: 5,
    });
    expect(boosted.incapacitated.map((o) => o.id)).toEqual(["b1"]);

    const plainState = fightState(
      {},
      ["LEGIONARY", "CHAOS"],
      ["LEGIONARY", "CHAOS"],
      {},
      { woundsCurrent: 5 },
    );
    const plain = resolveFight(
      plainState,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      WEAK_BLADE,
      PARAMS,
      scripted([3, 6, 1, 1, 1], [1]),
    );
    // 无加成：normal 4 不足，改用 critical 5 击倒。
    expect(plain.log[0]).toEqual({
      actor: "attacker",
      action: "strike",
      die: "critical",
      damage: 5,
    });
  });

  it("仅攻击方触发；防守方（retaliating）即使符合关键词与已用 ploy 也不加成", () => {
    const state = fightState(
      { gambitsUsed: { alpha: [], beta: ["blood_for_the_blood_god"] } },
      ["LEGIONARY", "CHAOS"],
      ["LEGIONARY", "CHAOS"],
    );
    const result = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      TEST_CHAINSWORD,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [3, 3, 3, 3, 3]),
    );
    const strikes = strikesOf(result);
    expect(strikes.every((entry) => entry.damage === 4)).toBe(true);
    const defenderStrikes = strikes.filter((entry) => entry.actor === "defender");
    expect(defenderStrikes.length).toBeGreaterThan(0);
    expect(defenderStrikes.every((entry) => entry.damage === 4)).toBe(true);
    expect(result.damageToAttacker).toBe(8);
    expect(result.damageToDefender).toBe(16);
  });

  it("排除 KHORNE / 非 LEGIONARY / 未使用 ploy / 敌方使用 ploy；KHORNE 第二段不叠加第一段", () => {
    const cases: {
      keywords: string[];
      gambits: { alpha: string[]; beta: string[] };
      expectedFirst: number;
      allowed: number[];
    }[] = [
      {
        // KHORNE 近战 Severe（[LG] p.4，Stage 55）把一枚 normal 转成 critical：
        // 仅第二段 +1（normal 4→5，critical 5→6），不再叠第一段。
        keywords: ["LEGIONARY", "CHAOS", "KHORNE"],
        gambits: { alpha: ["blood_for_the_blood_god"], beta: [] },
        expectedFirst: 6,
        allowed: [5, 6],
      },
      {
        keywords: ["CHAOS", "HERETIC ASTARTES"],
        gambits: { alpha: ["blood_for_the_blood_god"], beta: [] },
        expectedFirst: 4,
        allowed: [4],
      },
      {
        keywords: ["LEGIONARY", "CHAOS"],
        gambits: { alpha: [], beta: ["blood_for_the_blood_god"] },
        expectedFirst: 4,
        allowed: [4],
      },
      {
        keywords: ["LEGIONARY", "CHAOS"],
        gambits: { alpha: [], beta: [] },
        expectedFirst: 4,
        allowed: [4],
      },
    ];
    for (const c of cases) {
      const result = resolveFight(
        fightState({ gambitsUsed: c.gambits }, c.keywords),
        "a1",
        "b1",
        TEST_CHAINSWORD,
        WEAK_BLADE,
        PARAMS,
        scripted([3, 3, 3, 3, 3], [1]),
      );
      const strikes = strikesOf(result);
      expect(strikes[0]?.damage).toBe(c.expectedFirst);
      expect(strikes.every((entry) => c.allowed.includes(entry.damage))).toBe(true);
      expect(strikes.some((entry) => entry.damage === 7)).toBe(false);
    }
  });
});

const BASE_DEFENCE_MODS: DefenceModifiers = {
  inCover: false,
  saturate: false,
  piercing: 0,
  piercingCrits: 0,
  attackerCriticals: 0,
};

function defenceState(
  over: Partial<GameState> = {},
  targetOver: Partial<Operative> = {},
): GameState {
  const base = makeDeployedState({
    gambitsUsed: { alpha: [], beta: ["fickle_fates"] },
    ...over,
  });
  return {
    ...base,
    operatives: base.operatives.map((o) =>
      o.id === "b1"
        ? { ...o, keywords: ["LEGIONARY", "CHAOS", "TZEENTCH"], ...targetOver }
        : o,
    ),
  };
}

function defenceRoll(
  state: GameState,
  values: number[],
  mods: DefenceModifiers = BASE_DEFENCE_MODS,
) {
  const target = state.operatives.find((o) => o.id === "b1")!;
  return rollDefenceDice(target, PARAMS, mods, () => values, state);
}

describe("Stage 53 FICKLE FATES 第二段（§58，[LG] p.7）", () => {
  it("保有 critical success 且有 fail：保留一枚 fail 为 normal success", () => {
    const state = defenceState();
    const target = state.operatives.find((o) => o.id === "b1")!;
    const boosted = rollDefenceDice(
      target,
      PARAMS,
      BASE_DEFENCE_MODS,
      () => [6, 1, 1],
      state,
    );
    expect(boosted).toMatchObject({
      normals: 1,
      criticals: 1,
      coverNormals: 0,
      fails: 1,
      rolls: [6, 1, 1],
    });

    // 未传 state（或无 ploy）时保持原结果。
    const plain = rollDefenceDice(target, PARAMS, BASE_DEFENCE_MODS, () => [6, 1, 1]);
    expect(plain).toMatchObject({ normals: 0, criticals: 1, fails: 2 });
  });

  it("无 critical success 时不转换（含仅 cover normal 的情形）", () => {
    const state = defenceState();
    expect(defenceRoll(state, [5, 1, 1])).toMatchObject({
      normals: 1,
      criticals: 0,
      fails: 2,
    });
    // cover 直接保留的 normal 不是 critical（3 颗骰池，cover 保留 1 颗后掷 2 颗 [1,1]）。
    expect(defenceRoll(state, [1, 1], { ...BASE_DEFENCE_MODS, inCover: true })).toMatchObject({
      normals: 1,
      criticals: 0,
      coverNormals: 1,
      fails: 2,
    });
  });

  it("无 fail 时不转换", () => {
    const state = defenceState();
    expect(defenceRoll(state, [6, 5, 4])).toMatchObject({
      normals: 2,
      criticals: 1,
      fails: 0,
    });
  });

  it("目标非 ready、缺 LEGIONARY/TZEENTCH、未用 ploy 或仅敌方使用时均不转换", () => {
    const cases: GameState[] = [
      defenceState({}, { activationState: "expended" }),
      defenceState({}, { keywords: ["LEGIONARY", "CHAOS"] }),
      defenceState({}, { keywords: ["CHAOS", "TZEENTCH"] }),
      defenceState({ gambitsUsed: { alpha: ["fickle_fates"], beta: [] } }),
      defenceState({ gambitsUsed: { alpha: [], beta: [] } }),
    ];
    for (const state of cases) {
      expect(defenceRoll(state, [6, 1, 1])).toMatchObject({
        normals: 0,
        criticals: 1,
        fails: 2,
      });
    }
  });

  it("端到端射击：保留 fail 为 normal 后全部挡下（3 伤害 → 0 伤害）", () => {
    const withPloy = defenceState();
    const boosted = resolveShootSequence(
      withPloy,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 1, 1], [6, 1, 1]),
    );
    expect(boosted.attack.normals).toBe(2);
    expect(boosted.attack.criticals).toBe(0);
    expect(boosted.defence).toMatchObject({ normals: 1, criticals: 1, fails: 1 });
    expect(boosted.blocked).toEqual({ normals: 2, criticals: 0 });
    expect(boosted.unblocked).toEqual({ normals: 0, criticals: 0 });
    expect(boosted.totalDamageToTarget).toBe(0);

    const plainState = defenceState({ gambitsUsed: { alpha: [], beta: [] } });
    const plain = resolveShootSequence(
      plainState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 1, 1], [6, 1, 1]),
    );
    expect(plain.defence).toMatchObject({ normals: 0, criticals: 1, fails: 2 });
    expect(plain.unblocked).toEqual({ normals: 1, criticals: 0 });
    expect(plain.totalDamageToTarget).toBe(3);
  });
});

describe("Stage 53 数据与兼容性（§58）", () => {
  it("两条 ploy 登记新效果；Fickle Fates 原文不含误归入的 Quicksilver Speed 句子", () => {
    const blood = LEGIONARY_PLOYS.find((p) => p.id === "blood_for_the_blood_god")!;
    expect(blood.implemented).toBe(true);
    expect(blood.effects).toEqual([
      "non_khorne_first_strike_dmg_plus_1_cap_7",
      "khorne_melee_dmg_plus_1_cap_7",
    ]);
    const fickle = LEGIONARY_PLOYS.find((p) => p.id === "fickle_fates")!;
    expect(fickle.implemented).toBe(true);
    expect(fickle.effects).toEqual([
      "grant_balanced_or_relentless_vs_ready",
      "tzeentch_retain_fail_as_normal_on_crit",
    ]);
    expect(fickle.text.split("\n")).toHaveLength(2);
    expect(fickle.text).not.toContain("cumulative with being injured");
    expect(fickle.text).toContain("ready friendly LEGIONARY TZEENTCH operative");
    const quicksilver = LEGIONARY_PLOYS.find((p) => p.id === "quicksilver_speed")!;
    expect(quicksilver.text).toContain(
      "In all cases for this ploy, this isn't cumulative with being injured.",
    );
    expect(ployDisplayName("legionaries", "fickle_fates")).toBe("FICKLE FATES");
    expect(ployDisplayName("legionaries", "blood_for_the_blood_god")).toBe(
      "BLOOD FOR THE BLOOD GOD",
    );

    expect(LEGIONARY_PLOYS.filter((p) => p.implemented).map((p) => p.id)).toEqual([
      "blood_for_the_blood_god",
      "implacable",
      "quicksilver_speed",
      "fickle_fates",
      "unending_bloodshed",
      "mutability_and_change",
      "malignant_aura",
      "sickening_captivation",
    ]);
    expect(LEGIONARY_PLOYS.every((p) => p.implemented && p.effects.length > 0)).toBe(true);
  });

  it("冻结旧回放 133 步终局哈希保持不变", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./fixtures/legacy-open-play-replay.json", import.meta.url), "utf8"),
    ) as { seed: string; log: ReplayLog };
    const initial = createOpenPlayGame({
      seed: fixture.seed,
      alpha: alphaRoster(),
      beta: betaRoster(),
      baseRadiusIn: 1,
      // Stage 68 §75：冻结回放为历史口径，显式关闭 LEGIONARIES 数据卡专属能力（不写键）。
      legionaryAbilities: false,
    });
    const log = parse(JSON.stringify(fixture.log), KT3_PARAMS.edition);
    const first = replayGame(initial, log, KT3_PARAMS);
    expect(first.steps).toHaveLength(133);
    expect(stateHash(first.state)).toBe(
      "2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32",
    );
  });
});
