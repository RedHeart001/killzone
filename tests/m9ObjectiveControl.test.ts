import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { assertObservationSafe, observe } from "../src/ai/observation";
import { scoreAction } from "../src/ai/utility";
import { missionRulesToRuntime, type MissionDefinition } from "../src/data/mission";
import { createMissionGame } from "../src/data/missionGame";
import { HIVESTORM_GREAT_GUN_FIRES_RULES } from "../src/data/missions/hivestorm";
import {
  chooseInitiative,
  counteract,
  deploy,
  endActivation,
  initiateTransmission,
  passGambit,
  rollInitiative,
  setOrder,
  shoot,
  startDeployment,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { hashJson, stateHash } from "../src/engine/canonical";
import { dropZonePolygon } from "../src/engine/dropZone";
import {
  actionCost,
  commit as commitRaw,
  endTurningPoint,
  enterTurningPoint,
  legalActions,
  OBJECTIVE_MARKER_DIAMETER_IN,
  operativeContestsObjective,
  refreshObjectiveControl,
  SHOCKWAVE_TOKEN,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type {
  Action,
  GameState,
  MissionActionRuntime,
  MissionRuntimeRules,
  ObjectiveState,
  Operative,
  Point,
  ReplayLog,
} from "../src/engine/types";
import { buildActionBar, actionCostText, describeAction } from "../src/ui/viewModel";
import { ctx, makeDeployedState, terrain } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

// ---------------------------------------------------------------------------
// Stage 32：objective 控制判定（APL contesting）与 INITIATE TRANSMISSION（§37）
//
// 控制口径来自 Wahapedia 二手转录（[W-CR]）：marker 40mm；within control range 的
// operative contest；总 APL 严格大于敌方才 control，平手无人控制；动作进行期间控制不变。
// 几何采用工程近似：objective.zone 为 contest 区域，基座相交且 marker 中心可见即 contest。
// ---------------------------------------------------------------------------

const ZONE: Point[] = [
  { x: 12, y: 9 },
  { x: 18, y: 9 },
  { x: 18, y: 13 },
  { x: 12, y: 13 },
];

const ACTION_RULE: MissionActionRuntime = {
  id: "initiate_transmission",
  ap: 1,
  forbiddenTurningPoints: [1],
  forbiddenInEnemyControlRange: true,
  effect: "objective_transmitting_until_next_tp",
};

function centerObjective(over: Partial<ObjectiveState> = {}): ObjectiveState {
  return {
    id: "center",
    kind: "primary",
    zone: ZONE.map((p) => ({ ...p })),
    controller: null,
    controlledTps: {},
    ...over,
  };
}

function runtimeRules(over: Partial<MissionRuntimeRules> = {}): MissionRuntimeRules {
  return {
    vpFromTp: 2,
    vpRules: [
      { id: "any_transmitting_objective", condition: "controls_any_transmitting", vp: 1 },
      {
        id: "more_transmitting_objectives_than_enemy",
        condition: "controls_more_transmitting_than_enemy",
        vp: 1,
      },
    ],
    missionActions: [
      {
        ...ACTION_RULE,
        forbiddenTurningPoints: [...ACTION_RULE.forbiddenTurningPoints],
      },
    ],
    ...over,
  };
}

function runtimeRulesWithoutActions(): MissionRuntimeRules {
  const { missionActions: _dropped, ...rest } = runtimeRules();
  return rest;
}

function missionState(over: Partial<GameState> = {}): GameState {
  return {
    ...makeDeployedState(),
    tp: 2,
    missionRules: runtimeRules(),
    objectives: [centerObjective()],
    terrain: [],
    ...over,
  };
}

function configureOps(
  state: GameState,
  config: Record<string, { position?: Point; patch?: Partial<Operative> }>,
): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => {
      const change = config[op.id];
      if (!change) return op;
      return {
        ...op,
        ...(change.position ? { position: { ...change.position } } : {}),
        ...(change.patch ?? {}),
      };
    }),
  };
}

/** 有效 INITIATE TRANSMISSION 场景：TP2、a1 在 center zone 内、敌方远处、center 己方控制。 */
function validTxState(over: Partial<GameState> = {}): GameState {
  const base = missionState({
    objectives: [centerObjective({ controller: "alpha" })],
    ...over,
  });
  return configureOps(base, { a1: { position: { x: 15, y: 11 } } });
}

function shootKillSeed(initial: GameState): string {
  for (let i = 0; i < 400; i++) {
    const seed = `m9-objective-kill-${i}`;
    const probe: GameState = { ...initial, rng: { seed, drawn: 0 } };
    const result = commit(probe, shoot("a1", "b1", KT3_PARAMS, "shoot:objective-kill"), ctx);
    if (result.ok && result.state.operatives.every((op) => op.id !== "b1")) return seed;
  }
  throw new Error("找不到能击杀 b1 的确定性种子");
}

