import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import {
  fight,
  firefightPloy,
  passCommandReroll,
  shoot,
  skipUnendingBloodshed,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import {
  resolveFight,
  settleUnendingBloodshed,
  stateDiceRoller,
} from "../src/engine/combat";
import { commit as commitRaw, findOperative, legalActions } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type {
  Action,
  Context,
  GameState,
  Operative,
  ReplayLog,
  Weapon,
} from "../src/engine/types";
import { actionSpecOf, legalActionsFor } from "../src/ui/engineBridge";
import { actionCostText, buildActionBar, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 59（§64）：UNENDING BLOODSHED（[LG] p.7）
 * - 友方 LEGIONARY KHORNE 在 Fight/Retaliate 中失能时、移出战场前打开真正响应窗口；
 *   CP 在实际使用 ploy 时才扣，放弃不扣；每 TP 每方一次。
 * - 可用一枚未结算成功做 Strike（Shock / Disgusting Vigour 等仍按同口径），随后才移除失能者
 *   并继续原动作的激活结束/反制/on guard 收尾。
 */

const BASE_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];
const KHORNE = [...BASE_KEYWORDS, "KHORNE"];
const NURGLE = [...BASE_KEYWORDS, "NURGLE"];

const KHORNE_BLADE: Weapon = {
  id: "khorne_blade",
  name: "Khorne blade",
  kind: "melee",
  atk: 3,
  hit: 3,
  dmgNormal: 2,
  dmgCrit: 3,
  rangeIn: null,
  rules: [],
};

const SHOCK_BLADE: Weapon = {
  ...KHORNE_BLADE,
  id: "shock_blade",
  rules: [{ type: "shock" }],
};

const BRUTAL_HAMMER: Weapon = {
  id: "brutal_hammer",
  name: "Brutal hammer",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 6,
  rangeIn: null,
  rules: [{ type: "brutal" }],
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

function setupState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "m9-unending-blood", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: {
      keywords: [...KHORNE],
      position: { x: 4, y: 2 },
      woundsCurrent: 5,
      weapons: [KHORNE_BLADE, SHOCK_BLADE],
      ...(patches.a1 ?? {}),
    },
    b1: {
      keywords: [...BASE_KEYWORDS],
      position: { x: 6, y: 2 },
      woundsCurrent: 60,
      woundsMax: 60,
      weapons: [BRUTAL_HAMMER],
      ...(patches.b1 ?? {}),
    },
    ...Object.fromEntries(Object.entries(patches).filter(([id]) => id !== "a1" && id !== "b1")),
  });
}

function pendingState(): GameState {
  const state = setupState();
  const res = resolveFight(
    state,
    "a1",
    "b1",
    KHORNE_BLADE,
    BRUTAL_HAMMER,
    PARAMS,
    scripted([4, 4, 4], [6, 6]),
    { pauseForUnendingBloodshed: true, actionKind: "fight", actorId: "a1", actorTeam: "alpha" },
  );
  void res;
  return state;
}

function findPendingCommit() {
  const action = fight("a1", "b1", PARAMS, "fight:m9-unending", {
    weaponId: "khorne_blade",
    defenderWeaponId: "brutal_hammer",
  });
  for (let i = 0; i < 2000; i++) {
    const initial = setupState({ rng: { seed: `m9-unending-seed-${i}`, drawn: 0 } });
    const first = commitRaw(initial, action, ctx);
    if (!first.ok) continue;
    const steps = [first.step];
    let state = first.state;
    let passIndex = 0;
    while (state.pendingRollWindow !== undefined) {
      const turn = state.pendingRollWindow.turn;
      const pass = commitRaw(
        state,
        passCommandReroll(turn, `m9-unending-pass:${i}:${passIndex}`),
        ctx,
      );
      if (!pass.ok) throw new Error(`pass 失败：${pass.detail}`);
      steps.push(pass.step);
      state = pass.state;
      passIndex += 1;
    }
    if (state.pendingUnendingBloodshed !== undefined) {
      return {
        initial,
        action,
        result: { ...first, state, hash: stateHash(state) },
        steps,
      };
    }
  }
  throw new Error("找不到触发 Unending Bloodshed 的确定性种子");
}

