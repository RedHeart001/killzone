import { describe, expect, it } from "vitest";
import { observe, assertObservationSafe } from "../src/ai/observation";
import { scoreAction } from "../src/ai/utility";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import {
  chooseInitiative,
  counteract,
  endActivation,
  firefightPloy,
  guard,
  reposition,
  setOrder,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import {
  aplRemaining,
  canRepeat,
  cloneState,
  commit,
  effectiveApl,
  endTurningPoint,
  enterTurningPoint,
  findOperative,
  isVisible,
} from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type {
  Action,
  ActionKind,
  GameState,
  Operative,
  ReplayLog,
  TerrainFeature,
} from "../src/engine/types";
import { actionSpecOf, legalActionsFor } from "../src/ui/engineBridge";
import { buildActionBar, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, terrain } from "./fixtures";

/**
 * Stage 54（§59）：Legionaries Firefight ploy 第二批效果
 * - MUTABILITY AND CHANGE（[LG] p.7, p.11）：友方 LEGIONARY TZEENTCH 激活时使用；
 *   本次激活 APL +1，且不能重复同一动作（优先于 repeatExceptions 与 Astartes 例外）；
 *   WARRIOR 的 Marks of Chaos 保护依赖 S5，当前以 effect 标签显式挂起。
 * - SICKENING CAPTIVATION（[LG] p.8）：友方 LEGIONARY SLAANESH 激活中动作前后使用；
 *   选一名可见且 4″ 内敌方干员，其下次激活结束前 APL −1。
 * 旧状态与冻结回放不写新可选键，状态哈希保持不变。
 */

const TZEENTCH = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "TZEENTCH"];
const SLAANESH = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "SLAANESH"];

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

function commitOk(state: GameState, action: Action) {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function ployIdsOfTeam(actions: Action[], team: string): string[] {
  return actions
    .filter((a) => a.kind === "firefight_ploy" && a.actorId === team)
    .map((a) => {
      const spec = actionSpecOf(a);
      return spec?.kind === "firefight_ploy" ? spec.ployId : "";
    });
}

function mutabilityState(
  over: Partial<GameState> = {},
  a1Patch: Partial<Operative> = {},
): GameState {
  const base = makeDeployedState({ cp: { alpha: 2, beta: 2 }, ...over });
  return patchOps(base, {
    a1: { keywords: [...TZEENTCH], ...a1Patch },
  });
}

function sickeningState(
  over: Partial<GameState> = {},
  opts: {
    a1?: Partial<Operative>;
    b1?: Partial<Operative>;
    b2?: Partial<Operative>;
    terrain?: TerrainFeature[];
  } = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    ...(opts.terrain ? { terrain: opts.terrain } : {}),
    ...over,
  });
  return patchOps(base, {
    a1: {
      keywords: [...SLAANESH],
      ...(opts.a1 ?? {}),
    },
    b1: { position: { x: 6, y: 2 }, ...(opts.b1 ?? {}) },
    b2: { position: { x: 26, y: 20 }, ...(opts.b2 ?? {}) },
  });
}

