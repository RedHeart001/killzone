import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import { LEGIONARIES_TEAM } from "../src/data/teams";
import {
  chooseInitiative,
  dash,
  effectiveMoveIn,
  reposition,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { resolveFight, resolveShootSequence } from "../src/engine/combat";
import { cloneState, commit, enterTurningPoint } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, parse, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type { GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { effectiveHitStat } from "../src/engine/weapons";
import { ployDisplayName } from "../src/ui/engineBridge";
import { PARAMS, TEST_BOLTGUN, TEST_CHAINSWORD, ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 52（§57）：Legionaries 其余 Strategy ploy 效果
 * - IMPLACABLE（[LG] p.6, p.11）：射击友方 LEGIONARY 时 Piercing 1 → Piercing Crits 1；
 *   友方 LEGIONARY NURGLE 无视 Injured 的属性变化（含武器 Hit 与 Move）。
 * - QUICKSILVER SPEED（[LG] p.7, p.11）：本 TP 移动过的友方 LEGIONARY 近战时使敌方近战 Hit 变差 1；
 *   移动过的友方 LEGIONARY SLAANESH 被 6" 外射击时使敌方武器 Hit 变差 1；均不与 Injured 叠加。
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

function commitOk(state: GameState, action: ReturnType<typeof reposition>) {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function withOp(state: GameState, id: string, over: Partial<Operative>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => (op.id === id ? { ...op, ...over } : op)),
  };
}

const PIERCING_1_GUN: Weapon = {
  ...TEST_BOLTGUN,
  id: "piercing_1_gun",
  name: "Piercing 1 gun",
  rules: [{ type: "piercing", x: 1 }],
};

const PIERCING_2_GUN: Weapon = {
  ...TEST_BOLTGUN,
  id: "piercing_2_gun",
  name: "Piercing 2 gun",
  rules: [{ type: "piercing", x: 2 }],
};

describe("Stage 52 IMPLACABLE 第一段：Piercing 1 → Piercing Crits 1（§57，[LG] p.6, p.11）", () => {
  const implacableState = (over: Partial<GameState> = {}) =>
    makeDeployedState({ gambitsUsed: { alpha: [], beta: ["implacable"] }, ...over });

  it("射击友方 LEGIONARY 且无 critical：Piercing 1 不再减防御骰（3 颗而非 2 颗）", () => {
    // 攻击骰 [3,3,1,2]（Hit 3+）：2 normal、0 critical，2 颗失败。
    const boosted = resolveShootSequence(
      implacableState(),
      "a1",
      "b1",
      PIERCING_1_GUN,
      PARAMS,
      scripted([3, 3, 1, 2], [1, 1, 3]),
    );
    expect(boosted.attack.normals).toBe(2);
    expect(boosted.attack.criticals).toBe(0);
    // Piercing Crits 1 需要 critical 才生效，这里防御骰仍为 3 颗；[1,1,3] 只挡 1 颗 → 3 伤害
    expect(boosted.defence!.rolls).toHaveLength(3);
    expect(boosted.defence!.normals).toBe(1);
    expect(boosted.totalDamageToTarget).toBe(3);

    // 未使用 ploy：Piercing 1 恒定少 1 颗防御骰（2 颗）；[1,1] 均失败 → 2 normal 全中 = 6 伤害
    const plain = resolveShootSequence(
      makeDeployedState(),
      "a1",
      "b1",
      PIERCING_1_GUN,
      PARAMS,
      scripted([3, 3, 1, 2], [1, 1]),
    );
    expect(plain.defence!.rolls).toHaveLength(2);
    expect(plain.defence!.normals).toBe(0);
    expect(plain.totalDamageToTarget).toBe(6);
  });

  it("攻击方保有 critical 时 Piercing Crits 1 生效（减 1 颗防御骰），总伤害与旧 Piercing 1 相同", () => {
    // 攻击骰 [3,6,3,1]（Hit 3+）：2 normal + 1 critical。
    const result = resolveShootSequence(
      implacableState(),
      "a1",
      "b1",
      PIERCING_1_GUN,
      PARAMS,
      scripted([3, 6, 3, 1], [1, 1]),
    );
    expect(result.attack.criticals).toBe(1);
    expect(result.defence!.rolls).toHaveLength(2);
    // [1,1] 均失败 → 2×3 + 1×4 = 10
    expect(result.totalDamageToTarget).toBe(10);
  });

  it("只替换 Piercing 1：Piercing 2 仍恒定少 2 颗防御骰", () => {
    const result = resolveShootSequence(
      implacableState(),
      "a1",
      "b1",
      PIERCING_2_GUN,
      PARAMS,
      scripted([3, 3, 1, 2], [1]),
    );
    expect(result.attack.criticals).toBe(0);
    expect(result.defence!.rolls).toHaveLength(1);
    expect(result.totalDamageToTarget).toBe(6);
  });

  it("非 LEGIONARY 目标或非目标方使用 ploy 时不替换", () => {
    const nonLegionary = withOp(implacableState(), "b1", {
      keywords: ["CHAOS", "HERETIC ASTARTES"],
    });
    const r1 = resolveShootSequence(
      nonLegionary,
      "a1",
      "b1",
      PIERCING_1_GUN,
      PARAMS,
      scripted([3, 3, 1, 2], [1, 1]),
    );
    expect(r1.defence!.rolls).toHaveLength(2);
    expect(r1.totalDamageToTarget).toBe(6);

    const otherTeamUsed = makeDeployedState({
      gambitsUsed: { alpha: ["implacable"], beta: [] },
    });
    const r2 = resolveShootSequence(
      otherTeamUsed,
      "a1",
      "b1",
      PIERCING_1_GUN,
      PARAMS,
      scripted([3, 3, 1, 2], [1, 1]),
    );
    expect(r2.defence!.rolls).toHaveLength(2);
    expect(r2.totalDamageToTarget).toBe(6);
  });
});

describe("Stage 52 IMPLACABLE 第二段：LEGIONARY NURGLE 无视 Injured（§57，[LG] p.6, p.11）", () => {
  const injured = { woundsCurrent: 6 }; // 14 wounds 起始值的一半以下

  it("友方 LEGIONARY NURGLE 受伤后 Hit 与 Move 均不因 Injured 变差", () => {
    const state = withOp(
      makeDeployedState({ gambitsUsed: { alpha: ["implacable"], beta: [] } }),
      "a1",
      { ...injured, keywords: ["LEGIONARY", "CHAOS", "NURGLE"] },
    );
    const a1 = state.operatives.find((o) => o.id === "a1")!;
    expect(effectiveMoveIn(a1, PARAMS, state)).toBe(6);
    expect(effectiveMoveIn(a1, PARAMS)).toBe(4);
    expect(effectiveHitStat(a1, TEST_BOLTGUN, PARAMS, 0, 0, state)).toBe(3);
    expect(effectiveHitStat(a1, TEST_BOLTGUN, PARAMS, 0, 0)).toBe(4);

    // 实战射击也使用无 Injured 惩罚的 Hit 3+（4 颗 [3,3,3,3] 全中 → 12 伤害）。
    const shot = resolveShootSequence(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [1, 1, 1]),
    );
    expect(shot.attack.hitStat).toBe(3);
    expect(shot.attack.normals).toBe(4);
    expect(shot.totalDamageToTarget).toBe(12);

    const controlInjured = withOp(makeDeployedState(), "a1", {
      ...injured,
      keywords: ["LEGIONARY", "CHAOS", "NURGLE"],
    });
    const controlA1 = controlInjured.operatives.find((o) => o.id === "a1")!;
    expect(effectiveMoveIn(controlA1, PARAMS, controlInjured)).toBe(4);
    expect(effectiveHitStat(controlA1, TEST_BOLTGUN, PARAMS, 0, 0, controlInjured)).toBe(4);
  });

  it("非 NURGLE / 非 LEGIONARY / 非本队使用 ploy 时仍受 Injured 惩罚", () => {
    const cases: { keywords: string[]; gambits: { alpha: string[]; beta: string[] } }[] = [
      { keywords: ["LEGIONARY", "CHAOS"], gambits: { alpha: ["implacable"], beta: [] } },
      { keywords: ["NURGLE", "CHAOS"], gambits: { alpha: ["implacable"], beta: [] } },
      { keywords: ["LEGIONARY", "NURGLE"], gambits: { alpha: [], beta: ["implacable"] } },
      { keywords: ["LEGIONARY", "NURGLE"], gambits: { alpha: [], beta: [] } },
    ];
    for (const c of cases) {
      const state = withOp(
        makeDeployedState({ gambitsUsed: c.gambits }),
        "a1",
        { ...injured, keywords: c.keywords },
      );
      const a1 = state.operatives.find((o) => o.id === "a1")!;
      expect(effectiveMoveIn(a1, PARAMS, state)).toBe(4);
      expect(effectiveHitStat(a1, TEST_BOLTGUN, PARAMS, 0, 0, state)).toBe(4);
    }
  });
});

describe("Stage 52 QUICKSILVER SPEED（§57，[LG] p.7, p.11）", () => {
  const quicksilverBase = (over: Partial<GameState> = {}) =>
    makeDeployedState({
      gambitsUsed: { alpha: ["quicksilver_speed"], beta: [] },
      ...over,
    });

  /** 构造带 movedThisTp 的状态（仅用于直接测试战斗结算；正常由 commit 写入）。 */
  function withMoved(
    moved: { alpha?: string[]; beta?: string[] },
    over: Partial<GameState> = {},
  ): GameState {
    const base = makeDeployedState({
      gambitsUsed: {
        alpha: moved.alpha && moved.alpha.length > 0 ? ["quicksilver_speed"] : [],
        beta: moved.beta && moved.beta.length > 0 ? ["quicksilver_speed"] : [],
      },
      ...over,
    });
    return {
      ...base,
      movedThisTp: { alpha: moved.alpha ?? [], beta: moved.beta ?? [] },
    };
  }

  /** 近战夹具：a1 与 b1 进入 control range，a2/b2 远在天边不参与 assist。 */
  function meleeState(
    moved: { alpha?: string[]; beta?: string[] },
    over: Partial<GameState> = {},
    keywords: Record<string, string[]> = {},
  ): GameState {
    let state = withMoved(moved, over);
    state = withOp(state, "b1", { position: { x: 6, y: 2 } });
    for (const [id, kws] of Object.entries(keywords)) {
      state = withOp(state, id, { keywords: kws });
    }
    return state;
  }

  it("commit 移动动作后记录 movedThisTp；未用 quicksilver_speed 时绝不写该可选键", () => {
    const withPloy = quicksilverBase();
    const moved = commitOk(withPloy, reposition("a1", { x: 5, y: 2 }, PARAMS));
    expect(moved.state.movedThisTp).toEqual({ alpha: ["a1"], beta: [] });
    expect("movedThisTp" in withPloy).toBe(false);

    // Dash 同样算「进行了移动的动作」，且同一干员不重复记入。
    const dashed = commitOk(
      moved.state,
      dash("a1", { x: 5, y: 3 }, PARAMS, "dash:a1:after-reposition"),
    );
    expect(dashed.state.movedThisTp).toEqual({ alpha: ["a1"], beta: [] });

    const plain = makeDeployedState();
    const plainMoved = commitOk(plain, reposition("a1", { x: 5, y: 2 }, PARAMS));
    expect("movedThisTp" in plainMoved.state).toBe(false);
  });

  it("友方移动过的 LEGIONARY 近战：敌方近战武器 Hit 变差 1（3+ → 4+）", () => {
    const state = meleeState({ alpha: ["a1"] });
    const result = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      TEST_CHAINSWORD,
      PARAMS,
      scripted([6, 4, 4, 4, 4], [3, 3, 3, 3, 3]),
    );
    expect(result.attackerAttack.hitStat).toBe(3);
    // Hit 4+ 时 5 颗 [3] 全失败；对方只做普通近战攻击
    expect(result.defenderAttack.hitStat).toBe(4);
    expect(result.defenderAttack.normals).toBe(0);
    expect(result.defenderAttack.fails).toBe(5);

    const plain = resolveFight(
      meleeState({}),
      "a1",
      "b1",
      TEST_CHAINSWORD,
      TEST_CHAINSWORD,
      PARAMS,
      scripted([6, 4, 4, 4, 4], [3, 3, 3, 3, 3]),
    );
    expect(plain.defenderAttack.hitStat).toBe(3);
    expect(plain.defenderAttack.normals).toBe(5);
  });

  it("防御方移动过时反向生效：攻击方近战 Hit 变差 1", () => {
    const state = meleeState({ beta: ["b1"] });
    const result = resolveFight(
      state,
      "a1",
      "b1",
      TEST_CHAINSWORD,
      TEST_CHAINSWORD,
      PARAMS,
      scripted([3, 3, 3, 3, 3], [4, 4, 4, 4, 4]),
    );
    expect(result.attackerAttack.hitStat).toBe(4);
    expect(result.attackerAttack.normals).toBe(0);
    expect(result.attackerAttack.fails).toBe(5);
    expect(result.defenderAttack.hitStat).toBe(3);
    expect(result.defenderAttack.normals).toBe(5);
  });

  it("近战未触发情形：未移动 / 未用 ploy / 非 LEGIONARY / 远程射击；与 Injured 不叠加", () => {
    const hitStatOnDefence = (state: GameState) =>
      resolveFight(
        state,
        "a1",
        "b1",
        TEST_CHAINSWORD,
        TEST_CHAINSWORD,
        PARAMS,
        scripted([6, 4, 4, 4, 4], [3, 3, 3, 3, 3]),
      ).defenderAttack.hitStat;

    expect(hitStatOnDefence(meleeState({}))).toBe(3);

    const noPloy = {
      ...meleeState({ alpha: ["a1"] }),
      gambitsUsed: { alpha: [], beta: [] },
    };
    expect(hitStatOnDefence(noPloy)).toBe(3);

    expect(hitStatOnDefence(meleeState({ alpha: ["a1"] }, {}, { a1: ["CHAOS"] }))).toBe(3);

    // 移动过的非 SLAANESH LEGIONARY 被射击不触发（第一段只限近战）
    const shootState = withMoved({ alpha: ["a1"] });
    const shot = resolveShootSequence(
      shootState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [1, 1, 1]),
    );
    expect(shot.attack.hitStat).toBe(3);

    // 被变差一方已 Injured：只保留 Injured 的 +1（3+ → 4+），不叠成 5+
    const enemyInjured = withOp(meleeState({ alpha: ["a1"] }), "b1", { woundsCurrent: 6 });
    expect(hitStatOnDefence(enemyInjured)).toBe(4);
  });

  it("友方移动过的 LEGIONARY SLAANESH 被 6″ 外射击：敌方武器 Hit 变差 1", () => {
    // 默认位置：a1 (4,2) 与 b1 (20,20) 基座边缘距离远大于 6″。
    const farState = (moved: { beta?: string[] }) =>
      withOp(withMoved(moved), "b1", {
        keywords: ["LEGIONARY", "CHAOS", "SLAANESH"],
      });

    const result = resolveShootSequence(
      farState({ beta: ["b1"] }),
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [1, 1, 1]),
    );
    expect(result.attack.hitStat).toBe(4);
    expect(result.attack.normals).toBe(0);
    expect(result.attack.fails).toBe(4);
    expect(result.totalDamageToTarget).toBe(0);

    // 未移动时 Hit 3+：[3,3,3,3] 全中 → 12 伤害
    const plain = resolveShootSequence(
      farState({}),
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [1, 1, 1]),
    );
    expect(plain.attack.hitStat).toBe(3);
    expect(plain.attack.normals).toBe(4);
    expect(plain.totalDamageToTarget).toBe(12);
  });

  it("SLAANESH 远程规则边界：关键词 / 距离（恰好 6″ 不触发）/ 移动 / ploy / Injured 不叠加", () => {
    const checkHitStat = (
      keywords: string[],
      position: { x: number; y: number },
      opts: { moved?: string[]; gambitsUsed?: { alpha: string[]; beta: string[] }; attacker?: Partial<Operative> } = {},
    ) => {
      const moved = opts.moved ?? ["b1"];
      let state = withMoved({ beta: moved });
      if (opts.gambitsUsed) state = { ...state, gambitsUsed: opts.gambitsUsed };
      state = withOp(state, "b1", { keywords, position });
      if (opts.attacker) state = withOp(state, "a1", opts.attacker);
      return resolveShootSequence(
        state,
        "a1",
        "b1",
        TEST_BOLTGUN,
        PARAMS,
        scripted([3, 3, 3, 3], [1, 1, 1]),
      ).attack.hitStat;
    };

    const slaaneshFar = { x: 20, y: 20 };
    expect(checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], slaaneshFar)).toBe(4);
    expect(checkHitStat(["LEGIONARY", "CHAOS"], slaaneshFar)).toBe(3);
    expect(checkHitStat(["SLAANESH", "CHAOS"], slaaneshFar)).toBe(3);
    expect(checkHitStat(["LEGIONARY", "CHAOS", "TZEENTCH"], slaaneshFar)).toBe(3);

    // a1 在 (4,2)；基座边缘距离 = 圆心距 − 2（双方半径各 1"）。
    // (10,2) → 4″ 内；(4,10) → 恰好 6″（不触发）；(4,11) → 7″（触发）。
    expect(checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], { x: 10, y: 2 })).toBe(3);
    expect(checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], { x: 4, y: 10 })).toBe(3);
    expect(checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], { x: 4, y: 11 })).toBe(4);

    expect(checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], slaaneshFar, { moved: [] })).toBe(3);
    expect(
      checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], slaaneshFar, {
        gambitsUsed: { alpha: [], beta: [] },
      }),
    ).toBe(3);
    // 攻击方 Injured：只 +1（Hit 3+ → 4+），不叠成 5+
    expect(
      checkHitStat(["LEGIONARY", "CHAOS", "SLAANESH"], slaaneshFar, {
        attacker: { woundsCurrent: 6 },
      }),
    ).toBe(4);
  });

  it("enterTurningPoint 与 chooseInitiative 仅在键存在时清除 movedThisTp", () => {
    const withKey = moveOnce();
    expect(withKey.movedThisTp).toEqual({ alpha: ["a1"], beta: [] });
    const next = cloneState(withKey);
    enterTurningPoint(next, 2);
    expect("movedThisTp" in next).toBe(false);

    const legacy = makeDeployedState();
    const legacyNext = cloneState(legacy);
    enterTurningPoint(legacyNext, 2);
    expect("movedThisTp" in legacyNext).toBe(false);

    const decide = {
      ...cloneState(withKey),
      tp: 2,
      subPhase: "strategy" as const,
      strategyStep: "decide" as const,
      initiativeDecider: "alpha",
      initiative: "beta",
      activeTeam: "alpha",
      activeOperativeId: null,
    };
    const chosen = commitOk(decide, chooseInitiative("alpha", "beta", KT3_PARAMS));
    expect("movedThisTp" in chosen.state).toBe(false);
    expect(chosen.state.gambitsUsed).toEqual({ alpha: [], beta: [] });

    const legacyDecide = {
      ...makeDeployedState(),
      tp: 2,
      subPhase: "strategy" as const,
      strategyStep: "decide" as const,
      initiativeDecider: "alpha",
      initiative: "beta",
      activeTeam: "alpha",
      activeOperativeId: null,
    };
    const legacyChosen = commitOk(legacyDecide, chooseInitiative("alpha", "beta", KT3_PARAMS));
    expect("movedThisTp" in legacyChosen.state).toBe(false);
  });

  it("快照：movedThisTp 往返一致、旧状态无键哈希不变、非法形状被拒", () => {
    const initial = quicksilverBase({ rng: { seed: "stage52-moved-snapshot", drawn: 0 } });
    const played = commitOk(initial, reposition("a1", { x: 5, y: 2 }, PARAMS));
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    appendStep(replay, played.step);
    const raw = exportSnapshot(played.state, replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.state.movedThisTp).toEqual({ alpha: ["a1"], beta: [] });

    const replayed = replayGame(initial, restored.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(restored.state));

    const legacy = makeDeployedState();
    const legacyRaw = exportSnapshot(
      legacy,
      createReplay(legacy.rng.seed, legacy.edition),
      KT3_PARAMS,
    );
    const legacyRestored = importSnapshot(legacyRaw, KT3_PARAMS.edition, KT3_PARAMS);
    expect("movedThisTp" in legacyRestored.state).toBe(false);
    expect(stateHash(legacyRestored.state)).toBe(stateHash(legacy));

    const badMissing = {
      ...played.state,
      movedThisTp: { alpha: ["a1"] },
    };
    expect(() => exportSnapshot(badMissing, replay, KT3_PARAMS)).toThrow(SnapshotError);
    expect(() => exportSnapshot(badMissing, replay, KT3_PARAMS)).toThrow(
      /state\.movedThisTp.*beta/,
    );
    const badExtra = {
      ...played.state,
      movedThisTp: { alpha: ["a1"], beta: [], gamma: [] },
    };
    expect(() => exportSnapshot(badExtra, replay, KT3_PARAMS)).toThrow(/未知阵营 gamma/);
    const badType = {
      ...played.state,
      movedThisTp: { alpha: "a1", beta: [] } as unknown as GameState["movedThisTp"],
    };
    expect(() => exportSnapshot(badType, replay, KT3_PARAMS)).toThrow(/movedThisTp/);
    const badEntry = {
      ...played.state,
      movedThisTp: { alpha: [1], beta: [] } as unknown as GameState["movedThisTp"],
    };
    expect(() => exportSnapshot(badEntry, replay, KT3_PARAMS)).toThrow(SnapshotError);
  });
});

