// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import type { GameState, MissionRuntimeRules, ObjectiveState } from "../src/engine/types";
import { SHOCKWAVE_TOKEN, type UiGameSession } from "../src/ui/engineBridge";
import { createInitialUiState } from "../src/ui/gameController";
import { useGameStore } from "../src/ui/gameStore";
import { GameShell } from "../src/ui/GameShell";
import { MissionPanel } from "../src/ui/MissionPanel";
import { ReportPanel } from "../src/ui/ReportPanel";
import { buildMissionView } from "../src/ui/viewModel";
import { makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 33 界面展示（jsdom，§38）：
 * - MissionPanel 与 GameShell 任务面板接入（开放对战不渲染）；
 * - OperativePanel 状态 chip 本地化（保留原始 statuses 数据，仅展示层翻译）；
 * - ReportPanel 任务摘要行与 objective controller/transmitting，仅当 report.mission 存在；
 * - 开放对战/旧任务（无 missionRules）界面路径与文本保持不变。
 */

const ZONE = [
  { x: 12, y: 9 },
  { x: 18, y: 9 },
  { x: 18, y: 13 },
  { x: 12, y: 13 },
];

const RULES: MissionRuntimeRules = {
  vpFromTp: 2,
  vpRules: [
    { id: "any_transmitting", condition: "controls_any_transmitting", vp: 1 },
    { id: "more_transmitting", condition: "controls_more_transmitting_than_enemy", vp: 1 },
  ],
  moveStatModifiers: [{ tp: 1, deltaIn: 1 }],
  dashStumble: [{ tp: 4, onRoll: 1, maxMoveIn: 1 }],
  randomMassifBallistusEdge: true,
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
};

function missionObjectives(): ObjectiveState[] {
  return [
    {
      id: "center",
      kind: "primary",
      zone: ZONE.map((p) => ({ ...p })),
      controller: "alpha",
      controlledTps: { alpha: 2, beta: 1 },
      transmitting: true,
    },
    {
      id: "flank",
      kind: "secondary",
      zone: ZONE.map((p) => ({ ...p })),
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
    objectives: missionObjectives(),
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
    seed: "m9-ui-mission-open-play",
    alpha: alphaRoster(),
    beta: betaRoster(),
  });
}

function sessionOf(state: GameState): UiGameSession {
  return {
    state,
    replay: createReplay(state.rng.seed, KT3_PARAMS.edition),
    params: KT3_PARAMS,
    seed: state.rng.seed,
    initial: state,
  };
}

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
});

beforeEach(() => {
  act(() => {
    useGameStore.setState(createInitialUiState("m9-ui-mission-jsdom"));
  });
});

afterEach(() => {
  cleanup();
});