function responseAction(
  team: "alpha" | "beta",
  success: "normal" | "critical",
): Action {
  return firefightPloy(team, "unending_bloodshed", PARAMS, { success });
}

function commitOk(state: GameState, action: Action, context: Context = ctx) {
  const result = commit(state, action, context);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function isUnending(action: Action): boolean {
  const spec = actionSpecOf(action);
  return (
    action.kind === "firefight_ploy" &&
    spec?.kind === "firefight_ploy" &&
    spec.ployId === "unending_bloodshed"
  );
}

describe("Stage 59 Unending Bloodshed 失能前响应窗口（§64，[LG] p.7）", () => {
  it("数据已接入；Fight 使 KHORNE 失能时暂停在移出战场前，不预扣 CP、日志与未结算成功保留", () => {
    const ploy = LEGIONARY_PLOYS.find((p) => p.id === "unending_bloodshed")!;
    expect(ploy.implemented).toBe(true);
    expect(ploy.effects).toEqual(["khorne_incapacitated_fight_strike_before_removal"]);
    expect(ploy.source).toBe("[LG] p.7");
    expect(ploy.text).toContain("before it's removed from the killzone");

    const state = pendingState();
    expect(state.pendingUnendingBloodshed).toBeDefined();
    const pending = state.pendingUnendingBloodshed!;
    expect(pending.team).toBe("alpha");
    expect(pending.operativeId).toBe("a1");
    expect(pending.enemyId).toBe("b1");
    expect(pending.attackerNormals).toBe(2);
    expect(pending.attackerCriticals).toBe(0);
    expect(pending.attackerAttack.normals).toBe(2);
    expect(pending.attackerAttack.criticals).toBe(1);
    expect(pending.defenderAttack.criticals).toBe(2);
    expect(pending.log).toEqual([
      { actor: "attacker", action: "block", die: "critical", blocked: "critical" },
      { actor: "defender", action: "strike", die: "critical", damage: 6 },
    ]);
    // 尚未移出战场、尚未交接回合、尚未扣 CP
    expect(findOperative(state, "a1")?.woundsCurrent).toBe(0);
    expect(state.casualties).toEqual([]);
    expect(state.activeTeam).toBe("alpha");
    expect(state.activeOperativeId).toBe("a1");
    expect(state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(state.cpLedger).toEqual([]);

    const legal = legalActionsFor(state, PARAMS);
    expect(legal.some((a) => a.kind === "fight")).toBe(false);
    expect(legal.some((a) => a.kind === "shoot")).toBe(false);
    const unending = legal.filter(isUnending);
    expect(unending).toHaveLength(1);
    expect(actionSpecOf(unending[0]!)).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "unending_bloodshed",
      success: "normal",
    });
    expect(legal.filter((a) => a.kind === "skip_unending_bloodshed")).toHaveLength(1);
    expect(describeAction(unending[0]!, state, PARAMS)).toContain("UNENDING BLOODSHED");
    expect(describeAction(unending[0]!, state, PARAMS)).toContain("normal success");
    expect(actionCostText(unending[0]!, state, PARAMS)).toBe(`${PARAMS.ployCostCp}CP`);
    const bar = buildActionBar(state, PARAMS, legal, null, null);
    const ploySection = bar.sections.find((s) => s.id === "ploy")!;
    expect(ploySection.hint).toContain("失能前响应");
    expect(ploySection.options.map((o) => o.kind).sort()).toEqual([
      "firefight_ploy",
      "skip_unending_bloodshed",
    ]);
  });

  it("使用 ploy：扣 1CP、记 firefight_ploy 台账与每 TP 记录，用 normal success 反击并移除失能者", () => {
    const initial = pendingState();
    const beforeHash = stateHash(initial);
    const played = commitOk(initial, responseAction("alpha", "normal"));

    expect(played.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(played.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -PARAMS.ployCostCp, reason: "firefight_ploy" },
    ]);
    expect(played.state.firefightPloysUsed).toEqual({ alpha: ["unending_bloodshed"], beta: [] });
    expect(played.step).toMatchObject({
      actionKind: "firefight_ploy",
      actorId: "alpha",
      cost: { ap: 0, cp: PARAMS.ployCostCp },
      action: {
        kind: "firefight_ploy",
        actorId: "alpha",
        ployId: "unending_bloodshed",
        success: "normal",
      },
    });
    expect("pendingUnendingBloodshed" in played.state).toBe(false);
    expect(findOperative(played.state, "a1")).toBeUndefined();
    expect(played.state.casualties).toEqual(["a1"]);
    expect(findOperative(played.state, "b1")!.woundsCurrent).toBe(58);
    // a1 失能后激活立即结束并交接：alpha 仍有 a2 ready，轮到 beta
    expect(played.state.activeTeam).toBe("beta");
    expect(played.state.activeOperativeId).toBeNull();
    expect(played.state.guardWindow).toBeNull();

    // 原状态不可变
    expect(stateHash(initial)).toBe(beforeHash);
    expect(initial.cp).toEqual({ alpha: 2, beta: 2 });
    expect(initial.pendingUnendingBloodshed?.operativeId).toBe("a1");
  });

  it("放弃窗口：0CP、不写台账/firefightPloysUsed，只移除失能者并继续交接", () => {
    const state = pendingState();
    const hash = stateHash(state);
    const played = commitOk(state, skipUnendingBloodshed("alpha"));
    expect(played.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(played.state.cpLedger).toEqual([]);
    expect("firefightPloysUsed" in played.state).toBe(false);
    expect(played.step.cost).toEqual({ ap: 0 });
    expect(findOperative(played.state, "a1")).toBeUndefined();
    expect(played.state.casualties).toEqual(["a1"]);
    expect(findOperative(played.state, "b1")!.woundsCurrent).toBe(60);
    expect(played.state.activeTeam).toBe("beta");
    expect(stateHash(state)).toBe(hash);
  });

  it("非法入口：独立使用、缺/错 success、非窗口阵营、重复使用、无 CP 或已用均拒绝且不改状态", () => {
    const state = setupState();
    const standalone = commit(state, responseAction("alpha", "normal"), ctx);
    expect(standalone).toMatchObject({ ok: false, reason: "illegal" });
    if (!standalone.ok) {
      expect(standalone.hash).toBe(stateHash(state));
      expect(standalone.detail).toContain("失能");
    }

    // 无 pending 时只能放弃动作也被拒
    const skip = commit(state, skipUnendingBloodshed("alpha"), ctx);
    expect(skip).toMatchObject({ ok: false, reason: "illegal" });
    if (!skip.ok) expect(skip.hash).toBe(stateHash(state));

    const pending = pendingState();
    const missing = commit(pending, firefightPloy("alpha", "unending_bloodshed", PARAMS), ctx);
    expect(missing).toMatchObject({ ok: false, reason: "illegal" });
    if (!missing.ok) expect(missing.hash).toBe(stateHash(pending));
    const wrongSuccess = commit(pending, responseAction("alpha", "critical"), ctx);
    expect(wrongSuccess).toMatchObject({ ok: false, reason: "illegal" });
    if (!wrongSuccess.ok) expect(wrongSuccess.hash).toBe(stateHash(pending));
    const wrongTeam = commit(pending, responseAction("beta", "normal"), ctx);
    expect(wrongTeam).toMatchObject({ ok: false, reason: "illegal" });
    if (!wrongTeam.ok) expect(wrongTeam.hash).toBe(stateHash(pending));
    const wrongSkip = commit(pending, skipUnendingBloodshed("beta"), ctx);
    expect(wrongSkip).toMatchObject({ ok: false, reason: "illegal" });
    if (!wrongSkip.ok) expect(wrongSkip.hash).toBe(stateHash(pending));
  });

  it("CP 不足、本 TP 已用、非 KHORNE 或无未结算成功时不打开窗口，直接按原规则移除", () => {
    const noCp = setupState({ cp: { alpha: 0, beta: 2 } });
    resolveFight(
      noCp,
      "a1",
      "b1",
      KHORNE_BLADE,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([4, 4, 4], [6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    expect("pendingUnendingBloodshed" in noCp).toBe(false);
    expect(findOperative(noCp, "a1")).toBeUndefined();
    expect(noCp.casualties).toEqual(["a1"]);

    const used = setupState({
      firefightPloysUsed: { alpha: ["unending_bloodshed"], beta: [] },
    });
    resolveFight(
      used,
      "a1",
      "b1",
      KHORNE_BLADE,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([4, 4, 4], [6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    expect("pendingUnendingBloodshed" in used).toBe(false);
    expect(findOperative(used, "a1")).toBeUndefined();

    const nonKhorne = setupState({}, { a1: { keywords: [...BASE_KEYWORDS] } });
    resolveFight(
      nonKhorne,
      "a1",
      "b1",
      KHORNE_BLADE,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([4, 4, 4], [6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    expect("pendingUnendingBloodshed" in nonKhorne).toBe(false);

    const noSuccess = setupState();
    resolveFight(
      noSuccess,
      "a1",
      "b1",
      KHORNE_BLADE,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([1, 1, 1], [6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    expect("pendingUnendingBloodshed" in noSuccess).toBe(false);
    expect(findOperative(noSuccess, "a1")).toBeUndefined();
  });

  it("critical success + Shock 在响应用同口径弃对方成功；normal 对 NURGLE 目标仍触发 Disgusting Vigour", () => {
    const shockState = setupState({}, { b1: { weapons: [{ ...BRUTAL_HAMMER, atk: 3 }] } });
    resolveFight(
      shockState,
      "a1",
      "b1",
      SHOCK_BLADE,
      { ...BRUTAL_HAMMER, atk: 3 },
      PARAMS,
      scripted([6, 6, 4], [6, 6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    const pending = shockState.pendingUnendingBloodshed!;
    expect(pending.attackerCriticals).toBe(1);
    expect(pending.defenderCriticals).toBe(1);
    expect(pending.attackerNormals).toBe(1);
    const shock = settleUnendingBloodshed(shockState, "critical");
    expect(shock.log.at(-1)).toEqual({
      actor: "attacker",
      action: "strike",
      die: "critical",
      damage: 3,
      shockDiscard: "critical",
    });
    expect(shock.damageToDefender).toBe(3);
    expect(findOperative(shockState, "a1")).toBeUndefined();

    const vigBlade: Weapon = { ...KHORNE_BLADE, id: "vig_blade", dmgNormal: 3 };
    const vigour = setupState(
      {},
      { a1: { weapons: [vigBlade] }, b1: { keywords: [...NURGLE] } },
    );
    resolveFight(
      vigour,
      "a1",
      "b1",
      vigBlade,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([4, 4, 4], [6, 6]),
      { pauseForUnendingBloodshed: true },
    );
    let replaced = vigour;
    for (let i = 0; i < 1000; i++) {
      const candidate: GameState = {
        ...vigour,
        rng: { seed: `m9-unending-vigour-${i}`, drawn: 0 },
      };
      const probe: GameState = { ...candidate, rng: { ...candidate.rng } };
      if (stateDiceRoller(probe)(1)[0]! >= 5) {
        replaced = candidate;
        break;
      }
    }
    const beforeDrawn = replaced.rng.drawn;
    const normal = settleUnendingBloodshed(replaced, "normal");
    expect(replaced.rng.drawn).toBe(beforeDrawn + 1);
    expect(findOperative(replaced, "b1")!.woundsCurrent).toBe(58);
    expect(normal.log.at(-1)).toMatchObject({
      actor: "attacker",
      action: "strike",
      die: "normal",
      damage: 2,
      disgustingVigour: { reduced: true },
    });
  });

  it("反制与 on guard 中的失能仍等响应结束后再收尾；双 KHORNE 依次响应", () => {
    const counter = setupState({ counteracting: true }, { a1: { activationState: "expended" } });
    resolveFight(
      counter,
      "a1",
      "b1",
      KHORNE_BLADE,
      BRUTAL_HAMMER,
      PARAMS,
      scripted([4, 4, 4], [6, 6]),
      { pauseForUnendingBloodshed: true, actionKind: "fight", actorId: "a1", actorTeam: "alpha" },
    );
    expect(counter.activeTeam).toBe("alpha");
    expect(counter.counteracting).toBe(true);
    const counterOut = commitOk(counter, responseAction("alpha", "normal"));
    expect(counterOut.state.cp.alpha).toBe(1);
    expect(counterOut.state.counteracting).toBe(false);
    expect(counterOut.state.activeTeam).toBe("beta");

    const guard = setupState(
      {
        activeTeam: "beta",
        activeOperativeId: "b1",
        guardWindow: "alpha",
      },
      {
        a1: {
          keywords: [...BASE_KEYWORDS],
          activationState: "ready",
          woundsCurrent: 14,
          onGuard: true,
          weapons: [BRUTAL_HAMMER],
        },
        b1: {
          keywords: [...KHORNE],
          woundsCurrent: 5,
          activationStarted: true,
          order: "engage",
          weapons: [KHORNE_BLADE],
        },
      },
    );
    resolveFight(
      guard,
      "a1",
      "b1",
      BRUTAL_HAMMER,
      KHORNE_BLADE,
      PARAMS,
      scripted([6, 6], [4, 4, 4]),
      {
        pauseForUnendingBloodshed: true,
        actionKind: "on_guard_interrupt",
        actorId: "a1",
        actorTeam: "alpha",
        interruptedOperativeId: "b1",
        interruptedTeam: "beta",
      },
    );
    expect(guard.pendingUnendingBloodshed?.team).toBe("beta");
    const guardOut = commitOk(guard, responseAction("beta", "normal"));
    expect(guardOut.state.cp).toEqual({ alpha: 2, beta: 1 });
    expect(findOperative(guardOut.state, "b1")).toBeUndefined();
    expect(guardOut.state.activeTeam).toBe("alpha");
    expect(guardOut.state.activeOperativeId).toBeNull();

    // 双方都是 KHORNE 且同时失能时，按 attacker → defender 依次提供窗口；最终一起移除。
    const devBlade: Weapon = {
      ...KHORNE_BLADE,
      id: "dev_blade",
      atk: 1,
      rules: [{ type: "devastating", x: 1 }],
    };
    const devHammer: Weapon = {
      ...BRUTAL_HAMMER,
      id: "dev_hammer",
      atk: 1,
      rules: [{ type: "devastating", x: 1 }],
    };
    const dual = setupState(
      { cp: { alpha: 2, beta: 2 } },
      {
        a1: { woundsCurrent: 1, weapons: [devBlade] },
        b1: { keywords: [...KHORNE], woundsCurrent: 1, weapons: [devHammer] },
      },
    );
    // 双方各 1 critical：Devastating 1 同时使双方失能，且各自仍有 1 枚未结算成功。
    resolveFight(
      dual,
      "a1",
      "b1",
      devBlade,
      devHammer,
      PARAMS,
      scripted([6], [6]),
      { pauseForUnendingBloodshed: true },
    );
    expect(dual.pendingUnendingBloodshed?.team).toBe("alpha");
    const first = commitOk(dual, responseAction("alpha", "critical"));
    // alpha 扣费并记已用，但 beta 仍可响应，故战斗尚未收尾、双方都还未移除。
    expect(first.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(first.state.firefightPloysUsed).toEqual({ alpha: ["unending_bloodshed"], beta: [] });
    expect(first.state.pendingUnendingBloodshed?.team).toBe("beta");
    expect(findOperative(first.state, "a1")).toBeDefined();
    expect(findOperative(first.state, "b1")).toBeDefined();
    const second = commitOk(first.state, responseAction("beta", "critical"));
    expect(second.state.cp).toEqual({ alpha: 1, beta: 1 });
    expect(second.state.firefightPloysUsed).toEqual({
      alpha: ["unending_bloodshed"],
      beta: ["unending_bloodshed"],
    });
    expect("pendingUnendingBloodshed" in second.state).toBe(false);
    expect(findOperative(second.state, "a1")).toBeUndefined();
    expect(findOperative(second.state, "b1")).toBeUndefined();
    expect(second.state.casualties.sort()).toEqual(["a1", "b1"]);
    expect(second.state.activeTeam).toBe("beta");
  });
});

describe("Stage 59 动作参数、快照、AI 与旧回放（§64）", () => {
  it("ActionSpec 校验 success 仅 Unending 可用并可往返；AI 在窗口中只确定性放弃", () => {
    const action = responseAction("alpha", "critical");
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    expect(actionSpecOf(actionFromSpec(action.spec, PARAMS))).toEqual(action.spec);
    expect(checkActionSpec({ ...action.spec, success: "normal" }).ok).toBe(true);
    expect(checkActionSpec({ ...action.spec, success: "severe" }).ok).toBe(false);
    expect(
      checkActionSpec({ ...action.spec, ployId: "mutability_and_change", success: "normal" }).ok,
    ).toBe(false);

    const skip = skipUnendingBloodshed("alpha");
    expect(checkActionSpec(skip.spec)).toEqual({ ok: true, spec: skip.spec });
    expect(actionSpecOf(actionFromSpec(skip.spec, PARAMS))).toEqual(skip.spec);

    const state = pendingState();
    const ai = legalActions(enumerateCandidates(state, PARAMS), state, ctx);
    expect(ai).toHaveLength(1);
    expect(ai[0]!.kind).toBe("skip_unending_bloodshed");
    expect(ai[0]!.actorId).toBe("alpha");
  });

  it("完整 Fight 提交进入窗口、响应步与快照/重放一致；旧状态哈希与冻结回放不变", () => {
    const { initial, result, steps } = findPendingCommit();
    const pending = result.state;
    const pendingInfo = pending.pendingUnendingBloodshed!;
    // 实际动作提交已扣 Fight AP 并记动作，但响应 ploy 的 CP 仍未扣。
    const a1 = findOperative(pending, "a1")!;
    expect(a1.aplSpent).toBe(PARAMS.apCost.fight);
    expect(a1.actionsUsed.has("fight")).toBe(true);
    expect(pending.cp).toEqual({ alpha: 2, beta: 2 });
    const success = pendingInfo.attackerNormals > 0 ? "normal" : "critical";
    const response = commitOk(pending, responseAction("alpha", success));
    expect(response.state.cp.alpha).toBe(1);
    expect(response.state.firefightPloysUsed).toEqual({ alpha: ["unending_bloodshed"], beta: [] });
    expect(findOperative(response.state, "a1")).toBeUndefined();

    const pendingReplay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    for (const step of steps) appendStep(pendingReplay, step);
    const replay: ReplayLog = { ...pendingReplay, steps: [...pendingReplay.steps] };
    appendStep(replay, response.step);
    const pendingRaw = exportSnapshot(pending, pendingReplay, PARAMS);
    const pendingRestored = importSnapshot(pendingRaw, PARAMS.edition, PARAMS);
    expect(stateHash(pendingRestored.state)).toBe(stateHash(pending));
    expect(pendingRestored.state.pendingUnendingBloodshed?.log).toEqual(pendingInfo.log);

    const finalRaw = exportSnapshot(response.state, replay, PARAMS);
    const finalRestored = importSnapshot(finalRaw, PARAMS.edition, PARAMS);
    expect(stateHash(finalRestored.state)).toBe(stateHash(response.state));
    expect(finalRestored.replay.steps).toHaveLength(steps.length + 1);
    expect(finalRestored.replay.steps[steps.length]!.action).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "unending_bloodshed",
      success,
    });
    const replayed = replayGame(initial, finalRestored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(response.state));

    // 非法 pending 形状被快照结构校验拒绝
    const bad = structuredClone(pending);
    bad.pendingUnendingBloodshed!.attackerNormals = -1;
    expect(() => exportSnapshot(bad, pendingReplay, PARAMS)).toThrow(SnapshotError);
    const badTeam = structuredClone(pending);
    badTeam.pendingUnendingBloodshed!.team = "gamma";
    expect(() => exportSnapshot(badTeam, pendingReplay, PARAMS)).toThrow(SnapshotError);
    const badWounds = structuredClone(pending);
    findOperative(badWounds, "a1")!.woundsCurrent = 5;
    expect(() => exportSnapshot(badWounds, pendingReplay, PARAMS)).toThrow(
      /等待响应的干员必须已失能/,
    );
  });

  it("普通旧状态与未触发窗口的 Shoot 不含新键，保持旧哈希", () => {
    const base = makeDeployedState();
    expect("pendingUnendingBloodshed" in base).toBe(false);
    expect(stateHash(structuredClone(base))).toBe(stateHash(base));
    const shot = commitOk(base, shoot("a1", "b1", PARAMS));
    expect("pendingUnendingBloodshed" in shot.state).toBe(false);
    expect(shot.state.firefightPloysUsed).toBeUndefined();
  });
});
