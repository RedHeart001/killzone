import { describe, expect, it } from "vitest";
import { AOD_WEAPONS } from "../src/data/angelsOfDeath";
import { charge, fallBack } from "../src/engine/actions";
import {
  tacticAllowsChargeInControlRange,
  tacticGrantsDueller,
  tacticIgnoresAplChanges,
  tacticReducesFallBackAp,
} from "../src/engine/chapterTactics";
import { resolveFight } from "../src/engine/combat";
import { actionCost, aplRemaining, commit, effectiveApl, findOperative } from "../src/engine/engine";
import type { ActionKind, GameState, Operative } from "../src/engine/types";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

/**
 * Stage 44（§49）：Chapter Tactics 第二批 —— MOBILE / DUELLER / RESOLUTE。
 *
 * 依据 [AOD] p.4–5（p.10 勘误版）：
 * - MOBILE：Fall Back 少花 1AP；可在敌方 control range 内 Charge 并可离开其 control range；
 * - DUELLER：近战/反击时每个 normal success 可挡 1 个未解决 critical（敌方武器无 Brutal 时）；
 * - RESOLUTE：忽略 APL 属性的改动；不受敌方 Shock 武器规则影响。
 *
 * 纪律：未选战规的干员行为不变；新字段仍只写 AOD 干员且选非空才写。
 */

function op(over: Partial<Operative> = {}): Operative {
  return {
    id: "a1",
    team: "alpha",
    deployed: true,
    position: { x: 4, y: 2 },
    baseRadius: 1,
    weapons: [AOD_WEAPONS.fists!, AOD_WEAPONS.chainsword!],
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

function mobileState(tactics?: string[]): GameState {
  const chapter = tactics ? { chapterTactics: tactics } : {};
  return makeDeployedState({
    operatives: [
      op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true, ...chapter }),
      op({ id: "a2", team: "alpha", position: { x: 20, y: 18 }, activationStarted: false }),
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 } }),
      op({ id: "b2", team: "beta", position: { x: 12, y: 2 } }),
    ],
  });
}

function duelState(attacker: Partial<Operative>, defender: Partial<Operative>): GameState {
  return makeDeployedState({
    operatives: [
      op({ id: "a1", team: "alpha", position: { x: 4, y: 2 }, activationStarted: true, ...attacker }),
      op({ id: "a2", team: "alpha", position: { x: 20, y: 18 }, activationStarted: false }),
      op({ id: "b1", team: "beta", position: { x: 6, y: 2 }, ...defender }),
      op({ id: "b2", team: "beta", position: { x: 28, y: 20 } }),
    ],
  });
}

/** 按调用顺序依次返回预设骰面（每侧各掷一次）。 */
function scriptedRoller(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call++];
    if (!batch || batch.length !== count) {
      throw new Error(`预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`);
    }
    return batch;
  };
}