function moveOnce(): GameState {
  const state = makeDeployedState({
    gambitsUsed: { alpha: ["quicksilver_speed"], beta: [] },
  });
  const result = commit(state, reposition("a1", { x: 5, y: 2 }, PARAMS), ctx);
  if (!result.ok) throw new Error("reposition 应合法");
  return result.state;
}

describe("Stage 52 数据与兼容性（§57）", () => {
  it("IMPLACABLE 与 QUICKSILVER SPEED 已标记 implemented 并登记 effects；Stage 58 后仅剩 1 条未接入", () => {
    expect(LEGIONARY_PLOYS.filter((p) => p.implemented).map((p) => p.id)).toEqual([
      "blood_for_the_blood_god",
      "implacable",
      "quicksilver_speed",
      "fickle_fates",
      "mutability_and_change",
      "malignant_aura",
      "sickening_captivation",
    ]);
    for (const id of ["implacable", "quicksilver_speed"]) {
      const ploy = LEGIONARY_PLOYS.find((p) => p.id === id)!;
      expect(ploy.implemented).toBe(true);
      expect(ploy.effects.length).toBeGreaterThan(0);
      expect(ployDisplayName("legionaries", id)).toBe(ploy.name);
    }
    for (const id of ["unending_bloodshed"]) {
      const ploy = LEGIONARY_PLOYS.find((p) => p.id === id)!;
      expect(ploy.implemented).toBe(false);
      expect(ploy.effects).toEqual([]);
      expect(ployDisplayName("legionaries", id)).toContain("效果未接入");
    }
    expect(ployDisplayName("legionaries", "malignant_aura")).toBe("MALIGNANT AURA");
    expect(LEGIONARIES_TEAM.ploys?.length).toBe(8);
  });

  it("冻结旧回放 133 步终局哈希保持不变（movedThisTp 不在旧状态中出现）", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./fixtures/legacy-open-play-replay.json", import.meta.url), "utf8"),
    ) as { seed: string; log: ReplayLog };
    const initial = createOpenPlayGame({
      seed: fixture.seed,
      alpha: alphaRoster(),
      beta: betaRoster(),
      baseRadiusIn: 1,
    });
    const log = parse(JSON.stringify(fixture.log), KT3_PARAMS.edition);
    const first = replayGame(initial, log, KT3_PARAMS);
    expect(first.steps).toHaveLength(133);
    expect(stateHash(first.state)).toBe(
      "2f274979442ca96b2ec99e0ce92f2979234ca2f95fd418ed9370c14c91f86f32",
    );
    expect("movedThisTp" in first.state).toBe(false);
  });
});
