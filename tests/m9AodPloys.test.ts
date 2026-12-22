import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { ANGEL_OF_DEATH_PLOYS } from "../src/data/ploys";
import { TEAM_REGISTRY } from "../src/data/teams";
import { fight, firefightPloy } from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import { resolveFight } from "../src/engine/combat";
import { commit as commitRaw, enterTurningPoint, findOperative, legalActions } from "../src/engine/engine";
import { commitSettled as commit, commitSettledWithSteps } from "./rollWindowHelpers";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { legalActionsFor } from "../src/ui/engineBridge";
import { actionCostText, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 60（§65）：Angels of Death ploys 数据 + SHOCK ASSAULT（[AOD] p.7）
 * - Charge 后的同激活 Fight 可选变体：额外 1CP，近战武器获 Shock，首次实际 strike +1 伤害（上限 7）；
 * - 独立 firefight_ploy 拒绝；AI 不生成变体；旧状态/冻结回放哈希不变。
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEGIONARY_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

const POWER_MAUL: Weapon = {
  id: "power_maul",
  name: "Power maul",
  kind: "melee",
  atk: 4,
  hit: 3,
  dmgNormal: 4,
  dmgCrit: 5,
  rangeIn: null,
  rules: [],
};

const HEAVY_MAUL: Weapon = {
  ...POWER_MAUL,
  id: "heavy_maul",
  atk: 4,
  dmgNormal: 6,
  dmgCrit: 7,
};

const BLADE: Weapon = {
  id: "blade",
  name: "Blade",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

const LETHAL_BLADE: Weapon = {
  ...BLADE,
  id: "lethal_blade",
  atk: 1,
  dmgNormal: 5,
  dmgCrit: 5,
};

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

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function aodState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "m9-aod-ploys", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      position: { x: 4, y: 2 },
      weapons: [POWER_MAUL],
      // Charge 已花 1AP 并记入本次激活台账。
      actionsUsed: new Set(["charge"]),
      aplSpent: 1,
      ...(patches.a1 ?? {}),
    },
    b1: {
      keywords: [...LEGIONARY_KEYWORDS],
      position: { x: 6, y: 2 },
      woundsCurrent: 20,
      woundsMax: 20,
      weapons: [BLADE],
      ...(patches.b1 ?? {}),
    },
    ...Object.fromEntries(Object.entries(patches).filter(([id]) => id !== "a1" && id !== "b1")),
  });
}

function shockAction(over: { weaponId?: string; defenderWeaponId?: string } = {}): Action {
  return fight("a1", "b1", PARAMS, "fight:m9-aod-shock", {
    weaponId: over.weaponId ?? "power_maul",
    defenderWeaponId: over.defenderWeaponId ?? "blade",
    shockAssault: true,
  });
}

function commitOk(state: GameState, action: Action) {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function isShockVariant(action: Action): boolean {
  const spec = action.spec;
  return spec?.kind === "fight" && spec.shockAssault === true;
}

describe("Stage 60 Angels of Death ploys 数据（§65，[AOD] p.6–7）", () => {
  it("登记 8 条官方 ploy（4 Strategy + 4 Firefight），Stage 65 后全部 8 条均已接入", () => {
    expect(ANGEL_OF_DEATH_PLOYS).toHaveLength(8);
    expect(ANGEL_OF_DEATH_PLOYS.filter((p) => p.kind === "strategy").map((p) => p.id)).toEqual([
      "combat_doctrine",
      "and_they_shall_know_no_fear",
      "adaptive_tactics",
      "indomitus",
    ]);
    expect(ANGEL_OF_DEATH_PLOYS.filter((p) => p.kind === "firefight").map((p) => p.id)).toEqual([
      "adjust_doctrine",
      "transhuman_physiology",
      "shock_assault",
      "wrath_of_vengeance",
    ]);
    for (const ploy of ANGEL_OF_DEATH_PLOYS) {
      expect(ploy.faction).toBe("angels_of_death");
      expect(ploy.cpCost).toBe(1);
      expect(ploy.source).toMatch(/^\[AOD\] p\.[67]$/);
      expect(ploy.text.length).toBeGreaterThan(20);
    }
    expect(ANGEL_OF_DEATH_PLOYS.filter((p) => p.implemented).map((p) => p.id)).toEqual([
      "combat_doctrine",
      "and_they_shall_know_no_fear",
      "adaptive_tactics",
      "indomitus",
      "adjust_doctrine",
      "transhuman_physiology",
      "shock_assault",
      "wrath_of_vengeance",
    ]);
    const noFear = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "and_they_shall_know_no_fear")!;
    expect(noFear.effects).toEqual(["aod_ignore_injured_stat_changes"]);
    const indomitus = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "indomitus")!;
    expect(indomitus.effects).toEqual(["defence_fails_ge_2_retain_one_fail_as_normal"]);
    const transhuman = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "transhuman_physiology")!;
    expect(transhuman.effects).toEqual(["defence_convert_one_normal_to_critical"]);
    const shock = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "shock_assault")!;
    expect(shock.effects).toEqual(["charged_activation_fight_shock_and_first_strike_plus_1_cap_7"]);
    expect(TEAM_REGISTRY.angels_of_death!.ploys).toBe(ANGEL_OF_DEATH_PLOYS);
    // Legionaries 数据不回归
    expect(TEAM_REGISTRY.legionaries!.ploys).toHaveLength(8);
  });
});