describe("Stage 44 Chapter Tactics：MOBILE（§49）", () => {
  it("Fall Back 少花 1AP（2AP → 1AP），对照无战规仍 2AP；扣费与回放步成本一致", () => {
    // 对照：无 MOBILE
    const plain = mobileState();
    const plainProbe = fallBack("a1", { x: 1, y: 2 }, PARAMS, "fb-plain");
    expect(actionCost(plainProbe, plain, PARAMS)).toEqual({ ap: 2 });
    expect(tacticReducesFallBackAp(findOperative(plain, "a1")!)).toBe(false);
    const plainRes = commit(plain, plainProbe, ctx);
    expect(plainRes.ok, plainRes.ok ? "" : plainRes.detail).toBe(true);
    if (!plainRes.ok) return;
    expect(plainRes.step.cost).toEqual({ ap: 2 });
    expect(findOperative(plainRes.state, "a1")!.aplSpent).toBe(2);

    // 有 MOBILE：1AP
    const mobile = mobileState(["mobile"]);
    const probe = fallBack("a1", { x: 1, y: 2 }, PARAMS, "fb-mobile");
    expect(tacticReducesFallBackAp(findOperative(mobile, "a1")!)).toBe(true);
    expect(actionCost(probe, mobile, PARAMS)).toEqual({ ap: 1 });
    const res = commit(mobile, probe, ctx);
    expect(res.ok, res.ok ? "" : res.detail).toBe(true);
    if (!res.ok) return;
    expect(res.step.cost).toEqual({ ap: 1 });
    expect(findOperative(res.state, "a1")!.aplSpent).toBe(1);
    expect(findOperative(res.state, "a1")!.position).toEqual({ x: 1, y: 2 });
  });

  it("可在敌方 control range 内 Charge 并离开其 control range（仍须停在某名敌方 control range 内）", () => {
    // 对照：无 MOBILE，在 b1 的 control range 内不能 Charge
    const plain = mobileState();
    expect(tacticAllowsChargeInControlRange(findOperative(plain, "a1")!)).toBe(false);
    const plainRes = commit(plain, charge("a1", { x: 10, y: 2 }, PARAMS, "ch-plain"), ctx);
    expect(plainRes.ok).toBe(false);

    // 有 MOBILE：从 b1 的 control range（4,2 ↔ 6,2）Charge 到 b2 的 control range（10,2 ↔ 12,2）
    const mobile = mobileState(["mobile"]);
    expect(tacticAllowsChargeInControlRange(findOperative(mobile, "a1")!)).toBe(true);
    const okRes = commit(mobile, charge("a1", { x: 10, y: 2 }, PARAMS, "ch-ok"), ctx);
    expect(okRes.ok, okRes.ok ? "" : okRes.detail).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.step.cost).toEqual({ ap: 1 });
    const moved = findOperative(okRes.state, "a1")!;
    expect(moved.position).toEqual({ x: 10, y: 2 });
    expect(moved.aplSpent).toBe(1);

    // 仍然必须停在至少一名敌方 control range 内（普通 Charge 要求不变）
    const badDest = charge("a1", { x: 4, y: 10 }, PARAMS, "ch-bad-dest");
    expect(badDest.canExecute(mobile, ctx)).toBe(false);
    expect(commit(mobile, badDest, ctx).ok).toBe(false);
  });
});

describe("Stage 44 Chapter Tactics：DUELLER（§49）", () => {
  const fists = AOD_WEAPONS.fists!;
  const chainsword = AOD_WEAPONS.chainsword!;
  const powerFist = AOD_WEAPONS.power_fist!;

  it("近战/反击时 normal success 可 1 挡 1 挡掉 critical（敌方武器无 Brutal）", () => {
    // 攻击方 a1 5 血，掷出 [3,2,2,1] → 1 normal；防守方 b1 掷出 [6,2,2,1,1] → 1 critical（dmgCrit 5 足以击杀 a1）
    const make = (attackerTactics?: string[]) =>
      duelState(
        {
          woundsMax: 5,
          woundsCurrent: 5,
          ...(attackerTactics ? { chapterTactics: attackerTactics } : {}),
        },
        {},
      );

    // 无 DUELLER：挡不了 critical → 先打 3 伤，随后被 critical 击杀
    const plain = resolveFight(
      make(),
      "a1",
      "b1",
      fists,
      chainsword,
      PARAMS,
      scriptedRoller([3, 2, 2, 1], [6, 2, 2, 1, 1]),
    );
    expect(plain.log.some((step) => step.action === "block")).toBe(false);
    expect(plain.damageToAttacker).toBe(5);
    expect(plain.damageToDefender).toBe(3);
    expect(findOperative(make(), "a1")!.chapterTactics).toBeUndefined();

    // 有 DUELLER：用 1 个 normal 挡掉 1 个 critical → 双方无伤
    const state = make(["dueller"]);
    expect(tacticGrantsDueller(findOperative(state, "a1")!)).toBe(true);
    const duel = resolveFight(
      state,
      "a1",
      "b1",
      fists,
      chainsword,
      PARAMS,
      scriptedRoller([3, 2, 2, 1], [6, 2, 2, 1, 1]),
    );
    expect(duel.log[0]).toEqual({
      actor: "attacker",
      action: "block",
      die: "normal",
      blocked: "critical",
    });
    expect(duel.damageToAttacker).toBe(0);
    expect(duel.damageToDefender).toBe(0);
    // 挡完后双方骰子都耗尽，a1 仍存活 5 血
    expect(findOperative(state, "a1")!.woundsCurrent).toBe(5);
  });

  it("敌方武器带 Brutal 时 DUELLER 不能挡 critical", () => {
    // a1 有 DUELLER 5 血，掷出 [3,2,2,1] → 1 normal；b1 用 Power fist（Brutal）掷出 [6,1,1,1,1] → 1 critical（7 伤）
    const state = duelState(
      { woundsMax: 5, woundsCurrent: 5, chapterTactics: ["dueller"] },
      {},
    );
    const res = resolveFight(
      state,
      "a1",
      "b1",
      fists,
      powerFist,
      PARAMS,
      scriptedRoller([3, 2, 2, 1], [6, 1, 1, 1, 1]),
    );
    expect(res.log.some((step) => step.action === "block")).toBe(false);
    expect(res.log.map((step) => step.action)).toEqual(["strike", "strike"]);
    expect(res.damageToAttacker).toBe(7);
    expect(res.damageToDefender).toBe(3);
  });
});