/**
 * 供快照审计用的合法任务夹具：objective 区落在 alpha 部署区内，
 * 这样经真实 TP1 流程结束、TP2 开始时 objective 已由 alpha 控制。
 */
const TX_SNAPSHOT_MISSION: MissionDefinition = {
  id: "synthetic_stage32_tx_snapshot",
  name: "Synthetic Stage 32 TX Snapshot",
  source: "synthetic（仅测试夹具，非官方地图坐标）",
  dropZones: [
    { slot: "alpha", polygon: dropZonePolygon("top", KT3_PARAMS) },
    { slot: "beta", polygon: dropZonePolygon("bottom", KT3_PARAMS) },
  ],
  objectives: [
    {
      id: "center",
      kind: "primary",
      zone: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 3 },
        { x: 0, y: 3 },
      ],
    },
  ],
  terrain: [],
  rules: {
    vpFromTp: 2,
    source: "synthetic",
    vpRules: [
      { id: "any_transmitting", condition: { kind: "controls_any_transmitting" }, vp: 1, source: "synthetic" },
      {
        id: "more_transmitting",
        condition: { kind: "controls_more_transmitting_than_enemy" },
        vp: 1,
        source: "synthetic",
      },
    ],
    missionActions: [
      {
        id: "initiate_transmission",
        name: "INITIATE TRANSMISSION",
        ap: 1,
        forbiddenTurningPoints: [1],
        forbiddenInEnemyControlRange: true,
        effect: "objective_transmitting_until_next_tp",
        source: "synthetic",
      },
    ],
  },
};

interface RealTxPlay {
  initial: GameState;
  committed: GameState;
  prefixReplay: ReplayLog;
  fullReplay: ReplayLog;
  tp2Replay: ReplayLog;
}

/** 用真实 Action 从开局打到 TP2 的 initiate_transmission，供回放/快照审计测试。 */
function playRealTx(): RealTxPlay {
  let state = createMissionGame({
    seed: "stage32-real-tx",
    alpha: alphaRoster(),
    beta: betaRoster(),
    mission: TX_SNAPSHOT_MISSION,
  });
  const fullReplay = createReplay(state.rng.seed, KT3_PARAMS.edition);
  let recording: ReplayLog | null = null;
  const run = (action: Action): void => {
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(`真实流程动作 ${action.id} 应合法：${result.reason} / ${result.detail}`);
    }
    state = result.state;
    appendStep(fullReplay, result.step);
    if (recording) appendStep(recording, result.step);
  };
  const deployPoints: Record<string, Point[]> = {
    alpha: [
      { x: 2, y: 1.5 },
      { x: 7.5, y: 2 },
      { x: 12, y: 2 },
      { x: 16.5, y: 2 },
      { x: 21, y: 2 },
      { x: 25.5, y: 2 },
    ],
    beta: [
      { x: 3, y: 20 },
      { x: 7.5, y: 20 },
      { x: 12, y: 20 },
      { x: 16.5, y: 20 },
      { x: 21, y: 20 },
      { x: 25.5, y: 20 },
    ],
  };
  const idsByTeam: Record<string, string[]> = {
    alpha: alphaRoster().operatives.map((o) => o.id),
    beta: betaRoster().operatives.map((o) => o.id),
  };
  const stepStrategy = (): void => {
    if (state.subPhase !== "strategy") return;
    if (state.strategyStep === "roll") run(rollInitiative());
    else if (state.strategyStep === "decide") {
      const decider = state.initiativeDecider!;
      run(chooseInitiative(decider, decider, KT3_PARAMS));
    } else if (state.strategyStep === "gambits") run(passGambit(state.activeTeam!));
    else throw new Error(`未知 strategyStep：${String(state.strategyStep)}`);
  };
  const activateReady = (): void => {
    const team = state.activeTeam!;
    const ready = state.operatives.find(
      (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
    );
    if (!ready) throw new Error(`${team} 没有 ready 干员却仍在 Firefight`);
    if (!ready.activationStarted) run(setOrder(ready.id, "conceal"));
    run(endActivation(ready.id));
  };

  run(startDeployment());
  while (state.phase === "deploy") {
    const team = state.activeTeam!;
    const index = state.operatives.filter((o) => o.team === team && o.deployed).length;
    run(deploy(idsByTeam[team]![index]!, deployPoints[team]![index]!));
  }
  while (state.phase === "turning_point" && state.tp === 1) {
    if (state.subPhase === "strategy") stepStrategy();
    else activateReady();
  }
  if (state.phase !== "turning_point" || state.tp !== 2) throw new Error("真实流程应进入 TP2");

  const initial = structuredClone(state);
  const prefixReplay = structuredClone(fullReplay) as ReplayLog;
  const tp2Replay = createReplay(state.rng.seed, KT3_PARAMS.edition);
  recording = tp2Replay;

  stepStrategy(); // roll
  stepStrategy(); // decide
  while (state.subPhase === "strategy" && state.strategyStep === "gambits") {
    run(passGambit(state.activeTeam!));
  }
  while (state.subPhase === "firefight" && state.activeTeam !== "alpha") activateReady();
  if (state.subPhase !== "firefight" || state.activeTeam !== "alpha") {
    throw new Error("TP2 火拼应轮到 alpha");
  }
  const lead = state.operatives.find((o) => o.id === "a-lead")!;
  if (lead.activationState !== "ready" || !lead.deployed) throw new Error("a-lead 应 ready 且已部署");
  run(setOrder("a-lead", "conceal"));
  run(initiateTransmission("a-lead", "center", KT3_PARAMS));
  return {
    initial,
    committed: structuredClone(state),
    prefixReplay,
    fullReplay,
    tp2Replay,
  };
}