describe("Stage 54 MUTABILITY AND CHANGE（§59，[LG] p.7, p.11）", () => {
  it("TZEENTCH 激活开始前使用：APL +1、写可选键、扣 1CP，用后不再出现在候选", () => {
    const state = mutabilityState();
    const legalBefore = legalActionsFor(state, PARAMS);
    const candidates = legalBefore.filter((a) => {
      const spec = actionSpecOf(a);
      return (
        a.kind === "firefight_ploy" &&
        a.actorId === "alpha" &&
        spec?.kind === "firefight_ploy" &&
        spec.ployId === "mutability_and_change"
      );
    });
    expect(candidates).toHaveLength(1);
    expect(actionSpecOf(candidates[0]!)).toEqual({
      id: "flow:firefightPloy:alpha:mutability_and_change",
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "mutability_and_change",
    });

    const action = firefightPloy("alpha", "mutability_and_change", PARAMS);
    const played = commitOk(state, action);
    expect(played.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(played.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(played.state.firefightPloysUsed).toEqual({
      alpha: ["mutability_and_change"],
      beta: [],
    });
    const a1 = findOperative(played.state, "a1")!;
    expect(a1.aplBonusThisActivation).toBe(1);
    expect(a1.repeatLockedThisActivation).toBe(true);
    expect(effectiveApl(a1)).toBe(4);
    expect(aplRemaining(a1)).toBe(4);

    // 原状态不可变，且旧状态不凭空出现可选键
    const oldA1 = findOperative(state, "a1")!;
    expect("aplBonusThisActivation" in oldA1).toBe(false);
    expect("repeatLockedThisActivation" in oldA1).toBe(false);

    // 每 TP 每种每方限一次：使用后候选消失且再次提交被拒
    const legalAfter = legalActionsFor(played.state, PARAMS).filter((a) => a.kind === "firefight_ploy");
    expect(ployIdsOfTeam(legalAfter, "alpha")).not.toContain("mutability_and_change");
    const again = commit(played.state, firefightPloy("alpha", "mutability_and_change", PARAMS), ctx);
    expect(again).toMatchObject({ ok: false, reason: "illegal" });
    if (!again.ok) expect(again.hash).toBe(stateHash(played.state));
  });

  it("APL +1 让本次激活可花到第 4 点 AP；无法重复同一动作，且优先于 repeatExceptions / Astartes", () => {
    const played = commitOk(
      mutabilityState(),
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );

    // 首次动作合法（Reposition 1AP）
    const firstMove = commitOk(played.state, reposition("a1", { x: 5, y: 2 }, PARAMS));
    const afterFirst = findOperative(firstMove.state, "a1")!;
    expect(afterFirst.actionsUsed.has("reposition")).toBe(true);
    expect(afterFirst.aplSpent).toBe(1);
    expect(effectiveApl(afterFirst)).toBe(4);

    // 第二次相同动作被重复锁拦下，状态/AP 不变
    const secondMove = reposition("a1", { x: 6, y: 2 }, PARAMS);
    const rejected = commit(firstMove.state, secondMove, ctx);
    expect(rejected).toMatchObject({ ok: false, reason: "illegal" });
    if (!rejected.ok) {
      expect(rejected.hash).toBe(stateHash(firstMove.state));
      expect(rejected.detail).toMatch(/重复|已做过/);
    }
    expect(findOperative(firstMove.state, "a1")!.aplSpent).toBe(1);
    expect(
      legalActionsFor(firstMove.state, PARAMS).some(
        (a) => a.kind === "reposition" && a.actorId === "a1",
      ),
    ).toBe(false);

    // 第 4 点 AP 可用：预置已花 3AP 后仍可做 1AP Guard（无加成时同状态被 APL 闸门拒绝）
    const spent3 = patchOps(played.state, {
      a1: {
        aplSpent: 3,
        actionsUsed: new Set<ActionKind>(["reposition", "dash", "charge"]),
      },
    });
    const guarded = commitOk(spent3, guard("a1", PARAMS));
    expect(findOperative(guarded.state, "a1")!.aplSpent).toBe(4);
    expect(aplRemaining(findOperative(guarded.state, "a1")!)).toBe(0);

    const noBonus = patchOps(
      makeDeployedState({ cp: { alpha: 2, beta: 2 } }),
      {
        a1: {
          keywords: [...TZEENTCH],
          aplSpent: 3,
          actionsUsed: new Set<ActionKind>(["reposition", "dash", "charge"]),
        },
      },
    );
    expect(commit(noBonus, guard("a1", PARAMS), ctx)).toMatchObject({
      ok: false,
      reason: "illegal",
    });

    // canRepeat：重复锁优先于 repeatExceptions 与 Astartes Shoot/Fight 限次
    const locked = findOperative(played.state, "a1")!;
    const withException: Operative = {
      ...locked,
      actionsUsed: new Set<ActionKind>(["dash"]),
      repeatExceptions: new Set<ActionKind>(["dash"]),
    };
    expect(canRepeat({ ...withException, repeatLockedThisActivation: false }, "dash")).toBe(true);
    expect(canRepeat({ ...withException, repeatLockedThisActivation: true }, "dash")).toBe(false);

    const astartes: Operative = {
      ...locked,
      astartes: {
        repeat: "shoot_fight_max2",
        shootBoltRequired: true,
        bothShootExtraApWeapons: [],
      },
      actionsUsed: new Set<ActionKind>(["shoot"]),
      astartesRepeatUsed: { shoot: 1, fight: 0 },
    };
    expect(canRepeat({ ...astartes, repeatLockedThisActivation: false }, "shoot")).toBe(true);
    expect(canRepeat({ ...astartes, repeatLockedThisActivation: true }, "shoot")).toBe(false);

    // 尚未做过的动作不受锁影响
    expect(
      canRepeat(
        {
          ...locked,
          actionsUsed: new Set<ActionKind>(),
          repeatLockedThisActivation: true,
        },
        "shoot",
      ),
    ).toBe(true);
  });

  it("触发窗口校验：非 TZEENTCH / 非 LEGIONARY、已做动作、pendingMove、counteracting、未激活、CP 不足均拒绝", () => {
    const base = mutabilityState();
    const action = firefightPloy("alpha", "mutability_and_change", PARAMS);
    const cases: GameState[] = [
      mutabilityState({}, { keywords: ["LEGIONARY", "CHAOS"] }),
      mutabilityState({}, { keywords: ["CHAOS", "TZEENTCH"] }),
      mutabilityState({}, { actionsUsed: new Set<ActionKind>(["reposition"]) }),
      mutabilityState({}, { aplSpent: 1 }),
      mutabilityState({}, { weaponsUsed: ["boltgun"] }),
      mutabilityState({
        pendingMove: { actorId: "a1", kind: "reposition", allowanceIn: 6, movedIn: 2 },
      }),
      mutabilityState({ counteracting: true }),
      mutabilityState({}, { activationStarted: false }),
      mutabilityState({}, { activationState: "expended" }),
      mutabilityState({}, { order: null }),
      mutabilityState({ cp: { alpha: 0, beta: 2 } }),
    ];
    for (const state of cases) {
      const result = commit(state, action, ctx);
      expect(result).toMatchObject({ ok: false, reason: "illegal" });
      if (!result.ok) expect(result.hash).toBe(stateHash(state));
    }

    // 当前激活的是敌方干员：alpha 不能用 ploy；己方非激活状态也不能用
    const enemyActive = patchOps(
      makeDeployedState({
        cp: { alpha: 2, beta: 2 },
        activeOperativeId: "b1",
        activeTeam: "beta",
      }),
      {
        b1: { keywords: [...TZEENTCH], activationStarted: true, order: "engage" },
      },
    );
    expect(commit(enemyActive, action, ctx)).toMatchObject({ ok: false, reason: "illegal" });

    // guard window 期间：按激活闸门口径等待打断窗口
    const guardOpen = mutabilityState({ guardWindow: "beta" });
    expect(commit(guardOpen, action, ctx)).toMatchObject({ ok: false, reason: "illegal" });

    // 仅 Firefight 子阶段
    const strategy = mutabilityState({ subPhase: "strategy", strategyStep: "gambits" });
    expect(commit(strategy, action, ctx)).toMatchObject({ ok: false, reason: "illegal" });

    // RESOLUTE 忽略 APL 属性的改动（+1 不计入）
    const resolute = commitOk(
      mutabilityState({}, { chapterTactics: ["resolute"] }),
      action,
    );
    const a1 = findOperative(resolute.state, "a1")!;
    expect(a1.aplBonusThisActivation).toBe(1);
    expect(a1.repeatLockedThisActivation).toBe(true);
    expect(effectiveApl(a1)).toBe(3);
  });

  it("刷新点清理：setOrder / endActivation / counteract / Ready step / 新 TP / game_end 仅删除已存在键", () => {
    // 新激活 setOrder
    const orderedBase = patchOps(makeDeployedState(), {
      a2: {
        aplBonusThisActivation: 1,
        repeatLockedThisActivation: true,
      },
    });
    const orderState = patchOps(orderedBase, { a2: { activationStarted: false, order: null } });
    const withActiveCleared: GameState = { ...orderState, activeOperativeId: null };
    const ordered = commitOk(withActiveCleared, setOrder("a2", "engage"));
    const a2 = findOperative(ordered.state, "a2")!;
    expect("aplBonusThisActivation" in a2).toBe(false);
    expect("repeatLockedThisActivation" in a2).toBe(false);
    const legacyOrdered = commitOk(
      { ...makeDeployedState(), activeOperativeId: null },
      setOrder("a2", "engage"),
    );
    expect("aplBonusThisActivation" in findOperative(legacyOrdered.state, "a2")!).toBe(false);

    // 结束本次激活 endActivation
    const played = commitOk(
      mutabilityState(),
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const ended = commitOk(played.state, endActivation("a1"));
    const endedA1 = findOperative(ended.state, "a1")!;
    expect("aplBonusThisActivation" in endedA1).toBe(false);
    expect("repeatLockedThisActivation" in endedA1).toBe(false);

    // counteract 开始
    const counterBase = patchOps(makeDeployedState(), {
      a1: {
        activationState: "expended",
        activationStarted: false,
        aplBonusThisActivation: 1,
        repeatLockedThisActivation: true,
      },
      a2: { activationState: "expended", activationStarted: false },
    });
    const counterStart: GameState = { ...counterBase, activeOperativeId: null };
    const countered = commitOk(counterStart, counteract("a1"));
    const counterA1 = findOperative(countered.state, "a1")!;
    expect("aplBonusThisActivation" in counterA1).toBe(false);
    expect("repeatLockedThisActivation" in counterA1).toBe(false);

    // chooseInitiative 的 Ready step
    const decideBase = patchOps(makeDeployedState(), {
      a1: {
        activationState: "expended",
        activationStarted: false,
        aplBonusThisActivation: 1,
        repeatLockedThisActivation: true,
      },
    });
    const decide: GameState = {
      ...decideBase,
      tp: 2,
      subPhase: "strategy",
      strategyStep: "decide",
      initiativeDecider: "alpha",
      initiative: "beta",
      activeTeam: "alpha",
      activeOperativeId: null,
    };
    const chosen = commitOk(decide, chooseInitiative("alpha", "beta", PARAMS));
    const chosenA1 = findOperative(chosen.state, "a1")!;
    expect("aplBonusThisActivation" in chosenA1).toBe(false);
    expect("repeatLockedThisActivation" in chosenA1).toBe(false);

    // enterTurningPoint（仅键存在时才删除）
    const tpState = cloneState(played.state);
    enterTurningPoint(tpState, 2);
    expect("aplBonusThisActivation" in findOperative(tpState, "a1")!).toBe(false);
    expect("repeatLockedThisActivation" in findOperative(tpState, "a1")!).toBe(false);
    const legacyTp = cloneState(makeDeployedState());
    enterTurningPoint(legacyTp, 2);
    expect("aplBonusThisActivation" in findOperative(legacyTp, "a1")!).toBe(false);
    expect("repeatLockedThisActivation" in findOperative(legacyTp, "a1")!).toBe(false);

    // game_end（最后 TP 结束）
    const finish = cloneState(played.state);
    finish.tp = PARAMS.turningPoints;
    endTurningPoint(finish, PARAMS);
    expect(finish.phase).toBe("game_end");
    expect("aplBonusThisActivation" in findOperative(finish, "a1")!).toBe(false);
    expect("repeatLockedThisActivation" in findOperative(finish, "a1")!).toBe(false);
  });
});

describe("Stage 54 SICKENING CAPTIVATION（§59，[LG] p.8）", () => {
  it("SLAANESH 激活中目标校验：必须显式 targetId，敌方/部署/存活/可见/4″ 内；动作前后均可用", () => {
    const state = sickeningState();
    const action = firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" });
    expect(action.id).toBe("flow:firefightPloy:alpha:sickening_captivation:b1");
    expect(action.spec).toEqual({
      id: "flow:firefightPloy:alpha:sickening_captivation:b1",
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "sickening_captivation",
      targetId: "b1",
    });

    const missingTarget = commit(state, firefightPloy("alpha", "sickening_captivation", PARAMS), ctx);
    expect(missingTarget).toMatchObject({ ok: false, reason: "illegal" });
    if (!missingTarget.ok) expect(missingTarget.detail).toContain("需要选择一个敌方目标");

    const friendlyTarget = commit(
      state,
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "a2" }),
      ctx,
    );
    expect(friendlyTarget).toMatchObject({ ok: false, reason: "illegal" });
    if (!friendlyTarget.ok) expect(friendlyTarget.detail).toContain("目标必须是敌方干员");

    const farTarget = commit(
      sickeningState({}, { b1: { position: { x: 26, y: 20 } } }),
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
      ctx,
    );
    expect(farTarget).toMatchObject({ ok: false, reason: "illegal" });
    if (!farTarget.ok) expect(farTarget.detail).toContain("4″");

    const undeployed = commit(
      sickeningState({}, { b1: { deployed: false } }),
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
      ctx,
    );
    expect(undeployed).toMatchObject({ ok: false, reason: "illegal" });

    const dead = commit(
      sickeningState({}, { b1: { woundsCurrent: 0 } }),
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
      ctx,
    );
    expect(dead).toMatchObject({ ok: false, reason: "illegal" });

    // Blocking 地形切断视线：目标不可见
    const wall = terrain("wall", "blocking", [
      { x: 5, y: 1 },
      { x: 5.2, y: 1 },
      { x: 5.2, y: 3 },
      { x: 5, y: 3 },
    ]);
    const blocked = sickeningState({}, { terrain: [wall] });
    expect(isVisible(blocked, findOperative(blocked, "a1")!, findOperative(blocked, "b1")!)).toBe(false);
    const blockedResult = commit(
      blocked,
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
      ctx,
    );
    expect(blockedResult).toMatchObject({ ok: false, reason: "illegal" });
    if (!blockedResult.ok) expect(blockedResult.detail).toContain("不可见");

    // 4″ 边界：基座间距恰为 4″ 合法，4.1″ 不合法
    const at4 = sickeningState({}, { b1: { position: { x: 10, y: 2 } } });
    expect(commitOk(at4, action).state.firefightPloysUsed?.alpha).toEqual([
      "sickening_captivation",
    ]);
    const beyond4 = sickeningState({}, { b1: { position: { x: 10.1, y: 2 } } });
    expect(commit(beyond4, action, ctx)).toMatchObject({ ok: false, reason: "illegal" });

    // 动作后仍可使用（actionsUsed / aplSpent / weaponsUsed 非空）
    const afterAction = sickeningState(
      {},
      {
        a1: {
          actionsUsed: new Set<ActionKind>(["shoot"]),
          aplSpent: 1,
          weaponsUsed: ["boltgun"],
        },
      },
    );
    expect(commitOk(afterAction, action).state.firefightPloysUsed?.alpha).toEqual([
      "sickening_captivation",
    ]);

    // 关键词 / 阵营 / 窗口 / CP / 每 TP 限一次
    const cases: GameState[] = [
      sickeningState({}, { a1: { keywords: ["LEGIONARY", "CHAOS"] } }),
      sickeningState({}, { a1: { keywords: ["CHAOS", "SLAANESH"] } }),
      sickeningState({}, { a1: { keywords: [...TZEENTCH] } }),
      sickeningState({ counteracting: true }),
      sickeningState({
        pendingMove: { actorId: "a1", kind: "dash", allowanceIn: 3, movedIn: 1 },
      }),
      sickeningState({ guardWindow: "beta" }),
      sickeningState({ cp: { alpha: 0, beta: 2 } }),
      sickeningState({ firefightPloysUsed: { alpha: ["sickening_captivation"], beta: [] } }),
      sickeningEnemyActive(),
    ];
    for (const s of cases) {
      expect(commit(s, action, ctx)).toMatchObject({ ok: false, reason: "illegal" });
    }
  });

  it("效果与到期：目标下次激活结束前 APL −1，激活结束即移除；RESOLUTE 目标忽略减益", () => {
    const initial = sickeningState();
    const played = commitOk(
      initial,
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
    );
    expect(played.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(played.state.firefightPloysUsed).toEqual({
      alpha: ["sickening_captivation"],
      beta: [],
    });
    expect(played.step.action).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "sickening_captivation",
      targetId: "b1",
    });

    const b1 = findOperative(played.state, "b1")!;
    expect(b1.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 1 }]);
    expect(effectiveApl(b1)).toBe(2);
    // 同一状态的敌方不能重复目标；施加时不影响其他敌人
    expect(findOperative(played.state, "b2")!.aplPenalties).toEqual([]);

    // a1 结束激活后减益仍存在于 b1（到其下次激活结束才到期）
    const a1Ended = commitOk(played.state, endActivation("a1"));
    expect(effectiveApl(findOperative(a1Ended.state, "b1")!)).toBe(2);
    expect(a1Ended.state.activeTeam).toBe("beta");

    const b1Order = commitOk(a1Ended.state, setOrder("b1", "engage"));
    expect(effectiveApl(findOperative(b1Order.state, "b1")!)).toBe(2);
    const b1Ended = commitOk(b1Order.state, endActivation("b1"));
    const b1After = findOperative(b1Ended.state, "b1")!;
    expect(b1After.aplPenalties).toEqual([]);
    expect(effectiveApl(b1After)).toBe(3);

    // RESOLUTE 忽略任何 APL 属性改动（惩罚仍登记但 effective APL 保持 3）
    const resolute = commitOk(
      sickeningState({}, { b1: { chapterTactics: ["resolute"] } }),
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
    );
    const resoluteB1 = findOperative(resolute.state, "b1")!;
    expect(resoluteB1.aplPenalties).toEqual([{ amount: 1, activationsRemaining: 1 }]);
    expect(effectiveApl(resoluteB1)).toBe(3);
  });
});

