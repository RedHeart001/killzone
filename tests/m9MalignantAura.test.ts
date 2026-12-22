import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import { firefightPloy, shoot } from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import { resolveShoot, resolveShootSequence } from "../src/engine/combat";
import { commit as commitRaw, findOperative } from "../src/engine/engine";
import { commitSettled as commit, commitSettledWithSteps } from "./rollWindowHelpers";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { actionSpecOf, legalActionsFor } from "../src/ui/engineBridge";
import {
  actionCostText,
  buildActionBar,
  describeAction,
} from "../src/ui/viewModel";
import { PARAMS, TEST_BOLTGUN, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 58（§63）：MALIGNANT AURA（[LG] p.8）
 * - 不是独立的 firefight_ploy，而是当前激活/反制中的 LEGIONARY NURGLE 干员 Shoot 变体；
 *   额外 1CP，成功后才扣费并写 `firefightPloysUsed`，每 TP 每方一次。
 * - 本动作内逐目标判断：敌方目标与攻击方 `baseGap <= 3"` 时，远程武器追加 Piercing 1；
 *   主目标与 Blast/Torrent 次要目标分别判定，超过 3" 不生效。
 * - 新 ActionSpec 可选键仅在使用时写入；AI 候选枚举器不生成该变体，旧状态/回放保持兼容。
 */

const BASE_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];
const NURGLE = [...BASE_KEYWORDS, "NURGLE"];
const TZEENTCH = [...BASE_KEYWORDS, "TZEENTCH"];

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

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => {
      const patch = patches[op.id];
      return patch ? { ...op, ...patch } : op;
    }),
  };
}

function auraState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({ cp: { alpha: 2, beta: 2 }, ...over });
  const merged: Record<string, Partial<Operative>> = { ...patches };
  const defaults: Record<string, Partial<Operative>> = {
    a1: { keywords: [...NURGLE], position: { x: 4, y: 2 } },
    // 基座半径各 1"：中心距 4" ⇒ baseGap 2"；默认主目标在光环范围内。
    b1: { position: { x: 8, y: 2 } },
    b2: { position: { x: 26, y: 20 } },
  };
  for (const id of Object.keys(defaults)) {
    merged[id] = { ...defaults[id], ...(patches[id] ?? {}) };
  }
  return patchOps(base, merged);
}