describe("objective 控制判定（Stage 32）", () => {
  it("contest 几何：基座与 zone 相交且 marker 中心可见；未部署/失能/区外/被阻挡不计", () => {
    expect(OBJECTIVE_MARKER_DIAMETER_IN).toBeCloseTo(40 / 25.4, 6);
    const base = makeDeployedState();
    const objective = centerObjective();
    const at = (position: Point, patch: Partial<Operative> = {}) => {
      const op: Operative = { ...base.operatives[0]!, position, ...patch };
      return operativeContestsObjective(base, op, objective, KT3_PARAMS);
    };

    expect(at({ x: 13, y: 11 })).toBe(true);
    // 圆心在区外但基座边缘压入 zone（距上边 0.8" ≤ baseRadius 1"）仍 contest
    expect(at({ x: 15, y: 8.2 })).toBe(true);
    expect(at({ x: 15, y: 7.9 })).toBe(false);
    expect(at({ x: 15, y: 11 }, { deployed: false })).toBe(false);
    expect(at({ x: 15, y: 11 }, { woundsCurrent: 0 })).toBe(false);

    // Blocking 地形完全挡住 operative 与 marker 中心之间的视线 ⇒ 不 contest
    const wall = terrain("wall", "blocking", [
      { x: 13, y: 10 },
      { x: 17, y: 10 },
      { x: 17, y: 10.2 },
      { x: 13, y: 10.2 },
    ]);
    const blocked: GameState = { ...base, terrain: [wall] };
    const blockedOp: Operative = { ...base.operatives[0]!, position: { x: 15, y: 9.3 } };
    expect(operativeContestsObjective(blocked, blockedOp, objective, KT3_PARAMS)).toBe(false);
    expect(operativeContestsObjective(base, blockedOp, objective, KT3_PARAMS)).toBe(true);
  });

  it("总 APL 严格大于敌方才控制；平手为 null；按 effective APL 求和并忽略未部署/失能者", () => {
    const tie = configureOps(missionState(), {
      a1: { position: { x: 13, y: 11 } },
      b1: { position: { x: 17, y: 11 } },
    });
    tie.objectives[0]!.controller = "alpha";
    expect(refreshObjectiveControl(tie, KT3_PARAMS)).toBe(true);
    expect(tie.objectives[0]!.controller).toBeNull();

    // 2 枚 alpha（3+3）> 1 枚 beta（3）⇒ alpha 控制
    const majority = configureOps(missionState(), {
      a1: { position: { x: 13, y: 11 } },
      a2: { position: { x: 15, y: 9.5 } },
      b1: { position: { x: 17, y: 11 } },
    });
    expect(refreshObjectiveControl(majority, KT3_PARAMS)).toBe(true);
    expect(majority.objectives[0]!.controller).toBe("alpha");

    // 用 APL 总和而非人数：alpha 3+2(stunned)=5 vs beta 3+3=6 ⇒ beta
    const aplSum = configureOps(missionState(), {
      a1: { position: { x: 13, y: 11 } },
      a2: {
        position: { x: 15, y: 9.5 },
        patch: { statuses: new Set(["stunned"]), stunTurns: 1 },
      },
      b1: { position: { x: 17, y: 11 } },
      b2: { position: { x: 15, y: 12 } },
    });
    refreshObjectiveControl(aplSum, KT3_PARAMS);
    expect(aplSum.objectives[0]!.controller).toBe("beta");

    // beta 的 b2 也被 Stun（APL 3→2）⇒ 5 vs 5 平手，无人控制
    aplSum.operatives = aplSum.operatives.map((op) =>
      op.id === "b2"
        ? { ...op, statuses: new Set(["stunned"]), stunTurns: 1 }
        : op,
    );
    expect(refreshObjectiveControl(aplSum, KT3_PARAMS)).toBe(true);
    expect(aplSum.objectives[0]!.controller).toBeNull();

    // 未部署与失能（woundsCurrent=0）的干员不计入 contest APL
    for (const patch of [{ deployed: false }, { woundsCurrent: 0 }] as const) {
      const filtered = configureOps(missionState(), {
        a1: { position: { x: 13, y: 11 } },
        a2: { position: { x: 15, y: 9.5 }, patch },
        b1: { position: { x: 17, y: 11 } },
      });
      refreshObjectiveControl(filtered, KT3_PARAMS);
      expect(filtered.objectives[0]!.controller).toBeNull();
    }

    // 0 vs 0（无人 contest）⇒ 无人控制，旧 controller 被清空
    const empty = missionState();
    empty.objectives[0]!.controller = "alpha";
    expect(refreshObjectiveControl(empty, KT3_PARAMS)).toBe(true);
    expect(empty.objectives[0]!.controller).toBeNull();
  });

  it("仅在 mission 且带 missionRules 时刷新；TP 结束累计 controlledTps；进入下个 TP 清除 transmitting", () => {
    const state = configureOps(missionState({ tp: 1 }), {
      a1: { position: { x: 15, y: 11 } },
    });
    state.objectives[0]!.transmitting = true;
    endTurningPoint(state, KT3_PARAMS);
    expect(state.tp).toBe(2);
    expect(state.objectives[0]!.controller).toBe("alpha");
    expect(state.objectives[0]!.controlledTps).toEqual({ alpha: 1 });
    expect(state.objectives[0]!.transmitting).toBe(false);

    // TP2 结束：alpha 离开、beta 进入 ⇒ controller 换手并累计 beta 的 controlledTps
    state.operatives = state.operatives.map((op) => {
      if (op.id === "a1") return { ...op, position: { x: 4, y: 2 } };
      if (op.id === "b1") return { ...op, position: { x: 15, y: 11 } };
      return op;
    });
    endTurningPoint(state, KT3_PARAMS);
    expect(state.tp).toBe(3);
    expect(state.objectives[0]!.controller).toBe("beta");
    expect(state.objectives[0]!.controlledTps).toEqual({ alpha: 1, beta: 1 });

    // 无 missionRules 的旧任务与开放对战：refresh 不改写 controller（状态哈希不变）
    const legacy = configureOps(missionState(), {
      a1: { position: { x: 13, y: 11 } },
      b1: { position: { x: 17, y: 11 } },
    });
    const { missionRules: _dropped, ...withoutRules } = legacy;
    withoutRules.objectives[0]!.controller = "beta";
    const legacyHash = stateHash(withoutRules);
    expect(refreshObjectiveControl(withoutRules, KT3_PARAMS)).toBe(false);
    expect(withoutRules.objectives[0]!.controller).toBe("beta");
    expect(stateHash(withoutRules)).toBe(legacyHash);

    const openPlay: GameState = {
      ...structuredClone(legacy),
      mode: "open_play",
      objectives: [centerObjective({ controller: "beta", controlledTps: { alpha: 2 } })],
    };
    const openHash = stateHash(openPlay);
    expect(refreshObjectiveControl(openPlay, KT3_PARAMS)).toBe(false);
    expect(openPlay.objectives[0]!.controller).toBe("beta");
    expect(stateHash(openPlay)).toBe(openHash);

    // 旧任务 TP 结束不做控制刷新/累计
    const legacyBefore = structuredClone(withoutRules);
    legacyBefore.phase = "turning_point";
    legacyBefore.tp = 2;
    legacyBefore.objectives[0]!.controlledTps = { alpha: 2 };
    legacyBefore.objectives[0]!.controller = "beta";
    endTurningPoint(legacyBefore, KT3_PARAMS);
    expect(legacyBefore.objectives[0]!.controller).toBe("beta");
    expect(legacyBefore.objectives[0]!.controlledTps).toEqual({ alpha: 2 });

    const directClear = missionState();
    directClear.objectives[0]!.transmitting = true;
    enterTurningPoint(directClear, 2);
    expect(directClear.objectives[0]!.transmitting).toBe(false);
  });

  it("动作进行中不刷新控制：apply 后 controller 仍为旧值，commit 结束才按失能结果刷新；end_activation / choose_initiative 后也会刷新", () => {
    // a1（stunned：APL 2）在 zone 左，b1（1 伤，APL 3）在 zone 右 ⇒ 初始 beta 控制
    const base = configureOps(missionState({ objectives: [centerObjective()] }), {
      a1: {
        position: { x: 12.5, y: 11 },
        patch: { statuses: new Set(["stunned"]), stunTurns: 1, order: "engage", activationStarted: true },
      },
      b1: { position: { x: 17.5, y: 11 }, patch: { woundsCurrent: 1 } },
    });
    refreshObjectiveControl(base, KT3_PARAMS);
    expect(base.objectives[0]!.controller).toBe("beta");

    // 关闭 Command Re-roll 窗口：让 action.apply 一次性完成，聚焦「动作中不刷新控制」。
    const noCpBase: GameState = { ...base, cp: { alpha: 0, beta: 0 } };
    const seed = shootKillSeed(noCpBase);
    const initial: GameState = { ...noCpBase, rng: { seed, drawn: 0 } };
    const action = shoot("a1", "b1", KT3_PARAMS, "shoot:objective-kill");
    const applied = action.apply(initial, ctx);
    if ("aborted" in applied) throw new Error(applied.reason);
    expect(applied.operatives.some((op) => op.id === "b1")).toBe(false);
    // 动作 apply 期间（b1 已失能移除）controller 仍是动作开始前的值
    expect(applied.objectives[0]!.controller).toBe("beta");

    const committed = commit(initial, action, ctx);
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("unreachable");
    expect(committed.state.objectives[0]!.controller).toBe("alpha");

    // end_activation：a1 的 Stun 到期（APL 2→3），beta 3 vs alpha 3 ⇒ controller 变 null
    const stunnedEnd = configureOps(missionState({ objectives: [centerObjective()] }), {
      a1: {
        position: { x: 13, y: 11 },
        patch: { statuses: new Set(["stunned"]), stunTurns: 1, order: "engage", activationStarted: true },
      },
      b1: { position: { x: 17, y: 11 } },
    });
    refreshObjectiveControl(stunnedEnd, KT3_PARAMS);
    expect(stunnedEnd.objectives[0]!.controller).toBe("beta");
    const ended = commit(stunnedEnd, endActivation("a1"), ctx);
    expect(ended.ok).toBe(true);
    if (!ended.ok) throw new Error("unreachable");
    expect(ended.state.operatives.find((op) => op.id === "a1")!.statuses.has("stunned")).toBe(false);
    expect(ended.state.objectives[0]!.controller).toBeNull();

    // choose_initiative 的 Ready step 之后刷新 controller
    const strategy = configureOps(
      missionState({
        tp: 2,
        phase: "turning_point",
        subPhase: "strategy",
        strategyStep: "decide",
        initiativeDecider: "alpha",
        activeTeam: "alpha",
        activeOperativeId: null,
        objectives: [centerObjective({ controller: "beta" })],
      }),
      { a1: { position: { x: 13, y: 11 } } },
    );
    const decided = commit(strategy, chooseInitiative("alpha", "alpha", KT3_PARAMS), ctx);
    expect(decided.ok).toBe(true);
    if (!decided.ok) throw new Error("unreachable");
    expect(decided.state.objectives[0]!.controller).toBe("alpha");
  });
});

