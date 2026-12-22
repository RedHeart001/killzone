import { describe, expect, it } from "vitest";
import { observe } from "../src/ai/observation";
import { attackExpectation } from "../src/ai/utility";
import { ANGEL_OF_DEATH_PLOYS } from "../src/data/ploys";
import { strategicGambit } from "../src/engine/actions";
import { effectiveMoveIn } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { rollAttackDice } from "../src/engine/combat";
import { commit, enterTurningPoint, findOperative } from "../src/engine/engine";
import { effectiveHitStat } from "../src/engine/weapons";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { GameState, Operative, ReplayLog } from "../src/engine/types";
import { legalActionsFor, ployDisplayName } from "../src/ui/engineBridge";
import { actionCostText, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 62（§68）：Angels of Death `AND THEY SHALL KNOW NO FEAR`（[AOD] p.6）
 * - Strategy ploy（1CP）：友方 ANGEL OF DEATH 干员无视 Injured 的属性变化（含武器属性）；
 * - 接入 Move（effectiveMoveIn）、Hit（effectiveHitStat / 攻击骰）、Fight 的受伤判定；
 * - AI 观测 / 效用同口径；快照/重放/旧状态不变。
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function base(over: Partial<GameState> = {}, patches: Record<string, Partial<Operative>> = {}): GameState {
  const state = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "stage62-nofear", drawn: 0 },
    ...over,
  });
  return patchOps(state, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      // Injured：剩余伤口 < woundsMax/2（14 → 6）
      woundsCurrent: 6,
      ...(patches.a1 ?? {}),
    },
    a2: { keywords: [...AOD_KEYWORDS], ...(patches.a2 ?? {}) },
    b1: { keywords: [...LEG_KEYWORDS], ...(patches.b1 ?? {}) },
    ...Object.fromEntries(
      Object.entries(patches).filter(([id]) => !["a1", "a2", "b1"].includes(id)),
    ),
  });
}

const used = { alpha: ["and_they_shall_know_no_fear"], beta: [] as string[] };