describe("Stage 33 任务面板与状态展示（jsdom，§38）", () => {
  it("MissionPanel：开放对战 null 不渲染；任务态展示 objective/VP/随机边/TP 规则/Shockwave/任务动作", () => {
    const empty = render(<MissionPanel mission={null} />);
    expect(empty.container.firstChild).toBeNull();
    expect(screen.queryByTestId("mission-panel")).toBeNull();
    cleanup();

    const view = buildMissionView(missionState())!;
    render(<MissionPanel mission={view} />);
    const panel = screen.getByTestId("mission-panel");
    expect(panel.textContent).toContain("任务规则与状态");
    expect(panel.textContent).toContain("TP2 起每个 TP 结束时按下列条件结算 VP");
    expect(panel.textContent).toContain("当前 TP3：本 TP 结束时会结算任务 VP");
    expect(screen.getByTestId("mission-vp-rule-any_transmitting").textContent).toContain(
      "控制至少 1 个 transmitting objective marker → +1VP",
    );
    expect(screen.getByTestId("mission-objective-center").textContent).toContain(
      "Alpha 控制 · 传输中 transmitting · 累计控制 Alpha 2 · Beta 1",
    );
    expect(screen.getByTestId("mission-objective-center").getAttribute("data-transmitting")).toBe("true");
    expect(screen.getByTestId("mission-objective-flank").textContent).toContain("未被控制");
    expect(screen.getByTestId("mission-massif-edge").textContent).toContain(
      "Massif Ballistus 边：左边（left）",
    );
    expect(screen.getByTestId("mission-current-tp").textContent).toContain("D3+1");
    expect(screen.getByTestId("mission-tp-schedule").textContent).toContain("TP4");
    expect(screen.getByTestId("mission-shockwave").textContent).toContain("a1（Alpha）");
    expect(screen.getByTestId("mission-action-initiate_transmission").textContent).toContain(
      "发起传输 INITIATE TRANSMISSION",
    );
    expect(screen.getByTestId("mission-action-initiate_transmission").textContent).toContain(
      "TP1 不可执行",
    );
  });

  it("GameShell：默认开放对战不渲染 MissionPanel；载入任务会话后展示面板与本地化状态 chip", () => {
    render(<GameShell />);
    expect(screen.queryByTestId("mission-panel")).toBeNull();
    const footer = document.querySelector("footer")?.textContent ?? "";
    expect(footer).toContain("无任务开放对战");
    expect(footer).toContain("missionRules");
    cleanup();

    act(() => {
      useGameStore.setState({
        ...createInitialUiState("m9-ui-mission-shell"),
        session: sessionOf(missionState()),
      });
    });
    render(<GameShell />);
    expect(screen.getByTestId("mission-panel").textContent).toContain("目标 center · 主要 Objective");
    // OperativePanel 的状态 chip 展示层本地化，title 给出规则说明
    const stunnedChip = screen.getByText("Stunned（眩晕）");
    expect(stunnedChip.getAttribute("title")).toContain("APL −1");
    const shockwaveChip = screen.getByText("Shockwave token（冲击波标记）");
    expect(shockwaveChip.getAttribute("title")).toContain("Shockwave token");
    // 数据层仍保留原始 statuses 字符串（由 viewModel 直接派生）
    expect(useGameStore.getState().session.state.operatives.find((o) => o.id === "a1")!.statuses.has("stunned")).toBe(true);
  });

  it("ReportPanel：有 report.mission 才渲染任务摘要与 objective 控制/传输信息", () => {
    const missionReport = buildReport(missionState());
    act(() => {
      useGameStore.setState({
        ...createInitialUiState("m9-ui-mission-report"),
        report: {
          open: true,
          report: { report: missionReport, replayed: false, error: null },
          replayIndex: null,
          replayFrame: null,
          snapshotText: null,
          snapshotNote: null,
        },
      });
    });
    render(<ReportPanel />);
    const missionRow = screen.getByTestId("report-mission");
    expect(missionRow.textContent).toContain("VP 自 TP2 起结算");
    expect(missionRow.textContent).toContain("控制至少 1 个 transmitting objective marker → +1VP");
    expect(missionRow.textContent).toContain("Massif Ballistus 边：左边（left）");
    expect(missionRow.textContent).toContain("任务动作：发起传输 INITIATE TRANSMISSION");
    expect(missionRow.textContent).toContain("传输中 objective：center");
    expect(missionRow.textContent).toContain("Shockwave token：a1");
    expect(missionRow.textContent).toContain("TP1 Move 属性 +1″");
    const objectiveRow = screen.getByTestId("report-objectives");
    expect(objectiveRow.textContent).toContain(
      "center:Alpha 2 · Beta 1（Alpha 控制 · 传输中）",
    );
    expect(objectiveRow.textContent).toContain("flank:Alpha 0 · Beta 1（未被控制）");
  });

  it("ReportPanel：开放对战与无 missionRules 的旧任务不渲染 mission 行，开放对战文本保持不变", () => {
    const openReport = buildReport(openPlayState());
    act(() => {
      useGameStore.setState({
        ...createInitialUiState("m9-ui-mission-report-open"),
        report: {
          open: true,
          report: { report: openReport, replayed: false, error: null },
          replayIndex: null,
          replayFrame: null,
          snapshotText: null,
          snapshotNote: null,
        },
      });
    });
    render(<ReportPanel />);
    expect(screen.queryByTestId("report-mission")).toBeNull();
    expect(screen.getByTestId("report-objectives").textContent).toContain(
      "无（开放对战不结算任务控制）",
    );
    cleanup();

    const legacyReport = buildReport(
      makeDeployedState({
        mode: "mission",
        objectives: missionObjectives(),
      }),
    );
    expect("mission" in legacyReport).toBe(false);
    act(() => {
      useGameStore.setState({
        ...createInitialUiState("m9-ui-mission-report-legacy"),
        report: {
          open: true,
          report: { report: legacyReport, replayed: false, error: null },
          replayIndex: null,
          replayFrame: null,
          snapshotText: null,
          snapshotNote: null,
        },
      });
    });
    render(<ReportPanel />);
    expect(screen.queryByTestId("report-mission")).toBeNull();
    expect(screen.getByTestId("report-objectives").textContent).toContain("center:Alpha 2 · Beta 1");
    expect(screen.getByTestId("report-objectives").textContent).not.toContain("传输中");
  });
});