describe("INITIATE TRANSMISSION 任务动作（Stage 32）", () => {
  it("合法性：TP1、敌方 control range、非己方控制、已 transmitting、无规则/开放对战/旧任务均被拒；规则开关数据驱动", () => {
    const base = validTxState();

    const tp1: GameState = { ...base, tp: 1 };
    const tp1Result = commit(tp1, initiateTransmission("a1", "center", KT3_PARAMS), ctx);
    expect(tp1Result.ok).toBe(false);
    if (!tp1Result.ok) expect(tp1Result.reason).toBe("illegal");
    expect(tp1.objectives[0]!.transmitting).not.toBe(true);

    // 规则允许时 TP1 可执行（forbiddenTurningPoints 为空）
    const tp1Allowed: GameState = {
      ...tp1,
      missionRules: runtimeRules({
        missionActions: [{ ...ACTION_RULE, forbiddenTurningPoints: [] }],
      }),
    };
    expect(commit(tp1Allowed, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(true);

    // b1 进入 a1 的 control range（可见、基座距离 ≤1"）⇒ 禁用
    const nearEnemy = configureOps(base, { b1: { position: { x: 16.5, y: 11 } } });
    const nearResult = commit(nearEnemy, initiateTransmission("a1", "center", KT3_PARAMS), ctx);
    expect(nearResult.ok).toBe(false);
    if (!nearResult.ok) expect(nearResult.reason).toBe("illegal");

    const nearAllowed: GameState = {
      ...configureOps(base, { b1: { position: { x: 20, y: 20 } } }),
      missionRules: runtimeRules({
        missionActions: [{ ...ACTION_RULE, forbiddenInEnemyControlRange: false }],
      }),
      operatives: nearEnemy.operatives,
    };
    expect(commit(nearAllowed, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(true);

    for (const controller of [null, "beta"] as const) {
      const notOwned = validTxState();
      notOwned.objectives[0]!.controller = controller;
      expect(commit(notOwned, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(false);
    }

    const already = validTxState();
    already.objectives[0]!.transmitting = true;
    expect(commit(already, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(false);

    expect(commit(validTxState(), initiateTransmission("a1", "missing", KT3_PARAMS), ctx).ok).toBe(false);

    const { missionRules: _dropped, ...withoutRules } = validTxState();
    expect(commit(withoutRules, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(false);

    const openPlay: GameState = { ...validTxState(), mode: "open_play" };
    expect(commit(openPlay, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(false);

    const noActions = validTxState({ missionRules: runtimeRulesWithoutActions() });
    expect(commit(noActions, initiateTransmission("a1", "center", KT3_PARAMS), ctx).ok).toBe(false);

    // 带 Shockwave token 且仍有不带 token 的 ready 友方 ⇒ 激活闸门拦截
    const tokenBlocked = configureOps(validTxState(), {
      a1: { patch: { statuses: new Set([SHOCKWAVE_TOKEN]) } },
    });
    const tokenResult = commit(tokenBlocked, initiateTransmission("a1", "center", KT3_PARAMS), ctx);
    expect(tokenResult.ok).toBe(false);
    if (!tokenResult.ok) expect(tokenResult.detail).toMatch(/Shockwave/);
  });

  it("执行：写入 transmitting、按规则数据扣 AP（含 ap=2）、每次激活限一次、ActionSpec 校验/重建往返", () => {
    const initial = validTxState({
      objectives: [
        centerObjective({ controller: "alpha" }),
        centerObjective({ id: "second", controller: "alpha" }),
      ],
    });
    const action = initiateTransmission("a1", "center", KT3_PARAMS);
    const result = commit(initial, action, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.detail);
    expect(result.step.actionKind).toBe("initiate_transmission");
    expect(result.step.cost).toEqual({ ap: 1 });
    expect(result.step.action).toEqual({
      id: action.id,
      kind: "initiate_transmission",
      actorId: "a1",
      objectiveId: "center",
    });
    const actor = result.state.operatives.find((op) => op.id === "a1")!;
    expect(actor.aplSpent).toBe(1);
    expect(actor.actionsUsed.has("initiate_transmission")).toBe(true);
    expect(result.state.objectives.find((o) => o.id === "center")!.transmitting).toBe(true);
    expect(result.state.objectives.find((o) => o.id === "second")!.transmitting).not.toBe(true);

    // 同一激活限一次：即使第二个 objective 也由己方控制且未 transmitting，仍被引擎闸门拒绝
    const second = commit(
      result.state,
      initiateTransmission("a1", "second", KT3_PARAMS),
      ctx,
    );
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.detail).toMatch(/initiate_transmission/);

    // 成本取自 missionRules.missionActions[].ap：ap=2 时扣 2AP 且界面成本文本同步
    const ap2State = validTxState({
      missionRules: runtimeRules({
        missionActions: [{ ...ACTION_RULE, ap: 2 }],
      }),
    });
    const ap2Action = initiateTransmission("a1", "center", KT3_PARAMS);
    expect(actionCost(ap2Action, ap2State, KT3_PARAMS)).toEqual({ ap: 2 });
    expect(actionCostText(ap2Action, ap2State, KT3_PARAMS)).toBe("2AP");
    const ap2Result = commit(ap2State, ap2Action, ctx);
    expect(ap2Result.ok).toBe(true);
    if (!ap2Result.ok) throw new Error(ap2Result.detail);
    expect(ap2Result.step.cost).toEqual({ ap: 2 });
    expect(ap2Result.state.operatives.find((op) => op.id === "a1")!.aplSpent).toBe(2);

    // ActionSpec：空 objectiveId 被拒；合法 spec 可经 actionFromSpec 重建并提交
    const spec = {
      id: "tx-rebuilt",
      kind: "initiate_transmission",
      actorId: "a1",
      objectiveId: "center",
    } as const;
    const checked = checkActionSpec(spec);
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error(checked.error);
    const bad = checkActionSpec({ ...spec, objectiveId: " " });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/action\.objectiveId/);
    const rebuilt = actionFromSpec(checked.spec, KT3_PARAMS);
    expect(rebuilt.kind).toBe("initiate_transmission");
    expect(rebuilt.actorId).toBe("a1");
    expect(rebuilt.spec).toEqual(spec);
    const rebuiltResult = commit(validTxState(), rebuilt, ctx);
    expect(rebuiltResult.ok).toBe(true);
    if (rebuiltResult.ok) expect(rebuiltResult.step.actionKind).toBe("initiate_transmission");
  });

  it("反制窗口中可作为免费 1AP 动作执行，并自动结束反制、交接回合", () => {
    const base = missionState({
      tp: 2,
      activeTeam: "alpha",
      activeOperativeId: null,
      counteracting: false,
      objectives: [centerObjective({ controller: "alpha" })],
    });
    const waiting = configureOps(base, {
      a1: {
        position: { x: 15, y: 11 },
        patch: {
          activationState: "expended",
          activationStarted: false,
          order: "engage",
          counteractedThisTp: false,
        },
      },
      a2: {
        patch: { activationState: "expended", activationStarted: false, order: "engage" },
      },
    });

    const started = commit(waiting, counteract("a1"), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error(started.detail);
    expect(started.state.counteracting).toBe(true);
    expect(started.state.activeOperativeId).toBe("a1");

    const used = commit(started.state, initiateTransmission("a1", "center", KT3_PARAMS), ctx);
    expect(used.ok).toBe(true);
    if (!used.ok) throw new Error(used.detail);
    expect(used.step.cost).toEqual({ ap: 1 });
    expect(used.state.objectives[0]!.transmitting).toBe(true);
    expect(used.state.counteracting).toBe(false);
    expect(used.state.activeOperativeId).toBeNull();
    expect(used.state.activeTeam).toBe("beta");
    const actor = used.state.operatives.find((op) => op.id === "a1")!;
    expect(actor.counteractedThisTp).toBe(true);
    expect(actor.aplSpent).toBe(0);
    expect(actor.actionsUsed.size).toBe(0);
  });

  it("动作 → transmitting → TP 结束累计 controlledTps 并按 Hivestorm 两条条件结算 VP → 下个 TP 清除", () => {
    const state = configureOps(
      missionState({
        tp: 2,
        missionRules: missionRulesToRuntime(HIVESTORM_GREAT_GUN_FIRES_RULES),
        objectives: [centerObjective()],
      }),
      { a1: { position: { x: 15, y: 11 } } },
    );
    expect(refreshObjectiveControl(state, KT3_PARAMS)).toBe(true);
    expect(state.objectives[0]!.controller).toBe("alpha");

    const tx = commit(state, initiateTransmission("a1", "center", KT3_PARAMS), ctx);
    expect(tx.ok).toBe(true);
    if (!tx.ok) throw new Error(tx.detail);
    expect(tx.state.objectives[0]!.transmitting).toBe(true);

    const finishedTp2 = structuredClone(tx.state);
    endTurningPoint(finishedTp2, KT3_PARAMS);
    expect(finishedTp2.tp).toBe(3);
    expect(finishedTp2.vp).toEqual({ alpha: 2, beta: 0 });
    expect(finishedTp2.vpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
    ]);
    const objective = finishedTp2.objectives[0]!;
    expect(objective.controller).toBe("alpha");
    expect(objective.controlledTps).toEqual({ alpha: 1 });
    expect(objective.transmitting).toBe(false);
  });

  it("回放可复现（N2）、快照往返保真；畸形 missionActions 被快照结构校验拒绝", () => {
    const play = playRealTx();
    expect(play.initial.tp).toBe(2);
    expect(play.initial.objectives[0]!.controller).toBe("alpha");
    expect(play.initial.objectives[0]!.transmitting).not.toBe(true);
    expect(play.committed.objectives[0]!.transmitting).toBe(true);
    expect(play.committed.objectives[0]!.controller).toBe("alpha");
    expect(
      play.committed.operatives.find((op) => op.id === "a-lead")!.actionsUsed.has(
        "initiate_transmission",
      ),
    ).toBe(true);

    const replayed = replayGame(play.initial, play.tp2Replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(play.committed));
    expect(replayed.state.objectives[0]!.transmitting).toBe(true);
    const replayedAgain = replayGame(play.initial, play.tp2Replay, KT3_PARAMS);
    expect(replayedAgain.hashes).toEqual(replayed.hashes);

    const raw = exportSnapshot(play.committed, play.fullReplay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(restored.stateHash).toBe(stateHash(play.committed));
    expect(restored.state).toEqual(play.committed);
    expect(restored.state.objectives[0]!.transmitting).toBe(true);
    expect(restored.state.missionRules?.missionActions).toEqual([
      {
        id: "initiate_transmission",
        ap: 1,
        forbiddenTurningPoints: [1],
        forbiddenInEnemyControlRange: true,
        effect: "objective_transmitting_until_next_tp",
      },
    ]);
    const runtimeAction = restored.state.missionRules!.missionActions![0]!;
    expect(Object.keys(runtimeAction).sort()).toEqual([
      "ap",
      "effect",
      "forbiddenInEnemyControlRange",
      "forbiddenTurningPoints",
      "id",
    ]);
    const txStep = restored.replay.steps.find((step) => step.actionKind === "initiate_transmission");
    expect(txStep?.action).toEqual({
      id: "initiateTransmission:a-lead:center",
      kind: "initiate_transmission",
      actorId: "a-lead",
      objectiveId: "center",
    });

    // TP2 开始（尚未 transmitting）的快照也一致
    const startRaw = exportSnapshot(play.initial, play.prefixReplay, KT3_PARAMS);
    const restoredStart = importSnapshot(startRaw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(restoredStart.stateHash).toBe(stateHash(play.initial));
    expect(restoredStart.state).toEqual(play.initial);
    expect(restoredStart.state.objectives[0]!.transmitting).not.toBe(true);

    type JsonEnvelope = Record<string, any>;
    const tampered = (mutate: (state: JsonEnvelope) => void): string => {
      const envelope = JSON.parse(startRaw) as JsonEnvelope;
      mutate(envelope.state);
      envelope.stateHash = hashJson(envelope.state);
      return JSON.stringify(envelope);
    };

    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions.push(structuredClone(s.missionRules.missionActions[0]));
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[1\].*id 重复/);
    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions[0].id = " ";
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[0\]\.id/);
    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions[0].ap = -1;
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[0\]\.ap/);
    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions[0].forbiddenTurningPoints = [0];
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[0\]\.forbiddenTurningPoints\[0\]/);
    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions[0].forbiddenInEnemyControlRange = "yes";
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[0\]\.forbiddenInEnemyControlRange/);
    expect(() =>
      importSnapshot(
        tampered((s) => {
          s.missionRules.missionActions[0].effect = "bogus";
        }),
        KT3_PARAMS.edition,
      ),
    ).toThrow(/missionActions\[0\]\.effect/);
  });
});

describe("objective 控制与任务动作的 AI/界面接线（Stage 32）", () => {
  it("Observation 暴露公开 transmitting；候选/效用只对己方控制且未 transmitting 的 objective 枚举任务动作", () => {
    const base = validTxState();
    const state: GameState = {
      ...base,
      objectives: [
        centerObjective({ controller: "alpha" }),
        centerObjective({ id: "enemy_owned", controller: "beta" }),
        centerObjective({ id: "already_tx", controller: "alpha", transmitting: true }),
      ],
    };
    const candidates = enumerateCandidates(state, KT3_PARAMS);
    const txCandidates = candidates.filter((action) => action.kind === "initiate_transmission");
    expect(txCandidates).toHaveLength(1);
    const txAction = txCandidates[0]!;
    expect(txAction.actorId).toBe("a1");
    expect(txAction.spec).toEqual({
      id: expect.stringContaining("initiateTransmission:a1:center"),
      kind: "initiate_transmission",
      actorId: "a1",
      objectiveId: "center",
    });

    const legal = legalActions(candidates, state, ctx);
    expect(legal.some((action) => action.kind === "initiate_transmission")).toBe(true);

    const obs = observe(state, "alpha", legal, KT3_PARAMS);
    assertObservationSafe(obs, state);
    expect(obs.objectives.map((o) => [o.id, o.transmitting])).toEqual([
      ["center", false],
      ["enemy_owned", false],
      ["already_tx", true],
    ]);
    const score = scoreAction(obs, txAction);
    expect(score.objective).toBeGreaterThan(0);
    expect(scoreAction(obs, initiateTransmission("a1", "already_tx", KT3_PARAMS)).objective).toBe(0);

    // 无 missionRules 或无 missionActions 时不枚举该动作
    const { missionRules: _dropped, ...legacy } = state;
    expect(
      enumerateCandidates(legacy, KT3_PARAMS).some((a) => a.kind === "initiate_transmission"),
    ).toBe(false);
    const noRule = { ...state, missionRules: runtimeRulesWithoutActions() };
    expect(
      enumerateCandidates(noRule, KT3_PARAMS).some((a) => a.kind === "initiate_transmission"),
    ).toBe(false);

    const label = describeAction(txAction, state, KT3_PARAMS);
    expect(label).toContain("发起传输");
    expect(label).toContain("center");
    const bar = buildActionBar(state, KT3_PARAMS, [txAction], "a1", null);
    const common = bar.sections.find((section) => section.id === "common");
    expect(common?.options).toHaveLength(1);
    expect(common?.options[0]).toMatchObject({
      kind: "initiate_transmission",
      label,
      costText: "1AP",
      group: "common",
    });
  });
});