describe("Stage 44 Chapter Tactics：RESOLUTE（§49）", () => {
  it("忽略 APL 属性的改动：Stun 与临时 APL 减少都不扣；对照无战规照常扣", () => {
    const afflicted = op({
      statuses: new Set<string>(["stunned"]),
      aplPenalties: [{ amount: 1, activationsRemaining: 2 }],
    });
    // 无 RESOLUTE：3 − 1（Stun）− 1（Breach APL −1）= 1
    expect(effectiveApl(afflicted)).toBe(1);
    expect(aplRemaining({ ...afflicted, aplSpent: 1 })).toBe(0);
    expect(tacticIgnoresAplChanges(afflicted)).toBe(false);

    // 有 RESOLUTE：忽略全部 APL 改动 = 3
    const resolute = { ...afflicted, chapterTactics: ["resolute"] };
    expect(tacticIgnoresAplChanges(resolute)).toBe(true);
    expect(effectiveApl(resolute)).toBe(3);
    expect(aplRemaining({ ...resolute, aplSpent: 1 })).toBe(2);
    expect(aplRemaining({ ...resolute, aplSpent: 3 })).toBe(0);
  });

  it("不受敌方 Shock 武器规则影响：敌方 critical 用 Shock 时不会弃掉自己的 normal success", () => {
    const hammer = AOD_WEAPONS.thunder_hammer!; // atk 5 hit 4+，带 Shock / Stun
    const fists = AOD_WEAPONS.fists!; // atk 4 hit 3+
    // a1 掷 [6,1,1,1,1] → 1 critical（6 伤）；b1 掷 [3,1,1,1] → 1 normal
    const make = (defenderTactics?: string[]) =>
      duelState(
        {},
        {
          ...(defenderTactics ? { chapterTactics: defenderTactics } : {}),
        },
      );

    // 无 RESOLUTE：Shock 弃掉 b1 的 normal → b1 无法反击，a1 不掉血
    const plain = resolveFight(
      make(),
      "a1",
      "b1",
      hammer,
      fists,
      PARAMS,
      scriptedRoller([6, 1, 1, 1, 1], [3, 1, 1, 1]),
    );
    expect(plain.log[0]).toEqual({ actor: "attacker", action: "strike", die: "critical", damage: 6, shockDiscard: "normal" });
    expect(plain.damageToAttacker).toBe(0);
    expect(plain.damageToDefender).toBe(6);

    // 有 RESOLUTE：Shock 不生效，b1 保留 normal 并反击 3 伤
    const resoluteState = make(["resolute"]);
    expect(tacticIgnoresAplChanges(findOperative(resoluteState, "b1")!)).toBe(true);
    const resolute = resolveFight(
      resoluteState,
      "a1",
      "b1",
      hammer,
      fists,
      PARAMS,
      scriptedRoller([6, 1, 1, 1, 1], [3, 1, 1, 1]),
    );
    expect(resolute.log[0]).toEqual({ actor: "attacker", action: "strike", die: "critical", damage: 6 });
    expect(resolute.log[1]).toEqual({ actor: "defender", action: "strike", die: "normal", damage: 3 });
    expect(resolute.damageToAttacker).toBe(3);
    expect(resolute.damageToDefender).toBe(6);
  });
});