describe("Stage 62 数据与 Strategy 使用（§68，[AOD] p.6）", () => {
  it("数据标记 implemented，描述/候选/成本正确；未接入的 AOD strategy ploy 不生成候选", () => {
    const ploy = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "and_they_shall_know_no_fear")!;
    expect(ploy.implemented).toBe(true);
    expect(ploy.effects).toEqual(["aod_ignore_injured_stat_changes"]);
    expect(ploy.source).toBe("[AOD] p.6");
    expect(ployDisplayName("angels_of_death", "and_they_shall_know_no_fear")).toBe(
      "AND THEY SHALL KNOW NO FEAR",
    );
    expect(ployDisplayName("angels_of_death", "wrath_of_vengeance")).toBe("WRATH OF VENGEANCE");

    const state = base({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const legal = legalActionsFor(state, PARAMS);
    const gambits = legal.filter((a) => a.kind === "strategic_gambit");
    // Stage 63 起 INDOMITUS 亦已接入；未接入的 combat_doctrine / adaptive_tactics 不出现
    const ids = gambits.map((a) =>
      a.spec?.kind === "strategic_gambit" ? a.spec.ployId : "",
    );
    // Stage 64 起 COMBAT DOCTRINE（3 种 Doctrine 变体）亦已接入；ADAPTIVE TACTICS 需要已选副战规才生成候选
    expect([...new Set(ids)].sort()).toEqual([
      "and_they_shall_know_no_fear",
      "combat_doctrine",
      "indomitus",
    ]);
    expect(ids.filter((id) => id === "combat_doctrine")).toHaveLength(3);
    const noFear = gambits.find(
      (a) => a.spec?.kind === "strategic_gambit" && a.spec.ployId === "and_they_shall_know_no_fear",
    )!;
    expect(actionCostText(noFear, state, PARAMS)).toBe("1CP");
    expect(describeAction(noFear, state, PARAMS)).toContain("AND THEY SHALL KNOW NO FEAR");
    // 缺少副 Chapter Tactic 的 AOD 阵营不生成 ADAPTIVE TACTICS 候选（由参数校验与引擎闸门共同保证）
    expect(ids).not.toContain("adaptive_tactics");
  });

  it("Strategy gambit 提交：扣 1CP、写 strategic_gambit 台账与 gambitsUsed、交换行动方；同 TP 再用被拒", () => {
    const initial = base({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const action = strategicGambit("alpha", "and_they_shall_know_no_fear", PARAMS);
    const res = commit(initial, action, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(res.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "strategic_gambit" },
    ]);
    expect(res.state.gambitsUsed).toEqual({
      alpha: ["and_they_shall_know_no_fear"],
      beta: [],
    });
    expect(res.state.activeTeam).toBe("beta");
    expect(res.state.gambitPassed).toEqual({ alpha: false, beta: false });

    const again = commit(
      { ...res.state, activeTeam: "alpha" },
      strategicGambit("alpha", "and_they_shall_know_no_fear", PARAMS),
      ctx,
    );
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.hash).toBe(stateHash({ ...res.state, activeTeam: "alpha" }));
  });
});

describe("Stage 62 Injured 忽略口径（§68）", () => {
  it("Injured 的 AOD 干员使用后 Move 与 Hit 恢复正常；未使用/非 AOD/敌方未使用仍受罚", () => {
    const injuredNoPloy = base({ gambitsUsed: { alpha: [], beta: [] } });
    const injuredWithPloy = base({ gambitsUsed: used });

    const a1Plain = findOperative(injuredNoPloy, "a1")!;
    const a1Buffed = findOperative(injuredWithPloy, "a1")!;
    // Move：Injured −2″（6 → 4），使用 ploy 后恢复 6″
    expect(effectiveMoveIn(a1Plain, PARAMS, injuredNoPloy)).toBe(4);
    expect(effectiveMoveIn(a1Buffed, PARAMS, injuredWithPloy)).toBe(6);
    // 不传 state 时保持旧口径
    expect(effectiveMoveIn(a1Buffed, PARAMS)).toBe(4);

    // Hit：Injured +1（3 → 4），使用 ploy 后恢复 3
    expect(effectiveHitStat(a1Plain, TEST_BOLTGUN, PARAMS, 0, 0, injuredNoPloy)).toBe(4);
    expect(effectiveHitStat(a1Buffed, TEST_BOLTGUN, PARAMS, 0, 0, injuredWithPloy)).toBe(3);
    const rolled = rollAttackDice(
      a1Buffed,
      TEST_BOLTGUN,
      PARAMS,
      () => [2, 3, 4, 5],
      0,
      0,
      injuredWithPloy,
    );
    expect(rolled.hitStat).toBe(3);
    const rolledPlain = rollAttackDice(
      a1Plain,
      TEST_BOLTGUN,
      PARAMS,
      () => [2, 3, 4, 5],
      0,
      0,
      injuredNoPloy,
    );
    expect(rolledPlain.hitStat).toBe(4);

    // 敌方 LEGIONARY 未使用 ploy：仍 Injured
    const enemyInjured = patchOps(injuredWithPloy, {
      b1: { woundsCurrent: 5, woundsMax: 14 },
    });
    expect(effectiveMoveIn(findOperative(enemyInjured, "b1")!, PARAMS, enemyInjured)).toBe(4);

    // 敌方 AOD 但 beta 未使用该 ploy：仍 Injured
    const betaAod = patchOps(base({ gambitsUsed: used }), {
      b1: { keywords: [...AOD_KEYWORDS], woundsCurrent: 5, woundsMax: 14 },
    });
    expect(effectiveMoveIn(findOperative(betaAod, "b1")!, PARAMS, betaAod)).toBe(4);

    // 旧路径（无 ploy 记录）保持原值
    expect(effectiveMoveIn(findOperative(injuredNoPloy, "a1")!, PARAMS)).toBe(4);
  });

  it("进入下一 TP 后 gambitsUsed 清空：Injured 惩罚恢复", () => {
    const state = base({ gambitsUsed: used });
    const next = structuredClone(state);
    enterTurningPoint(next, 2);
    expect(next.gambitsUsed).toEqual({ alpha: [], beta: [] });
    expect(effectiveMoveIn(findOperative(next, "a1")!, PARAMS, next)).toBe(4);
  });
});

describe("Stage 62 AI 观测与效用（§68）", () => {
  it("observe 给使用的 AOD 干员标 ignoresInjured；attackExpectation 按未受伤 Hit 估算", () => {
    const noPloy = base({ gambitsUsed: { alpha: [], beta: [] } });
    const withPloy = base({ gambitsUsed: used });

    const obsPlain = observe(noPloy, "alpha", [], PARAMS);
    const obsBuffed = observe(withPloy, "alpha", [], PARAMS);
    const plain = obsPlain.myOperatives.find((o) => o.id === "a1")!;
    const buffed = obsBuffed.myOperatives.find((o) => o.id === "a1")!;
    expect(plain.ignoresInjured).toBeUndefined();
    expect(buffed.ignoresInjured).toBe(true);
    // 敌方视图未使用该 ploy → 无标记
    expect(obsBuffed.enemyOperatives.every((o) => o.ignoresInjured === undefined)).toBe(true);

    // 未使用的受伤 AOD：Hit 变差 1 → normal 期望更少
    const plainExp = attackExpectation(plain, TEST_BOLTGUN, PARAMS, 0);
    const buffedExp = attackExpectation(buffed, TEST_BOLTGUN, PARAMS, 0);
    expect(buffedExp.normals).toBeGreaterThan(plainExp.normals);
    // 与健康干员同口径
    const healthyView = { ...buffed, woundsCurrent: 14, ignoresInjured: undefined };
    expect(buffedExp.normals).toBeCloseTo(attackExpectation(healthyView, TEST_BOLTGUN, PARAMS, 0).normals, 6);
  });
});

describe("Stage 62 快照与重放（§68）", () => {
  it("提交后快照往返哈希一致、replayGame 一致；旧状态不含新键", () => {
    const initial = base({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
      rng: { seed: "stage62-replay", drawn: 0 },
    });
    const action = strategicGambit("alpha", "and_they_shall_know_no_fear", PARAMS);
    const res = commit(initial, action, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const replay: ReplayLog = appendStep(createReplay(initial.rng.seed, initial.edition), res.step);
    const raw = exportSnapshot(res.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(res.state));
    expect(restored.state.gambitsUsed).toEqual({
      alpha: ["and_they_shall_know_no_fear"],
      beta: [],
    });
    const replayed = replayGame(initial, restored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(res.state));

    const fresh = makeDeployedState();
    expect("gambitsUsed" in fresh).toBe(true);
    expect(fresh.gambitsUsed).toEqual({ alpha: [], beta: [] });
    expect("ignoresInjured" in fresh).toBe(false);
  });
});