function sickeningEnemyActive(): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    activeOperativeId: "b1",
    activeTeam: "beta",
  });
  return patchOps(base, {
    b1: { keywords: [...SLAANESH], activationStarted: true, order: "engage", position: { x: 6, y: 2 } },
  });
}

describe("Stage 54 数据、桥接、动作参数、快照与 AI 观测（§59）", () => {
  it("数据：两条 ploy 标 implemented 并登记 effects；Stage 58 后仅 Unending Bloodshed 未接入", () => {
    const mutability = LEGIONARY_PLOYS.find((p) => p.id === "mutability_and_change")!;
    expect(mutability.implemented).toBe(true);
    expect(mutability.effects).toEqual([
      "tzeentch_apl_plus_1_no_repeat",
      "warrior_marks_of_chaos_lock_this_tp",
    ]);
    expect(mutability.text).toContain("Marks of Chaos keyword cannot be changed");
    const sickening = LEGIONARY_PLOYS.find((p) => p.id === "sickening_captivation")!;
    expect(sickening.implemented).toBe(true);
    expect(sickening.effects).toEqual(["slaanesh_enemy_visible_within_4_apl_minus_1"]);
    const malignant = LEGIONARY_PLOYS.find((p) => p.id === "malignant_aura")!;
    expect(malignant.implemented).toBe(true);
    expect(malignant.effects).toEqual(["nurgle_shoot_within_3_piercing_1"]);
    for (const id of ["unending_bloodshed"]) {
      const ploy = LEGIONARY_PLOYS.find((p) => p.id === id)!;
      expect(ploy.implemented).toBe(false);
      expect(ploy.effects).toEqual([]);
    }
  });

  it("桥接与文案：SICKENING 为每个合法敌方目标生成带 targetId 的候选，describeAction 追加目标名", () => {
    const state = sickeningState();
    const legal = legalActionsFor(state, PARAMS);
    const alphaFire = legal.filter((a) => a.kind === "firefight_ploy" && a.actorId === "alpha");
    const sickening = alphaFire.filter((a) => {
      const spec = actionSpecOf(a);
      return spec?.kind === "firefight_ploy" && spec.ployId === "sickening_captivation";
    });
    expect(sickening).toHaveLength(1);
    const action = sickening[0]!;
    expect(actionSpecOf(action)).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "sickening_captivation",
      targetId: "b1",
    });
    const label = describeAction(action, state, PARAMS);
    expect(label).toContain("SICKENING CAPTIVATION");
    expect(label).toContain("目标：b1");
    expect(label).not.toContain("效果未接入");

    // 其余候选不加目标后缀
    const plain = legal.find((a) => {
      const spec = actionSpecOf(a);
      return (
        a.kind === "firefight_ploy" &&
        a.actorId === "alpha" &&
        spec?.kind === "firefight_ploy" &&
        spec.ployId === "unending_bloodshed"
      );
    });
    expect(plain).toBeDefined();
    expect(describeAction(plain!, state, PARAMS)).not.toContain("目标：");
    expect(actionSpecOf(plain!)).not.toHaveProperty("targetId");

    const bar = buildActionBar(state, PARAMS, legal, null, null);
    const ploySection = bar.sections.find((s) => s.id === "ploy")!;
    const targetOption = ploySection.options.find((o) => o.action.id === action.id)!;
    expect(targetOption.label).toContain("目标：b1");
    expect(targetOption.costText).toBe(`${PARAMS.ployCostCp}CP`);

    // TZEENTCH 激活时 Mutability 生成无目标候选
    const mutLegal = legalActionsFor(mutabilityState(), PARAMS);
    const mut = mutLegal.find((a) => {
      const spec = actionSpecOf(a);
      return (
        a.kind === "firefight_ploy" &&
        a.actorId === "alpha" &&
        spec?.kind === "firefight_ploy" &&
        spec.ployId === "mutability_and_change"
      );
    });
    expect(mut).toBeDefined();
    expect(describeAction(mut!, mutabilityState(), PARAMS)).toContain("MUTABILITY AND CHANGE");
    expect(describeAction(mut!, mutabilityState(), PARAMS)).not.toContain("目标：");
  });

  it("ActionSpec/快照/重放：可选 targetId 往返，新 operative 字段校验，旧状态哈希不变", () => {
    const initial = sickeningState({
      rng: { seed: "m9-stage54-sickening", drawn: 0 },
    });
    const action = firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" });
    const checked = checkActionSpec(action.spec);
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.spec).toEqual(action.spec);
    expect(checkActionSpec({ ...action.spec, targetId: "" }).ok).toBe(false);
    expect(checkActionSpec({ ...action.spec, targetId: 1 }).ok).toBe(false);

    const legacySpec = {
      id: "fp-legacy",
      kind: "firefight_ploy" as const,
      actorId: "alpha",
      ployId: "unending_bloodshed",
    };
    const legacyChecked = checkActionSpec(legacySpec);
    expect(legacyChecked.ok).toBe(true);
    if (legacyChecked.ok) expect("targetId" in legacyChecked.spec).toBe(false);
    expect(actionSpecOf(actionFromSpec(legacySpec, PARAMS))).toEqual(legacySpec);
    expect(actionSpecOf(actionFromSpec(action.spec!, PARAMS))).toEqual(action.spec);

    const played = commitOk(initial, action);
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    appendStep(replay, played.step);
    const restored = importSnapshot(
      exportSnapshot(played.state, replay, PARAMS),
      PARAMS.edition,
      PARAMS,
    );
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(findOperative(restored.state, "b1")!.aplPenalties).toEqual([
      { amount: 1, activationsRemaining: 1 },
    ]);
    expect(restored.replay.steps[0]!.action).toMatchObject({
      kind: "firefight_ploy",
      actorId: "alpha",
      ployId: "sickening_captivation",
      targetId: "b1",
    });
    const replayed = replayGame(initial, restored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));

    // Mutability 状态字段在快照/重放中往返
    const mutInitial = mutabilityState({
      rng: { seed: "m9-stage54-mutability", drawn: 0 },
    });
    const mutPlayed = commitOk(
      mutInitial,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const mutReplay: ReplayLog = createReplay(mutInitial.rng.seed, mutInitial.edition);
    appendStep(mutReplay, mutPlayed.step);
    const mutRestored = importSnapshot(
      exportSnapshot(mutPlayed.state, mutReplay, PARAMS),
      PARAMS.edition,
      PARAMS,
    );
    expect(stateHash(mutRestored.state)).toBe(stateHash(mutPlayed.state));
    const restoredA1 = findOperative(mutRestored.state, "a1")!;
    expect(restoredA1.aplBonusThisActivation).toBe(1);
    expect(restoredA1.repeatLockedThisActivation).toBe(true);
    const mutReplayed = replayGame(mutInitial, mutRestored.replay, PARAMS);
    expect(stateHash(mutReplayed.state)).toBe(stateHash(mutPlayed.state));

    // 非法字段形状被快照校验拒绝
    const badBonus = cloneState(mutPlayed.state);
    (findOperative(badBonus, "a1") as Operative).aplBonusThisActivation = 0;
    expect(() => exportSnapshot(badBonus, mutReplay, PARAMS)).toThrow(SnapshotError);
    const badFraction = cloneState(mutPlayed.state);
    (findOperative(badFraction, "a1") as Operative).aplBonusThisActivation = 1.5;
    expect(() => exportSnapshot(badFraction, mutReplay, PARAMS)).toThrow(SnapshotError);
    const badLock = cloneState(mutPlayed.state);
    (findOperative(badLock, "a1") as Operative).repeatLockedThisActivation =
      "yes" as unknown as boolean;
    expect(() => exportSnapshot(badLock, mutReplay, PARAMS)).toThrow(SnapshotError);

    // 旧状态不含可选键，导出导入哈希不变
    const legacy = makeDeployedState();
    const legacyRaw = exportSnapshot(
      legacy,
      createReplay(legacy.rng.seed, legacy.edition),
      PARAMS,
    );
    const legacyRestored = importSnapshot(legacyRaw, PARAMS.edition, PARAMS);
    expect(stateHash(legacyRestored.state)).toBe(stateHash(legacy));
    expect("aplBonusThisActivation" in findOperative(legacyRestored.state, "a1")!).toBe(false);
    expect("repeatLockedThisActivation" in findOperative(legacyRestored.state, "a1")!).toBe(false);
  });

  it("AI 观测/效用：己方视图带新字段且敌方不泄漏；效用 APL 计算计入加成", () => {
    const initial = mutabilityState();
    const played = commitOk(
      initial,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const legal = legalActionsFor(played.state, PARAMS);
    const alphaObs = observe(played.state, "alpha", legal, PARAMS);
    const own = alphaObs.myOperatives.find((o) => o.id === "a1")!;
    expect(own.aplBonusThisActivation).toBe(1);
    expect(own.repeatLockedThisActivation).toBe(true);
    expect(() => assertObservationSafe(alphaObs, played.state)).not.toThrow();

    const betaObs = observe(played.state, "beta", legal, PARAMS);
    const enemy = betaObs.enemyOperatives.find((o) => o.id === "a1")!;
    expect("aplBonusThisActivation" in enemy).toBe(false);
    expect("repeatLockedThisActivation" in enemy).toBe(false);
    expect(() => assertObservationSafe(betaObs, played.state)).not.toThrow();

    const legacyObs = observe(initial, "alpha", [], PARAMS);
    const legacyOwn = legacyObs.myOperatives.find((o) => o.id === "a1")!;
    expect("aplBonusThisActivation" in legacyOwn).toBe(false);
    expect("repeatLockedThisActivation" in legacyOwn).toBe(false);

    // 效用评分里的 APL 效率：3 APL 时 1AP 动作得 1/3，+1 后得 1/4
    const action = reposition("a1", { x: 5, y: 2 }, PARAMS);
    const plainObs = observe(initial, "alpha", [], PARAMS);
    expect(scoreAction(plainObs, action).apl).toBeCloseTo(1 / 3, 6);
    expect(scoreAction(alphaObs, action).apl).toBeCloseTo(1 / 4, 6);

    // RESOLUTE 忽略加成，效用 APL 仍为 3
    const resoluteState = mutabilityState({}, { chapterTactics: ["resolute"] });
    const resolutePlayed = commitOk(
      resoluteState,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const resoluteObs = observe(
      resolutePlayed.state,
      "alpha",
      legalActionsFor(resolutePlayed.state, PARAMS),
      PARAMS,
    );
    expect(scoreAction(resoluteObs, action).apl).toBeCloseTo(1 / 3, 6);
  });

  it("任务模式：firefight_ploy 触发 controller 刷新（Mutability +1 / Sickening −1）", () => {
    const missionRules = { vpFromTp: 2, vpRules: [], missionActions: [] };
    const zone = [
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      { x: 12, y: 8 },
      { x: 0, y: 8 },
    ];
    const base = makeDeployedState({
      cp: { alpha: 2, beta: 2 },
      missionRules,
      objectives: [
        {
          id: "center",
          kind: "primary",
          zone,
          controller: null,
          controlledTps: {},
        },
      ],
      terrain: [],
    });

    const mutState = patchOps(base, {
      a1: { keywords: [...TZEENTCH], position: { x: 4, y: 2 } },
      a2: { position: { x: 4, y: 10 } },
      b1: { position: { x: 6, y: 2 } },
      b2: { position: { x: 6, y: 10 } },
    });
    expect(mutState.objectives[0]!.controller).toBeNull();
    const mutPlayed = commitOk(
      mutState,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    expect(mutPlayed.state.objectives[0]!.controller).toBe("alpha");

    const sickState = patchOps(base, {
      a1: { keywords: [...SLAANESH], position: { x: 4, y: 2 } },
      a2: { position: { x: 4, y: 10 } },
      b1: { position: { x: 6, y: 2 } },
      b2: { position: { x: 6, y: 10 } },
    });
    expect(sickState.objectives[0]!.controller).toBeNull();
    const sickPlayed = commitOk(
      sickState,
      firefightPloy("alpha", "sickening_captivation", PARAMS, { targetId: "b1" }),
    );
    expect(sickPlayed.state.objectives[0]!.controller).toBe("alpha");
    expect(effectiveApl(findOperative(sickPlayed.state, "b1")!)).toBe(2);
  });
});
