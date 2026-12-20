import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import type {
  GameState,
  MissionRuntimeRules,
  ObjectiveState,
  ReplayLog,
} from "../src/engine/types";
import {
  SHOCKWAVE_TOKEN,
  type BattleReport,
} from "../src/ui/engineBridge";
import { computeBoardLayout, renderBoard } from "../src/ui/renderBoard";
import {
  buildGameView,
  buildMissionView,
  buildPhaseIndicator,
  massifBallistusEdgeText,
  missionActionConstraintTexts,
  missionTpRuleLines,
  missionTpRuleSchedule,
  missionVpRuleText,
  objectiveBoardLabel,
  missionScoringStatusText,
  statusDescription,
  statusLabel,
  type GameView,
} from "../src/ui/viewModel";
import { makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

// ---------------------------------------------------------------------------
// Stage 33：任务规则 / objective / VP / transmitting / Shockwave token / 随机边
// 在 viewModel、战报与棋盘渲染中的展示（纯逻辑层，§38）。
// ---------------------------------------------------------------------------

const ZONE_A = [
  { x: 12, y: 9 },
  { x: 18, y: 9 },
  { x: 18, y: 13 },
  { x: 12, y: 13 },
];

const ACTION = {
  id: "initiate_transmission",
  ap: 1,
  forbiddenTurningPoints: [1],
  forbiddenInEnemyControlRange: true,
  effect: "objective_transmitting_until_next_tp",
} as const;

const RULES: MissionRuntimeRules = {
  vpFromTp: 2,
  vpRules: [
    { id: "any_transmitting", condition: "controls_any_transmitting", vp: 1 },
    { id: "more_transmitting", condition: "controls_more_transmitting_than_enemy", vp: 1 },
  ],
  moveStatModifiers: [
    { tp: 1, deltaIn: 1 },
    { tp: 4, deltaIn: -2 },
  ],
  dashStumble: [{ tp: 4, onRoll: 1, maxMoveIn: 1 }],
  randomMassifBallistusEdge: true,
  readyStepEffects: [{ tp: 3, heavyDamageDice: "D3+1", shockwaveToken: true }],
  missionActions: [{ ...ACTION, forbiddenTurningPoints: [...ACTION.forbiddenTurningPoints] }],
};

function objectives(): ObjectiveState[] {
  return [
    {
      id: "center",
      kind: "primary",
      zone: ZONE_A.map((p) => ({ ...p })),
      controller: "alpha",
      controlledTps: { alpha: 2, beta: 1 },
      transmitting: true,
    },
    {
      id: "flank",
      kind: "secondary",
      zone: ZONE_A.map((p) => ({ ...p })),
      controller: null,
      controlledTps: { beta: 1 },
    },
  ];
}

function missionState(over: Partial<GameState> = {}): GameState {
  return makeDeployedState({
    mode: "mission",
    tp: 3,
    missionRules: RULES,
    objectives: objectives(),
    massifBallistusEdge: "left",
    vp: { alpha: 2, beta: 0 },
    vpLedger: [
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
    ],
    operatives: makeDeployedState().operatives.map((op) =>
      op.id === "a1"
        ? {
            ...op,
            statuses: new Set<string>([SHOCKWAVE_TOKEN, "stunned"]),
            stunTurns: 1,
          }
        : op,
    ),
    terrain: [],
    ...over,
  });
}

function openPlayState(): GameState {
  return createOpenPlayGame({
    seed: "m9-display-open-play",
    alpha: alphaRoster(),
    beta: betaRoster(),
  });
}

function viewOf(state: GameState): GameView {
  const replay: ReplayLog = createReplay(state.rng.seed, KT3_PARAMS.edition);
  return buildGameView({
    session: { state, replay, params: KT3_PARAMS, seed: state.rng.seed, initial: state },
    selectedOperativeId: null,
    selectedTargetId: null,
    activeTool: "select",
    moveMode: null,
    measureResult: null,
    deployPreview: null,
    movePreview: null,
  });
}

describe("Stage 33 任务展示 VM 与派生", () => {
  it("状态/目标/VP/动作标签与约束文案由引擎状态确定性派生", () => {
    expect(statusLabel("stunned")).toBe("Stunned（眩晕）");
    expect(statusLabel(SHOCKWAVE_TOKEN)).toContain("Shockwave token");
    expect(statusLabel("custom_status")).toBe("custom_status");
    expect(statusDescription(SHOCKWAVE_TOKEN)).toContain("expended");
    expect(statusDescription(SHOCKWAVE_TOKEN)).toContain("Shockwave token");
    expect(statusDescription("stunned")).toContain("APL −1");
    expect(statusDescription("custom_status")).toBe("custom_status");

    expect(objectiveBoardLabel({ id: "center", controller: "alpha", transmitting: true })).toBe(
      "目标 center · Alpha · 传输中",
    );
    expect(objectiveBoardLabel({ id: "flank", controller: null })).toBe("目标 flank");
    expect(objectiveBoardLabel({ id: "flank", controller: "beta", transmitting: false })).toBe(
      "目标 flank · Beta",
    );

    expect(
      missionVpRuleText({ id: "x", condition: "controls_any_transmitting", vp: 1 }),
    ).toContain("+1VP");
    expect(
      missionVpRuleText({
        id: "y",
        condition: "controls_more_transmitting_than_enemy",
        vp: 2,
      }),
    ).toContain("严格多于敌方");

    expect(missionActionConstraintTexts(RULES.missionActions![0]!)).toEqual([
      "TP1 不可执行",
      "不可在敌方 control range 内执行",
    ]);
    expect(massifBallistusEdgeText(true, "right")).toBe("Massif Ballistus 边：右边（right）");
    expect(massifBallistusEdgeText(true, null)).toContain("尚未确定");
    expect(massifBallistusEdgeText(false, null)).toBeNull();

    expect(missionTpRuleLines(RULES, 1).join("")).toContain("+1″");
    expect(missionTpRuleLines(RULES, 4).join("")).toContain("−2″");
    expect(missionTpRuleLines(RULES, 4).join("")).toContain("Dash 失误");
    expect(missionTpRuleLines(RULES, 3).join("")).toContain("D3+1");
    expect(missionTpRuleLines(RULES, 3).join("")).toContain("Shockwave token");
    expect(missionTpRuleLines(RULES, 2)).toEqual([]);
    expect(missionTpRuleSchedule(RULES).map((row) => row.tp)).toEqual([1, 3, 4]);

    const state = missionState();
    expect(missionScoringStatusText(state, 2)).toContain("本 TP 结束时会结算任务 VP");
    expect(missionScoringStatusText({ ...state, tp: 1 }, 2)).toContain("本 TP 结束不结算");
    expect(
      missionScoringStatusText({ ...state, phase: "game_end", tp: 4 }, 2),
    ).toContain("对局已结束");
  });

  it("buildMissionView 仅对 mission + missionRules 返回非 null；开放对战与旧任务返回 null", () => {
    expect(buildMissionView(openPlayState())).toBeNull();
    // 旧任务/夹具：mode mission 但无 missionRules
    expect(buildMissionView(makeDeployedState())).toBeNull();
    // 防御性门控：即使开放对战意外带规则也不展示任务面板
    expect(buildMissionView({ ...openPlayState(), missionRules: RULES })).toBeNull();

    const view = viewOf(missionState());
    expect(view.mission).not.toBeNull();
    expect(viewOf(openPlayState()).mission).toBeNull();
    expect(viewOf(makeDeployedState()).mission).toBeNull();

    const mission = view.mission!;
    expect(mission.currentTp).toBe(3);
    expect(mission.vpFromTp).toBe(2);
    expect(mission.vpFromTpText).toContain("TP2");
    expect(mission.scoringStatusText).toContain("本 TP 结束时会结算任务 VP");
    expect(mission.vpRules).toEqual([
      {
        id: "any_transmitting",
        condition: "controls_any_transmitting",
        conditionLabel: "控制至少 1 个 transmitting objective marker",
        vp: 1,
        text: "控制至少 1 个 transmitting objective marker → +1VP",
      },
      {
        id: "more_transmitting",
        condition: "controls_more_transmitting_than_enemy",
        conditionLabel: "控制的 transmitting objective marker 数严格多于敌方",
        vp: 1,
        text: "控制的 transmitting objective marker 数严格多于敌方 → +1VP",
      },
    ]);
    expect(mission.objectives).toEqual([
      {
        id: "center",
        kind: "primary",
        kindLabel: "主要 Objective",
        controller: "alpha",
        controllerLabel: "Alpha 控制",
        controlledTps: { alpha: 2, beta: 1 },
        controlledTpsText: "Alpha 2 · Beta 1",
        transmitting: true,
        boardLabel: "目标 center · Alpha · 传输中",
      },
      {
        id: "flank",
        kind: "secondary",
        kindLabel: "次要 Objective",
        controller: null,
        controllerLabel: "未被控制",
        controlledTps: { alpha: 0, beta: 1 },
        controlledTpsText: "Alpha 0 · Beta 1",
        transmitting: false,
        boardLabel: "目标 flank",
      },
    ]);
    expect(mission.massifEdge).toEqual({
      required: true,
      edge: "left",
      text: "Massif Ballistus 边：左边（left）",
    });
    expect(mission.currentTpLines.join("；")).toContain("Ready step");
    expect(mission.tpSchedule.map((row) => row.tp)).toEqual([1, 3, 4]);
    expect(mission.actions).toEqual([
      {
        id: "initiate_transmission",
        label: "发起传输 INITIATE TRANSMISSION",
        ap: 1,
        costText: "1AP",
        constraints: ["TP1 不可执行", "不可在敌方 control range 内执行"],
        effectText: "目标 objective 进入 transmitting，直到下个 TP 开始",
      },
    ]);
    expect(mission.shockwaveTokenRequired).toBe(true);
    expect(mission.shockwaveOperatives).toEqual([
      { id: "a1", label: "a1", team: "alpha", teamLabel: "Alpha" },
    ]);

    // 随机边未确定时给出显式提示（不编造）
    const undetermined = buildMissionView(
      missionState({ massifBallistusEdge: undefined }),
    )!;
    expect(undetermined.massifEdge?.edge).toBeNull();
    expect(undetermined.massifEdge?.text).toContain("尚未确定");
  });

  it("终局阶段文案区分任务模式与开放对战（旧开放对战文案不变）", () => {
    const result = { outcome: "draw" as const, winner: null, vp: { alpha: 0, beta: 0 }, tp: 4, basis: "vp_comparison" as const };
    const missionEnd = buildPhaseIndicator(
      missionState({ phase: "game_end", tp: 4, subPhase: null, result }),
      KT3_PARAMS,
    );
    expect(missionEnd.subtitle).toContain("任务模式按任务规则结算任务 VP");
    expect(missionEnd.subtitle).not.toContain("无任务开放对战");

    const openEnd = buildPhaseIndicator(
      makeDeployedState({ mode: "open_play", phase: "game_end", tp: 4, subPhase: null, result }),
      KT3_PARAMS,
    );
    expect(openEnd.subtitle).toContain("无任务开放对战不结算任务 VP");

    // 旧任务（mode mission 但无 missionRules）保持开放对战口径
    const legacyEnd = buildPhaseIndicator(
      makeDeployedState({ phase: "game_end", tp: 4, subPhase: null, result }),
      KT3_PARAMS,
    );
    expect(legacyEnd.subtitle).toContain("无任务开放对战不结算任务 VP");
  });

  it("展示派生均为只读：不改写状态，状态哈希不变", () => {
    const state = missionState();
    const before = stateHash(state);
    const snapshot = structuredClone(state);
    buildMissionView(state);
    viewOf(state);
    buildReport(state);
    buildPhaseIndicator(state, KT3_PARAMS);
    expect(stateHash(state)).toBe(before);
    expect(state).toEqual(snapshot);
  });
});

describe("Stage 33 战报任务摘要（§38）", () => {
  it("mission + missionRules：写入 mission 摘要与 objective.transmitting；数据为副本", () => {
    const state = missionState();
    const report: BattleReport = buildReport(state);
    expect(report.mission).toBeDefined();
    expect(report.mission).toEqual({
      vpFromTp: 2,
      vpRules: [
        { id: "any_transmitting", condition: "controls_any_transmitting", vp: 1 },
        { id: "more_transmitting", condition: "controls_more_transmitting_than_enemy", vp: 1 },
      ],
      vpLedger: [
        { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
        { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      ],
      randomMassifBallistusEdge: true,
      massifBallistusEdge: "left",
      moveStatModifiers: [
        { tp: 1, deltaIn: 1 },
        { tp: 4, deltaIn: -2 },
      ],
      dashStumble: [{ tp: 4, onRoll: 1, maxMoveIn: 1 }],
      readyStepEffects: [{ tp: 3, heavyDamageDice: "D3+1", shockwaveToken: true }],
      missionActions: [
        {
          id: "initiate_transmission",
          ap: 1,
          forbiddenTurningPoints: [1],
          forbiddenInEnemyControlRange: true,
          effect: "objective_transmitting_until_next_tp",
        },
      ],
      transmittingObjectives: ["center"],
      shockwaveOperatives: ["a1"],
    });
    expect(report.objectives[0]).toMatchObject({ id: "center", transmitting: true });
    expect(report.objectives[1]).toMatchObject({ id: "flank", transmitting: false });
    expect(report.objectives.every((o) => typeof o.transmitting === "boolean")).toBe(true);

    // 摘要与状态解耦：改报告不污染对局状态
    report.mission!.vpRules[0]!.vp = 99;
    report.mission!.missionActions[0]!.forbiddenTurningPoints.push(3);
    report.mission!.vpLedger.push({ tp: 3, team: "beta", delta: 1, reason: "mission_objective" });
    expect(state.missionRules!.vpRules[0]!.vp).toBe(1);
    expect(state.missionRules!.missionActions![0]!.forbiddenTurningPoints).toEqual([1]);
    expect(state.vpLedger).toHaveLength(2);
  });

  it("开放对战与无 missionRules 的旧任务：不写 mission/transmitting 键，形状与旧战报一致", () => {
    const open = buildReport(openPlayState());
    expect("mission" in open).toBe(false);
    expect(open.objectives).toEqual([]);

    const legacy: GameState = {
      ...makeDeployedState({
        mode: "mission",
        objectives: [
          {
            id: "o1",
            kind: "primary",
            zone: ZONE_A,
            controller: "alpha",
            controlledTps: { alpha: 3, beta: 1 },
          },
        ],
      }),
    };
    const report = buildReport(legacy);
    expect("mission" in report).toBe(false);
    expect(report.objectives).toEqual([
      {
        id: "o1",
        kind: "primary",
        controller: "alpha",
        controlledTps: { alpha: 3, beta: 1 },
        maxControlledTps: 3,
      },
    ]);
    expect(Object.keys(report.objectives[0]!).sort()).toEqual([
      "controlledTps",
      "controller",
      "id",
      "kind",
      "maxControlledTps",
    ]);
  });
});

describe("Stage 33 棋盘渲染：objective 本地化标签与 Shockwave token 外环", () => {
  it("renderBoard 显示 controller/transmitting 标签，并为 Shockwave token 干员画标记环", () => {
    const state = missionState();
    const view = viewOf(state);
    const layout = computeBoardLayout(900, KT3_PARAMS);
    const calls: { method: string; args: unknown[] }[] = [];
    const ctx = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "measureText") return (text: string) => ({ width: String(text).length * 6 });
          if (prop === "canvas") return {};
          if (typeof prop === "symbol") return undefined;
          return (...args: unknown[]) => {
            calls.push({ method: String(prop), args });
          };
        },
        set() {
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    renderBoard({ ctx, view, layout });
    const fillTexts = calls
      .filter((c) => c.method === "fillText")
      .map((c) => String(c.args[0]));
    expect(fillTexts).toContain("目标 center · Alpha · 传输中");
    expect(fillTexts).toContain("目标 flank");
    expect(
      calls.some(
        (c) =>
          c.method === "setLineDash" &&
          Array.isArray(c.args[0]) &&
          c.args[0][0] === 2 &&
          c.args[0][1] === 3,
      ),
    ).toBe(true);

    // 无 token 的同一局面不画 Shockwave 环
    const noToken = missionState({
      operatives: state.operatives.map((op) => ({ ...op, statuses: new Set<string>() })),
    });
    const calls2: { method: string; args: unknown[] }[] = [];
    const ctx2 = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "measureText") return (text: string) => ({ width: String(text).length * 6 });
          if (prop === "canvas") return {};
          if (typeof prop === "symbol") return undefined;
          return (...args: unknown[]) => {
            calls2.push({ method: String(prop), args });
          };
        },
        set() {
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    renderBoard({ ctx: ctx2, view: viewOf(noToken), layout });
    expect(
      calls2.some(
        (c) =>
          c.method === "setLineDash" &&
          Array.isArray(c.args[0]) &&
          c.args[0][0] === 2 &&
          c.args[0][1] === 3,
      ),
    ).toBe(false);
  });
});