function commitOk(state: GameState, action: Action) {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function isAuraShoot(action: Action): boolean {
  const spec = actionSpecOf(action);
  return action.kind === "shoot" && spec?.kind === "shoot" && spec.malignantAura === true;
}

function shootTargetId(action: Action): string | undefined {
  const spec = actionSpecOf(action);
  return spec?.kind === "shoot" ? spec.targetId : undefined;
}

function auraAction(targetId = "b1", id = `rule:malignantAura:test:${targetId}`): Action {
  return shoot("a1", targetId, PARAMS, id, {
    weaponId: TEST_BOLTGUN.id,
    malignantAura: true,
  });
}

describe("Stage 58 MALIGNANT AURA 数据、候选与成本（§63，[LG] p.8）", () => {
  it("数据已接入；UI 同时提供普通 Shoot 与光环 Shoot，独立 ploy 与 AI 变体均不出现", () => {
    const ploy = LEGIONARY_PLOYS.find((p) => p.id === "malignant_aura")!;
    expect(ploy.implemented).toBe(true);
    expect(ploy.effects).toEqual(["nurgle_shoot_within_3_piercing_1"]);
    expect(ploy.source).toBe("[LG] p.8");

    const state = auraState();
    const legal = legalActionsFor(state, PARAMS);
    const aura = legal.filter(isAuraShoot);
    const ordinary = legal.filter((a) => a.kind === "shoot" && !isAuraShoot(a));
    expect(ordinary).toHaveLength(2);
    expect(aura).toHaveLength(2);
    expect(
      aura.map((a) => {
        const spec = actionSpecOf(a);
        return spec?.kind === "shoot" ? spec.targetId : "";
      }),
    ).toEqual(["b1", "b2"]);
    expect(aura.every((a) => a.cpReason === "firefight_ploy")).toBe(true);
    expect(aura.every((a) => a.cost.ap === PARAMS.apCost.shoot)).toBe(true);
    expect(aura.every((a) => a.cost.cp === PARAMS.ployCostCp)).toBe(true);
    expect(enumerateCandidates(state, PARAMS).some(isAuraShoot)).toBe(false);
    expect(
      legal.some((a) => {
        const spec = actionSpecOf(a);
        return a.kind === "firefight_ploy" && spec?.kind === "firefight_ploy" && spec.ployId === "malignant_aura";
      }),
    ).toBe(false);

    const chosen = aura.find((a) => shootTargetId(a) === "b1")!;
    expect(actionSpecOf(chosen)).toEqual({
      id: "rule:malignantAura:a1:b1:boltgun",
      kind: "shoot",
      actorId: "a1",
      targetId: "b1",
      weaponId: "boltgun",
      malignantAura: true,
    });
    expect(describeAction(chosen, state, PARAMS)).toContain("MALIGNANT AURA");
    expect(describeAction(chosen, state, PARAMS)).toContain("b1");
    expect(actionCostText(chosen, state, PARAMS)).toBe(
      `${PARAMS.apCost.shoot}AP + ${PARAMS.ployCostCp}CP`,
    );

    const bar = buildActionBar(state, PARAMS, legal, null, null);
    const attack = bar.sections.find((s) => s.id === "attack")!;
    const option = attack.options.find((o) => o.action.id === chosen.id)!;
    expect(option.label).toContain("MALIGNANT AURA");
    expect(option.costText).toBe(`${PARAMS.apCost.shoot}AP + ${PARAMS.ployCostCp}CP`);
  });

  it("合法变体在 apply 成功后扣 1CP、写 firefight_ploy 台账与每 TP 记录；原状态不变", () => {
    const initial = auraState({ rng: { seed: "m9-malignant-aura-commit", drawn: 0 } });
    const beforeHash = stateHash(initial);
    const played = commitOk(initial, auraAction());

    expect(played.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(played.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -PARAMS.ployCostCp, reason: "firefight_ploy" },
    ]);
    expect(played.state.firefightPloysUsed).toEqual({ alpha: ["malignant_aura"], beta: [] });
    expect(played.step.actionKind).toBe("shoot");
    expect(played.step.cost).toEqual({ ap: PARAMS.apCost.shoot, cp: PARAMS.ployCostCp });
    expect(played.step.action).toEqual({
      id: "rule:malignantAura:test:b1",
      kind: "shoot",
      actorId: "a1",
      targetId: "b1",
      weaponId: "boltgun",
      malignantAura: true,
    });
    const a1 = findOperative(played.state, "a1")!;
    expect(a1.aplSpent).toBe(PARAMS.apCost.shoot);
    expect(a1.actionsUsed.has("shoot")).toBe(true);
    expect(a1.weaponsUsed).toEqual(["boltgun"]);

    expect(stateHash(initial)).toBe(beforeHash);
    expect(initial.cp).toEqual({ alpha: 2, beta: 2 });
    expect("firefightPloysUsed" in initial).toBe(false);
    expect(findOperative(initial, "a1")!.aplSpent).toBe(0);
  });

  it("独立 firefight_ploy 明确拒绝；本 TP 已用时候选消失且再次提交不改状态", () => {
    const state = auraState();
    const standalone = commit(state, firefightPloy("alpha", "malignant_aura", PARAMS), ctx);
    expect(standalone).toMatchObject({ ok: false, reason: "illegal" });
    if (!standalone.ok) {
      expect(standalone.hash).toBe(stateHash(state));
      expect(standalone.detail).toContain("Shoot");
    }

    const used = auraState({ firefightPloysUsed: { alpha: ["malignant_aura"], beta: [] } });
    expect(legalActionsFor(used, PARAMS).some(isAuraShoot)).toBe(false);
    const again = commit(used, auraAction(), ctx);
    expect(again).toMatchObject({ ok: false, reason: "illegal" });
    if (!again.ok) {
      expect(again.hash).toBe(stateHash(used));
      expect(again.detail).toContain("Malignant Aura");
    }
    expect(used.cp).toEqual({ alpha: 2, beta: 2 });
  });

  it("关键词、当前激活者、阶段、guardWindow、pendingMove 与 CP 不足均被同一入口拒绝", () => {
    const cases: Array<[string, GameState]> = [
      ["非 NURGLE", auraState({}, { a1: { keywords: [...TZEENTCH] } })],
      [
        "非当前激活者",
        auraState(
          { activeOperativeId: "a2" },
          { a2: { activationStarted: true, order: "engage" } },
        ),
      ],
      [
        "Strategy 子阶段",
        auraState({ subPhase: "strategy", strategyStep: "gambits", activeOperativeId: null }),
      ],
      ["Guard 窗口", auraState({ guardWindow: "beta" })],
      [
        "剩余移动",
        auraState({ pendingMove: { actorId: "a1", kind: "reposition", allowanceIn: 6, movedIn: 2 } }),
      ],
      ["CP 不足", auraState({ cp: { alpha: 0, beta: 2 } })],
    ];

    for (const [name, state] of cases) {
      expect(legalActionsFor(state, PARAMS).some(isAuraShoot), name).toBe(false);
      const rejected = commit(state, auraAction(), ctx);
      expect(rejected, name).toMatchObject({ ok: false, reason: "illegal" });
      if (!rejected.ok) expect(rejected.hash, name).toBe(stateHash(state));
    }
  });

  it("反制中的 NURGLE Shoot 仍可使用：扣 CP、写记录，但不扣反制干员 AP", () => {
    const state = auraState(
      { counteracting: true },
      { a1: { activationState: "expended" } },
    );
    const legal = legalActionsFor(state, PARAMS);
    const action = legal.find((a) => isAuraShoot(a) && shootTargetId(a) === "b1");
    expect(action).toBeDefined();
    const played = commitOk(state, action!);
    expect(played.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(played.state.firefightPloysUsed).toEqual({ alpha: ["malignant_aura"], beta: [] });
    expect(played.step.cost).toEqual({ ap: 1, cp: PARAMS.ployCostCp });
    expect(findOperative(played.state, "a1")!.aplSpent).toBe(0);
    expect(findOperative(played.state, "a1")!.counteractedThisTp).toBe(true);
  });
});

describe("Stage 58 MALIGNANT AURA 逐目标结算（§63）", () => {
  it("baseGap 3″ 边界内临时 Piercing 1；超过 3″ 防御骰池与伤害保持原样", () => {
    const within = resolveShootSequence(
      auraState(),
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [3, 3]),
      { malignantAura: true },
    );
    expect(within.malignantAura).toBe(true);
    expect(within.attack.normals).toBe(4);
    expect(within.defence!.rolls).toHaveLength(2);
    expect(within.totalDamageToTarget).toBe(6);

    // 中心距 5" − 两个 1" 基座半径 = baseGap 3"，边界仍生效。
    const boundary = resolveShootSequence(
      auraState({}, { b1: { position: { x: 9, y: 2 } } }),
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [3, 3]),
      { malignantAura: true },
    );
    expect(boundary.malignantAura).toBe(true);
    expect(boundary.defence!.rolls).toHaveLength(2);

    const beyond = resolveShootSequence(
      auraState({}, { b1: { position: { x: 9.01, y: 2 } } }),
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [3, 3, 3]),
      { malignantAura: true },
    );
    expect("malignantAura" in beyond).toBe(false);
    expect(beyond.defence!.rolls).toHaveLength(3);
    expect(beyond.totalDamageToTarget).toBe(3);
  });

  it("Torrent 主/次要目标各自测距：近目标减 1 防御骰，远目标不减", () => {
    const torrent: Weapon = {
      ...TEST_BOLTGUN,
      id: "torrent_2_test",
      rules: [{ type: "torrent", x: 2 }],
    };
    // a1→b1 baseGap 2"；a1→b2 baseGap 4"；b1 与 b2 足够近，可作为 Torrent 2 次要目标。
    const state = auraState({}, { b2: { position: { x: 10, y: 2 } } });
    const result = resolveShoot(
      state,
      "a1",
      "b1",
      torrent,
      PARAMS,
      scripted([3, 3, 3, 3], [3, 3], [3, 3, 3, 3], [3, 3, 3]),
      { secondaryTargetIds: ["b2"], malignantAura: true },
    );
    expect(result.primary.malignantAura).toBe(true);
    expect(result.primary.defence!.rolls).toHaveLength(2);
    expect(result.primary.totalDamageToTarget).toBe(6);
    expect(result.secondary).toHaveLength(1);
    expect(result.secondary[0]!.targetId).toBe("b2");
    expect("malignantAura" in result.secondary[0]!).toBe(false);
    expect(result.secondary[0]!.defence!.rolls).toHaveLength(3);
    expect(result.secondary[0]!.totalDamageToTarget).toBe(3);
  });

  it("与已有 Piercing 按既有规则扫描累加；Implacable 仍把 Piercing 1 转为 Piercing Crits 1", () => {
    const piercing1: Weapon = {
      ...TEST_BOLTGUN,
      id: "piercing_1_aura_test",
      rules: [{ type: "piercing", x: 1 }],
    };
    const stacked = resolveShootSequence(
      auraState(),
      "a1",
      "b1",
      piercing1,
      PARAMS,
      scripted([3, 3, 3, 3], [3]),
      { malignantAura: true },
    );
    // 武器原有 Piercing 1 + 光环 Piercing 1：3 颗防御骰只掷 1 颗。
    expect(stacked.malignantAura).toBe(true);
    expect(stacked.defence!.rolls).toHaveLength(1);
    expect(stacked.totalDamageToTarget).toBe(9);

    const implacable = auraState(
      { gambitsUsed: { alpha: [], beta: ["implacable"] } },
      { b1: { keywords: [...BASE_KEYWORDS] } },
    );
    const noCrit = resolveShootSequence(
      implacable,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 3, 3], [3, 3, 3]),
      { malignantAura: true },
    );
    expect(noCrit.malignantAura).toBe(true);
    expect(noCrit.attack.criticals).toBe(0);
    expect(noCrit.defence!.rolls).toHaveLength(3);

    const withCrit = resolveShootSequence(
      implacable,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([6, 3, 3, 3], [3, 3]),
      { malignantAura: true },
    );
    expect(withCrit.attack.criticals).toBe(1);
    expect(withCrit.defence!.rolls).toHaveLength(2);
  });
});