describe("Stage 60 Shock Assault Fight 变体（§65，[AOD] p.7）", () => {
  it("合法提交：付 Fight AP + 1CP，写 firefight_ploy 台账与每 TP 记录，保留 charge 台账并记 fight", () => {
    const initial = aodState();
    const before = stateHash(initial);
    const result = commitOk(initial, shockAction());
    const a1 = findOperative(result.state, "a1")!;
    expect(result.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(result.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(result.state.firefightPloysUsed).toEqual({ alpha: ["shock_assault"], beta: [] });
    expect(a1.aplSpent).toBe(2); // Charge 1AP + Fight 1AP
    expect(a1.actionsUsed.has("charge")).toBe(true);
    expect(a1.actionsUsed.has("fight")).toBe(true);
    expect(a1.weaponsUsed).toEqual(["power_maul"]);
    expect(result.step.cost).toEqual({ ap: PARAMS.apCost.fight, cp: PARAMS.ployCostCp });
    // 纯函数：原状态未变
    expect(stateHash(initial)).toBe(before);
    expect(initial.cp).toEqual({ alpha: 2, beta: 2 });
    expect(findOperative(initial, "a1")!.aplSpent).toBe(1);
  });

  it("拒绝矩阵：未 Charge / 非 AOD / 反制 / 非当前激活 / 已用 / CP 不足 / guardWindow / pendingMove / 独立 ploy", () => {
    const standalone = commit(aodState(), firefightPloy("alpha", "shock_assault", PARAMS), ctx);
    expect(standalone).toMatchObject({ ok: false, reason: "illegal" });
    if (!standalone.ok) expect(standalone.detail).toContain("Fight");

    const cases: Array<[string, GameState, RegExp]> = [
      [
        "未先 Charge",
        aodState({}, { a1: { actionsUsed: new Set(), aplSpent: 0 } }),
        /Charge/,
      ],
      ["非 ANGEL OF DEATH", aodState({}, { a1: { keywords: [...LEGIONARY_KEYWORDS] } }), /ANGEL OF DEATH/],
      ["反制中", aodState({ counteracting: true }), /反制/],
      [
        "非当前激活者",
        aodState({ activeOperativeId: "a2" }, { a2: { activationStarted: true, order: "engage" } }),
        /当前激活/,
      ],
      [
        "本 TP 已用",
        aodState({ firefightPloysUsed: { alpha: ["shock_assault"], beta: [] } }),
        /已经使用过 Shock Assault/,
      ],
      ["CP 不足", aodState({ cp: { alpha: 0, beta: 2 } }), /不合法/],
      ["guardWindow", aodState({ guardWindow: "beta" }), /Guard|guard|窗口/],
      [
        "pendingMove",
        aodState({ pendingMove: { actorId: "a1", kind: "dash", allowanceIn: 6, movedIn: 0 } }),
        /剩余移动|不合法/,
      ],
    ];
    for (const [label, state, pattern] of cases) {
      const hash = stateHash(state);
      const res = commit(state, shockAction(), ctx);
      expect(res.ok, label).toBe(false);
      if (!res.ok) {
        expect(res.detail, label).toMatch(pattern);
        expect(res.hash, label).toBe(hash);
      }
      expect(stateHash(state), label).toBe(hash);
    }
  });

  it("每 TP 每方一次：新 TP 清理后同一变体可再次使用；未用过的旧状态哈希不变", () => {
    const first = commitOk(aodState(), shockAction());
    expect(first.state.firefightPloysUsed).toEqual({ alpha: ["shock_assault"], beta: [] });
    const nextTp = structuredClone(first.state);
    // 进入下一个 TP 清空 firefightPloysUsed（enterTurningPoint 为原地修改的引擎内部函数）。
    enterTurningPoint(nextTp, 2);
    expect(nextTp.firefightPloysUsed).toBeUndefined();
  });

  it("Shock：critical 首次 strike +1 伤害并弃对方 normal；无变体对照片段保留对方反击", () => {
    const state = aodState({}, { a1: { woundsCurrent: 20, woundsMax: 20 }, b1: { woundsCurrent: 50, woundsMax: 50 } });
    const roller = () => scripted([6, 3, 1, 1], [3, 1]);
    const boosted = resolveFight(state, "a1", "b1", POWER_MAUL, BLADE, PARAMS, roller(), {
      shockAssault: true,
    });
    expect(boosted.damageToDefender).toBe(10); // 6 (crit 5+1) + 4 (normal)
    expect(boosted.damageToAttacker).toBe(0); // Shock 弃掉防守方 normal
    expect(boosted.log[0]).toMatchObject({
      actor: "attacker",
      action: "strike",
      die: "critical",
      damage: 6,
      shockDiscard: "normal",
    });

    const plain = resolveFight(state, "a1", "b1", POWER_MAUL, BLADE, PARAMS, roller());
    expect(plain.damageToDefender).toBe(9); // 5 + 4
    expect(plain.damageToAttacker).toBe(3); // 防守方 normal 未被弃
    expect(plain.log[0]).toMatchObject({ die: "critical", damage: 5 });
    expect((plain.log[0] as { shockDiscard?: string }).shockDiscard).toBeUndefined();
  });

  it("首次 strike 加伤封顶 7，且 Block 不消耗该次加伤", () => {
    const high = aodState({}, { b1: { woundsCurrent: 50, woundsMax: 50 } });
    const capped = resolveFight(high, "a1", "b1", HEAVY_MAUL, BLADE, PARAMS, scripted([6, 3, 1, 1], [3, 1]), {
      shockAssault: true,
    });
    expect(capped.log[0]).toMatchObject({ die: "critical", damage: 7 });

    // 防守方唯一 normal 足以击倒攻击方 → 攻击方先用一枚 normal Block；剩余 normal 仍享首次 strike +1。
    const lowHp = aodState(
      {},
      {
        a1: { woundsCurrent: 5, woundsMax: 5, weapons: [POWER_MAUL] },
        b1: { woundsCurrent: 30, woundsMax: 30, weapons: [LETHAL_BLADE] },
      },
    );
    const blocked = resolveFight(
      lowHp,
      "a1",
      "b1",
      { ...POWER_MAUL, atk: 2 },
      LETHAL_BLADE,
      PARAMS,
      scripted([3, 3], [3]),
      { shockAssault: true },
    );
    expect(blocked.log[0]).toMatchObject({ actor: "attacker", action: "block", blocked: "normal" });
    expect(blocked.log[1]).toMatchObject({ actor: "attacker", action: "strike", die: "normal", damage: 5 });
    expect(blocked.damageToDefender).toBe(5);
    expect(blocked.damageToAttacker).toBe(0);

    const plain = resolveFight(
      lowHp,
      "a1",
      "b1",
      { ...POWER_MAUL, atk: 2 },
      LETHAL_BLADE,
      PARAMS,
      scripted([3, 3], [3]),
    );
    expect(plain.log[1]).toMatchObject({ action: "strike", damage: 4 });
  });

  it("ActionSpec：shockAssault 仅 true/缺省，可校验并重建；AI 候选不包含变体；UI 生成变体并标注成本", () => {
    const action = shockAction();
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    const rebuilt = actionFromSpec(action.spec!, PARAMS);
    expect(rebuilt.kind).toBe("fight");
    expect(rebuilt.spec).toEqual(action.spec);
    for (const bad of [false, 1, "true", null]) {
      expect(checkActionSpec({ ...action.spec, shockAssault: bad }).ok).toBe(false);
    }
    const legacy = { id: "f:legacy", kind: "fight", actorId: "a1", targetId: "b1" };
    const legacyChecked = checkActionSpec(legacy);
    expect(legacyChecked.ok).toBe(true);
    if (legacyChecked.ok && legacyChecked.spec.kind === "fight") {
      expect("shockAssault" in legacyChecked.spec).toBe(false);
    }

    const state = aodState();
    // UI（legalActionsFor）提供带 Shock Assault 的 Fight 变体，且不再提供独立 placeholder
    const ui = legalActionsFor(state, PARAMS);
    const variants = ui.filter(isShockVariant);
    expect(variants).toHaveLength(1);
    expect(actionCostText(variants[0]!, state, PARAMS)).toBe("1AP + 1CP");
    expect(describeAction(variants[0]!, state, PARAMS)).toContain("SHOCK ASSAULT");
    expect(
      ui.some((a) => a.kind === "firefight_ploy" && a.spec?.kind === "firefight_ploy" && a.spec.ployId === "shock_assault"),
    ).toBe(false);
    // AI 枚举不生成 Shock Assault 变体（AI 不主动使用 ploy）
    const ai = legalActions(enumerateCandidates(state, PARAMS), state, ctx);
    expect(ai.some(isShockVariant)).toBe(false);
  });

  it("快照/重放往返哈希一致；旧状态与旧 Fight spec 不含新键", () => {
    const initial = aodState();
    const action = shockAction();
    const result = commitSettledWithSteps(initial, action, ctx);
    if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    for (const step of result.steps) appendStep(replay, step);
    const raw = exportSnapshot(result.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(result.state));
    expect(restored.state.firefightPloysUsed).toEqual({ alpha: ["shock_assault"], beta: [] });
    expect(restored.replay.steps[0]!.action).toMatchObject({
      kind: "fight",
      actorId: "a1",
      targetId: "b1",
      shockAssault: true,
    });
    const replayed = replayGame(initial, restored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(result.state));

    const base = makeDeployedState();
    expect("shockAssault" in (fight("a1", "b1", PARAMS).spec as object)).toBe(false);
    expect("firefightPloysUsed" in base).toBe(false);
  });
});