describe("Stage 58 MALIGNANT AURA 回放与快照（§63）", () => {
  it("ActionSpec 仅接受缺省或 true；重建、快照与整步重放保持同哈希", () => {
    const action = auraAction("b1", "rule:malignantAura:replay");
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    expect(checkActionSpec({ ...action.spec, malignantAura: false }).ok).toBe(false);
    expect(checkActionSpec({ ...action.spec, malignantAura: 1 }).ok).toBe(false);
    expect(checkActionSpec({ ...action.spec, malignantAura: "true" }).ok).toBe(false);
    expect(actionSpecOf(actionFromSpec(action.spec, PARAMS))).toEqual(action.spec);

    const legacySpec = {
      id: "shoot-legacy",
      kind: "shoot" as const,
      actorId: "a1",
      targetId: "b1",
      weaponId: "boltgun",
    };
    const legacyChecked = checkActionSpec(legacySpec);
    expect(legacyChecked.ok).toBe(true);
    if (legacyChecked.ok) expect("malignantAura" in legacyChecked.spec).toBe(false);
    expect(actionSpecOf(actionFromSpec(legacySpec, PARAMS))).toEqual(legacySpec);

    const initial = auraState({ rng: { seed: "m9-malignant-aura-replay", drawn: 0 } });
    const played = commitSettledWithSteps(initial, action, ctx);
    if (!played.ok) throw new Error(`动作应合法：${played.reason} / ${played.detail}`);
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    for (const step of played.steps) appendStep(replay, step);
    const restored = importSnapshot(exportSnapshot(played.state, replay, PARAMS), PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.state.firefightPloysUsed).toEqual({ alpha: ["malignant_aura"], beta: [] });
    expect(restored.replay.steps[0]!.action).toEqual(action.spec);
    const replayed = replayGame(initial, restored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(restored.state));
    expect(replayed.state.cp).toEqual({ alpha: 1, beta: 2 });
  });
});
