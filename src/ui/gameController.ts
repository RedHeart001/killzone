import {
  DEFAULT_GAME_SEED,
  DEFAULT_TEAM_ID,
  actionSpecOf,
  aiHistoryFromReplay,
  aiNextAction,
  applyAction,
  availableTeamIds,
  boardTacticalSummary,
  chapterTacticName,
  createUiGame,
  createApprovedOpsUiGame,
  type CreateApprovedOpsUiGameOptions,
  edgeForPoint,
  equipmentForTeamUI,
  equipmentName,
  exportSessionSnapshot,
  exportRosterRosText,
  exportRosterRoszBytes,
  extendAiTurn,
  forkSessionAt,
  implementedChapterTacticIds,
  importRosterFile,
  inCounteractWindow,
  inferChapterTacticsFromState,
  inferTeamsFromState,
  legalActionsFor,
  llmIntentWindow,
  isDevastatingOnslaughtTarget,
  matchTeamsLabel,
  maxEquipmentSelections,
  measureLine,
  mergeLlmWeights,
  newAiTurn,
  parseBoardIntentResponse,
  pendingTeam,
  previewDeploy,
  previewMove,
  recordLlmWeightsForSession,
  recordLlmWeightsForTurn,
  replayFrameAt,
  replayLength,
  reportForSession,
  restoreSessionSnapshot,
  rosterSummaryText,
  summarizeRoster,
  teamDefaultHasChapterVeteran,
  teamDisplayName,
  type Action,
  type ActionSpec,
  type AiControl,
  type AiLlmRecord,
  type AiTurnState,
  type CampaignBattleContext,
  type DeployPreview,
  type GameState,
  type MeasureResult,
  type MovePreview,
  type MovePreviewKind,
  type Point,
  type ReplayFrame,
  type SessionRosters,
  type Roster,
  type RosterSummary,
  type RuleParams,
  type SessionReportResult,
  type TacticalSummary,
  type TeamId,
  type TeamPair,
  type UiGameSession,
} from "./engineBridge";
import {
  actionCostText,
  buildGameView,
  describeAction,
  findOperativeAtPoint,
  teamLabel,
  type BoardTool,
} from "./viewModel";

/**
 * 纯状态机控制器（M6）：界面所有状态迁移都在这里完成，再由 `gameStore.ts` 包成 Zustand store。
 *
 * 纪律：
 * - 对局状态只经 `engineBridge.applyAction` 改变（唯一入口是 `dispatchAction`）；
 * - 预览/测距只调用 `engineBridge` 的只读查询，不写引擎状态；
 * - 控制器不 import 任何引擎/数据/AI 模块，只依赖 `engineBridge` 与 `viewModel`。
 */

export type LogKind = "action" | "error" | "info";

export interface UiLogEntry {
  id: number;
  kind: LogKind;
  text: string;
  detail?: string;
}

export interface UiState {
  session: UiGameSession;
  selectedOperativeId: string | null;
  selectedTargetId: string | null;
  activeTool: BoardTool;
  moveMode: MovePreviewKind | null;
  measureResult: MeasureResult | null;
  deployPreview: DeployPreview | null;
  movePreview: MovePreview | null;
  error: string | null;
  notice: string | null;
  seedDraft: string;
  log: UiLogEntry[];
  nextLogId: number;
  /** 复盘面板（战报 / 回放游标 / 快照导出导入）；只读查询，不改对局状态。 */
  report: ReportPanelState;
  /** AI 推演运行时（§31）：公开动作历史 + 每 TP 权重；只影响「选哪个动作」，不改状态。 */
  ai: AiTurnState;
  /** AI 接管设置（Stage 34，§39）："off" 或单个 TeamId；只限制 AI 何时可推演，不改引擎状态。 */
  aiControl: AiControl;
  /** LLM 战术意图接管（Stage 35，§40）：开启后 AI 推演在 TP 开场经服务端取意图/权重；关闭时不发网络请求。 */
  aiLlmEnabled: boolean;
  /** 正在等待服务端 LLM 意图响应的 TP（null = 无进行中请求）。 */
  aiLlmPendingTp: number | null;
  /** 最近一次 LLM 意图结果（仅展示/核对；不写入 GameState/快照/回放）。 */
  aiLlmLast: AiLlmRecord | null;
  /**
   * 选定的对阵队伍（Stage 41，§46）：只存界面状态，不写入 GameState/快照/回放。
   * 改动后需点「新开一局」才生效（`resetGame` 用它们建新会话）；导入快照时按快照实际队伍回填。
   */
  alphaTeam: string;
  betaTeam: string;
  /**
   * 选定的 Chapter Tactics（Stage 43，§48）：主/副各一项（"" = 未选），只存界面状态，
   * 不写入 GameState/快照/回放；与队伍选择一样，点「新开一局」时才由 `resetGame` 生效。
   * 只对 Angels of Death 一侧有意义（没有 Chapter Tactic 的队伍忽略）。
   */
  alphaChapterTactics: ChapterTacticSelection;
  betaChapterTactics: ChapterTacticSelection;
  /**
   * 选定给下一局使用的 Faction Equipment（Stage 66 补齐）：每队至多 4 项，
   * 只存界面状态；点「新开一局」时由 `resetGame` 传入 `createUiGame` 生效（非该阵营队伍自动忽略）。
   */
  alphaEquipment: string[];
  betaEquipment: string[];
  /**
   * 选定给下一局使用的 Chapter Veteran 额外战规（[AOD] p.1–2，Stage 67 §73）："" = 未选；
   * 只存界面状态，点「新开一局」时写入默认 AOD 军表的 `veteranChapterTactic`（仅对该干员生效）。
   */
  alphaVeteranTactic: string;
  betaVeteranTactic: string;
  /**
   * 选定给下一局使用的自定义军表（Stage 50，§55）：`.ros/.rosz` 导入成功后保存，只存界面状态，
   * 不写入 GameState/快照/回放；点「新开一局」时由 `resetGame` 传入 `createUiGame` 生效。
   * null = 使用对应队伍默认军表。
   */
  alphaCustomRoster: Roster<string> | null;
  betaCustomRoster: Roster<string> | null;
}

/** Chapter Tactic 主/副槽位选择（"" = 未选；只存界面状态）。 */
export interface ChapterTacticSelection {
  primary: string;
  secondary: string;
}

const EMPTY_TACTIC_SELECTION: ChapterTacticSelection = { primary: "", secondary: "" };

function tacticSelectionFromList(list?: readonly string[]): ChapterTacticSelection {
  if (!list || list.length === 0) return { ...EMPTY_TACTIC_SELECTION };
  return { primary: list[0] ?? "", secondary: list[1] ?? "" };
}

function tacticListFromSelection(selection: ChapterTacticSelection): string[] {
  return [selection.primary, selection.secondary].filter((id) => id !== "");
}

/**
 * 复盘面板状态（M9 打磨 Stage 19）。
 * - `report` / `replayFrame` 都是「上次刷新」的结果：对局状态推进后会被清空为 null（提示重新刷新），
 *   避免界面展示过期统计；不做每次动作自动重放（重放成本高）。
 */
export interface ReportPanelState {
  open: boolean;
  report: SessionReportResult | null;
  replayIndex: number | null;
  replayFrame: ReplayFrame | null;
  snapshotText: string | null;
  snapshotNote: string | null;
}

function initialReportPanel(): ReportPanelState {
  return {
    open: false,
    report: null,
    replayIndex: null,
    replayFrame: null,
    snapshotText: null,
    snapshotNote: null,
  };
}

const MAX_LOG_ENTRIES = 500;

function appendLog(
  state: UiState,
  kind: LogKind,
  text: string,
  detail?: string,
): Pick<UiState, "log" | "nextLogId"> {
  const entry: UiLogEntry = {
    id: state.nextLogId,
    kind,
    text,
    ...(detail ? { detail } : {}),
  };
  const log = [...state.log, entry];
  return {
    log: log.length > MAX_LOG_ENTRIES ? log.slice(log.length - MAX_LOG_ENTRIES) : log,
    nextLogId: state.nextLogId + 1,
  };
}

function rejectWithLog(state: UiState, text: string, detail: string): UiState {
  const patch = appendLog(state, "error", text, detail);
  return { ...state, ...patch, error: detail, notice: null };
}

export interface InitialUiOptions {
  /** Alpha 侧队伍 id（缺省 "legionaries"）。 */
  alphaTeam?: string;
  /** Beta 侧队伍 id（缺省 "legionaries"）。 */
  betaTeam?: string;
  /** Alpha 侧 Chapter Tactics（Stage 43；仅 Angels of Death 生效，缺省 = 未选）。 */
  alphaChapterTactics?: readonly string[];
  /** Beta 侧 Chapter Tactics（Stage 43；仅 Angels of Death 生效，缺省 = 未选）。 */
  betaChapterTactics?: readonly string[];
  /** Alpha 侧 Faction Equipment（Stage 66 补齐；缺省 = 未选）。 */
  alphaEquipment?: readonly string[];
  /** Beta 侧 Faction Equipment（Stage 66 补齐；缺省 = 未选）。 */
  betaEquipment?: readonly string[];
  /** Alpha 侧 Chapter Veteran 额外战规（Stage 67 §73；缺省 = 未选）。 */
  alphaVeteranTactic?: string;
  /** Beta 侧 Chapter Veteran 额外战规（Stage 67 §73；缺省 = 未选）。 */
  betaVeteranTactic?: string;
  /** Alpha 侧自定义军表（Stage 50；缺省 = 默认军表）。 */
  alphaRoster?: Roster<string>;
  /** Beta 侧自定义军表（Stage 50；缺省 = 默认军表）。 */
  betaRoster?: Roster<string>;
  /** 可选、显式开启的 3D 全灭决斗；普通 UI 初始状态与旧测试不传，保持旧模式。 */
  eliminationRules?: { version: 1 };
}

/** 校验并规范化 Chapter Veteran 额外战规（无效 / 队伍不支持 / 与主副重复 ⇒ ""）。 */
function sanitizeVeteranTactic(
  raw: string | undefined,
  teamId: string,
  side: "alpha" | "beta",
  tactics: ChapterTacticSelection,
): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") return "";
  if (!teamDefaultHasChapterVeteran(teamId, side)) return "";
  if (!implementedChapterTacticIds().includes(value)) return "";
  if (value === tactics.primary || value === tactics.secondary) return "";
  return value;
}

export function createInitialUiState(
  seed: string = DEFAULT_GAME_SEED,
  teams?: InitialUiOptions,
): UiState {
  const trimmed = seed.trim();
  const alphaTeam = teams?.alphaTeam ?? DEFAULT_TEAM_ID;
  const betaTeam = teams?.betaTeam ?? DEFAULT_TEAM_ID;
  const alphaChapterTactics = tacticSelectionFromList(teams?.alphaChapterTactics);
  const betaChapterTactics = tacticSelectionFromList(teams?.betaChapterTactics);
  const alphaCustomRoster = teams?.alphaRoster ?? null;
  const betaCustomRoster = teams?.betaRoster ?? null;
  const alphaEquipmentDraft = [...(teams?.alphaEquipment ?? [])];
  const betaEquipmentDraft = [...(teams?.betaEquipment ?? [])];
  // 只把该队伍实际可用的装备传进引擎（非 Angels of Death 侧自动忽略，保留界面草稿以便切回）。
  const alphaEquipmentIds = new Set(equipmentForTeamUI(alphaTeam).filter((e) => e.implemented).map((e) => e.id));
  const betaEquipmentIds = new Set(equipmentForTeamUI(betaTeam).filter((e) => e.implemented).map((e) => e.id));
  const alphaEquipment = alphaEquipmentDraft.filter((id) => alphaEquipmentIds.has(id));
  const betaEquipment = betaEquipmentDraft.filter((id) => betaEquipmentIds.has(id));
  const alphaVeteranTactic = sanitizeVeteranTactic(
    teams?.alphaVeteranTactic,
    alphaTeam,
    "alpha",
    alphaChapterTactics,
  );
  const betaVeteranTactic = sanitizeVeteranTactic(
    teams?.betaVeteranTactic,
    betaTeam,
    "beta",
    betaChapterTactics,
  );
  const session = createUiGame({
    seed: trimmed,
    alphaTeam,
    betaTeam,
    alphaChapterTactics: tacticListFromSelection(alphaChapterTactics),
    betaChapterTactics: tacticListFromSelection(betaChapterTactics),
    ...(alphaEquipment.length > 0 ? { alphaEquipment } : {}),
    ...(betaEquipment.length > 0 ? { betaEquipment } : {}),
    ...(alphaVeteranTactic !== "" ? { alphaVeteranTactic } : {}),
    ...(betaVeteranTactic !== "" ? { betaVeteranTactic } : {}),
    ...(alphaCustomRoster ? { alphaRoster: alphaCustomRoster } : {}),
    ...(betaCustomRoster ? { betaRoster: betaCustomRoster } : {}),
    ...(teams?.eliminationRules !== undefined ? { eliminationRules: teams.eliminationRules } : {}),
  });
  return uiStateForSession(
    session,
    trimmed,
    { alphaTeam, betaTeam },
    alphaChapterTactics,
    betaChapterTactics,
    alphaCustomRoster,
    betaCustomRoster,
    alphaEquipmentDraft,
    betaEquipmentDraft,
    alphaVeteranTactic,
    betaVeteranTactic,
  );
}

function uiStateForSession(
  session: UiGameSession,
  seedDraft: string,
  teams: TeamPair = { alphaTeam: DEFAULT_TEAM_ID, betaTeam: DEFAULT_TEAM_ID },
  alphaChapterTactics: ChapterTacticSelection = { ...EMPTY_TACTIC_SELECTION },
  betaChapterTactics: ChapterTacticSelection = { ...EMPTY_TACTIC_SELECTION },
  alphaCustomRoster: Roster<string> | null = null,
  betaCustomRoster: Roster<string> | null = null,
  alphaEquipment: readonly string[] = [],
  betaEquipment: readonly string[] = [],
  alphaVeteranTactic = "",
  betaVeteranTactic = "",
): UiState {
  const matchText = matchTeamsLabel(teams.alphaTeam, teams.betaTeam);
  const elimination = session.state.eliminationRules !== undefined;
  return {
    session,
    selectedOperativeId: null,
    selectedTargetId: null,
    activeTool: "select",
    moveMode: null,
    measureResult: null,
    deployPreview: null,
    movePreview: null,
    error: null,
    notice: null,
    seedDraft,
    log: [
      {
        id: 1,
        kind: "info",
        text: elimination
          ? `新局开始：种子 ${seedDraft.trim()} · 3D 全灭决斗（${matchText}）`
          : `新局开始：种子 ${seedDraft.trim()} · 无任务开放对战（${matchText}）`,
      },
    ],
    nextLogId: 2,
    report: initialReportPanel(),
    ai: newAiTurn(session),
    aiControl: elimination ? "beta" : "off",
    aiLlmEnabled: false,
    aiLlmPendingTp: null,
    aiLlmLast: null,
    alphaTeam: teams.alphaTeam,
    betaTeam: teams.betaTeam,
    alphaChapterTactics: { ...alphaChapterTactics },
    betaChapterTactics: { ...betaChapterTactics },
    alphaEquipment: [...alphaEquipment],
    betaEquipment: [...betaEquipment],
    alphaVeteranTactic,
    betaVeteranTactic,
    alphaCustomRoster,
    betaCustomRoster,
  };
}

function viewOf(state: UiState) {
  return buildGameView({
    session: state.session,
    selectedOperativeId: state.selectedOperativeId,
    selectedTargetId: state.selectedTargetId,
    activeTool: state.activeTool,
    moveMode: state.moveMode,
    measureResult: state.measureResult,
    deployPreview: state.deployPreview,
    movePreview: state.movePreview,
  });
}

function transitionNote(prev: GameState, next: GameState, params: RuleParams): string | null {
  if (next.phase === "game_end" && prev.phase !== "game_end") {
    const result = next.result;
    if (!result) return "对局结束";
    if (next.eliminationRules !== undefined) {
      return result.outcome === "win"
        ? `全灭决胜：${teamLabel(result.winner)} 获胜`
        : "终局：同时全灭，平局";
    }
    if (result.outcome === "win") return `终局：${teamLabel(result.winner)} 获胜`;
    return `终局：平局（VP ${next.teams.map((t) => `${teamLabel(t)} ${next.vp[t] ?? 0}`).join(" / ")}）`;
  }
  if (
    next.phase === "turning_point" &&
    (prev.phase !== "turning_point" || next.tp !== prev.tp)
  ) {
    return next.eliminationRules !== undefined
      ? `进入第 ${next.tp} TP · Strategy 阶段（全灭前持续）`
      : `进入第 ${next.tp} / ${params.turningPoints} TP · Strategy 阶段`;
  }
  if (prev.phase === "setup" && next.phase === "deploy") {
    return `部署先手：${teamLabel(next.initiative)}`;
  }
  return null;
}

function outcomeNote(prev: GameState, next: GameState, action: Action): string | null {
  const spec = actionSpecOf(action);
  if (spec?.kind === "choose_initiative") {
    return `本 TP 先手：${teamLabel(spec.chosenTeam)}`;
  }
  if (spec?.kind === "roll_initiative") {
    return `先手决定权：${teamLabel(next.initiativeDecider)}`;
  }
  if (spec?.kind === "choose_drop_zone") {
    return `部署区已选定（${spec.edge}）；对边归对手`;
  }
  if (action.kind === "deploy" && next.phase === "deploy" && next.activeTeam !== prev.activeTeam) {
    return `下一批部署：${teamLabel(next.activeTeam)}`;
  }
  if (action.kind === "deploy" && next.phase === "deploy" && next.activeTeam === prev.activeTeam) {
    return null;
  }
  if (next.phase === "deploy" && prev.phase === "deploy" && next.activeTeam !== prev.activeTeam) {
    return `下一批部署：${teamLabel(next.activeTeam)}`;
  }
  if (prev.subPhase === "strategy" && next.subPhase === "firefight") {
    return `第 ${next.tp} TP · Firefight 开始：${teamLabel(next.activeTeam)} 先激活`;
  }
  if (next.guardWindow !== null && prev.guardWindow === null) {
    return `Guard 打断窗口：${teamLabel(next.guardWindow)}`;
  }
  if (next.pendingMove !== null && prev.pendingMove === null) {
    return `保持移动状态：剩余移动 ${(next.pendingMove.allowanceIn - next.pendingMove.movedIn).toFixed(2)}″`;
  }
  return null;
}

/**
 * 唯一的对局写入口：把 Action 交给 `applyAction`（引擎 commit），成功才更新状态与回放；
 * 失败原样保留状态与回放，只在界面记录错误。
 */
function safeText(build: () => string, fallback: string): string {
  try {
    return build();
  } catch {
    return fallback;
  }
}

export function dispatchAction(state: UiState, action: Action): UiState {
  const { session } = state;
  const label = safeText(
    () => describeAction(action, session.state, session.params),
    `${action.actorId} · ${action.kind}`,
  );
  const costText = safeText(
    () => actionCostText(action, session.state, session.params),
    "成本未知",
  );
  const result = applyAction(session.state, session.replay, action, session.params);

  if (!result.ok) {
    const detail = result.detail ?? result.reason ?? "动作被引擎拒绝";
    return {
      ...state,
      error: detail,
      notice: null,
      ...appendLog(state, "error", `动作被拒绝：${label}`, detail),
    };
  }

  const prev = session.state;
  const next = result.state;
  const nextSession: UiGameSession = { ...session, state: next, replay: result.replay };

  let logPatch = appendLog(state, "action", `${label}（${costText}）`);
  let merged: UiState = { ...state, ...logPatch, nextLogId: logPatch.nextLogId };
  const notes = [
    outcomeNote(prev, next, action),
    transitionNote(prev, next, session.params),
  ].filter((n): n is string => n !== null && n !== "");
  for (const note of notes) {
    logPatch = appendLog(merged, "info", note);
    merged = { ...merged, ...logPatch };
  }

  let selectedOperativeId = state.selectedOperativeId;
  if (action.kind === "deploy" || action.kind === "activate" || action.kind === "end_activation") {
    selectedOperativeId = null;
  }
  if (selectedOperativeId) {
    const sel = next.operatives.find((o) => o.id === selectedOperativeId);
    if (!sel || !sel.deployed || sel.woundsCurrent <= 0) selectedOperativeId = null;
  }
  if (next.phase === "game_end" || next.phase === "setup") {
    selectedOperativeId = null;
  }

  let moveMode: MovePreviewKind | null = null;
  if (next.pendingMove !== null && prev.pendingMove === null) {
    moveMode = "finish_move";
  }

  return {
    ...merged,
    session: nextSession,
    selectedOperativeId,
    selectedTargetId: null,
    moveMode,
    measureResult: null,
    deployPreview: null,
    movePreview: null,
    error: null,
    notice: notes.length > 0 ? notes[notes.length - 1]! : null,
    // 对局状态变了：复盘面板里已算出的战报/回放帧/快照文本都已过期，清空待重新刷新。
    report: { ...initialReportPanel(), open: state.report.open },
    // 公开动作历史（§27 信念用）：每个成功提交的动作都记一条，供 AI 推演下一步用。
    ai: extendAiTurn(state.ai, action, prev.tp),
  };
}

/** 复盘面板：展开/收起（展开不自动重放，按需点刷新）。 */
export function toggleReportPanel(state: UiState): UiState {
  return {
    ...state,
    report: {
      ...state.report,
      open: !state.report.open,
    },
  };
}

/**
 * 刷新战报（只读）：有 initial 时按回放重放统计存活/伤害，否则退化为终局快照口径。
 * 失败不抛错，明确提示错误并把面板置为未刷新。
 */
export function refreshReport(state: UiState): UiState {
  const result = reportForSession(state.session);
  const detail =
    result.error !== null
      ? `重放统计失败，已退化为终局快照口径：${result.error}`
      : result.replayed
        ? `已按重放统计 ${replayLength(state.session)} 步（存活与伤害来自重放）`
        : "当前会话没有可重放的初始状态：战报退化为终局快照口径（伤害标记为不可用）";
  const patch = appendLog(state, result.error !== null ? "error" : "info", "刷新战报", detail);
  return {
    ...state,
    ...patch,
    error: result.error,
    notice: result.error === null ? detail : null,
    report: {
      ...state.report,
      open: true,
      report: result,
      snapshotNote: null,
    },
  };
}

/**
 * 切换 AI 接管阵营（Stage 34，§39）：
 * - `"off"`：关闭按阵营接管（推演当前行动方，旧语义不变）；
 * - 某 TeamId：AI 只接管该阵营的回合，另一方由玩家操作。
 * 只校验本局阵营并记录切换日志，不触碰对局状态/回放。
 */
export function setAiControl(state: UiState, control: AiControl): UiState {
  if (control !== "off" && !state.session.state.teams.includes(control)) {
    return rejectWithLog(state, "切换 AI 接管被拒绝", `未知阵营：${control}`);
  }
  if (state.aiControl === control) return state;
  const detail =
    control === "off"
      ? "AI 接管已关闭：推演一步/自动推演按当前行动方执行"
      : `AI 接管 ${teamLabel(control)}：AI 只推进 ${teamLabel(control)} 的回合，另一方由玩家操作`;
  const patch = appendLog(state, "info", "切换 AI 接管", detail);
  return {
    ...state,
    ...patch,
    aiControl: control,
    error: null,
    notice: detail,
  };
}

/**
 * AI 推演：让 AI 为当前局面挑一个动作并**通过 `dispatchAction` 提交**（Action 单入口不变）。
 * 只选一笔，不改写状态；返回 `aiSource` 说明它是行为树 / 效用评分 / 兜底哪一路。
 * 开启单阵营接管时，若当前待行动阵营不是被接管阵营则拒绝（系统流程动作除外）。
 */
export function aiStep(state: UiState): UiState {
  if (state.session.state.phase === "game_end") {
    return rejectWithLog(state, "AI 推演被拒绝", "对局已经结束，没有可推演的下一步");
  }
  if (state.aiControl !== "off") {
    const side = pendingTeam(state.session.state);
    if (side !== null && side !== state.aiControl) {
      return rejectWithLog(
        state,
        "AI 推演被拒绝",
        `当前轮到 ${teamLabel(side)}（由玩家操作）；AI 只接管 ${teamLabel(state.aiControl)}`,
      );
    }
  }
  const choice = aiNextAction(state.session, state.ai, state.aiControl);
  const dispatched = dispatchAction(state, choice.action);
  if (dispatched.error !== null) {
    return {
      ...dispatched,
      ...appendLog(state, "error", "AI 推演动作被引擎拒绝", dispatched.error),
    };
  }
  const sourceLabel =
    choice.source === "behavior_tree"
      ? "行为树"
      : choice.source === "utility"
        ? "效用评分"
        : choice.source === "fallback_policy"
          ? "确定性兜底策略"
          : "兜底";
  const takeoverTag =
    state.aiControl === "off" ? "" : `接管 ${teamLabel(state.aiControl)} · `;
  const patch = appendLog(
    dispatched,
    "info",
    "AI 推演",
    `${takeoverTag}来源：${sourceLabel}（评分 ${choice.totalScore.toFixed(2)}）`,
  );
  return {
    ...dispatched,
    ...patch,
    notice:
      state.aiControl === "off"
        ? `AI 推演（${sourceLabel}）：${describeAction(choice.action, state.session.state, state.session.params)}`
        : `AI 推演（接管 ${teamLabel(state.aiControl)} · ${sourceLabel}）：${describeAction(choice.action, state.session.state, state.session.params)}`,
  };
}

/** 每次最多推演的步数上限（防止界面卡死；超过会提示）。 */
export const AI_AUTO_MAX_STEPS = 2000;

/**
 * AI 自动推演（Stage 27/34，§31/§39）：
 * - 接管关闭：循环 `aiStep` 到终局（或步数上限），每一步都经 `dispatchAction` 单入口；
 * - 接管某一阵营：只推进该阵营的回合（系统流程动作一并推进），停在人类阵营回合或终局并给出明确提示。
 * 返回的 `steps` 是本次实际推演的动作条数；超上限时不静默截断而是明确报错。
 */
export function aiAutoPlay(state: UiState, maxSteps: number = AI_AUTO_MAX_STEPS): UiState {
  if (state.aiControl !== "off") {
    return aiAutoPlayTakeover(state, maxSteps);
  }
  let current = state;
  let steps = 0;
  while (current.session.state.phase !== "game_end" && steps < maxSteps) {
    const next = aiStep(current);
    if (next.session === current.session) {
      // 没有推进（被拒或兜底失败）：停下来并报告，避免死循环
      return {
        ...next,
        error: next.error ?? "AI 推演没有推进对局状态",
      };
    }
    current = next;
    steps += 1;
  }
  if (current.session.state.phase !== "game_end") {
    const patch = appendLog(
      current,
      "error",
      "AI 自动推演超步数上限",
      `已推演 ${steps} 步仍未到 game_end（上限 ${maxSteps}）`,
    );
    return { ...current, ...patch, error: `AI 自动推演超过步数上限 ${maxSteps}`, notice: null };
  }
  const patch = appendLog(
    current,
    "info",
    "AI 自动推演完成",
    `共 ${steps} 步 · 终局 ${current.session.state.phase} · TP ${current.session.state.tp}`,
  );
  return {
    ...current,
    ...patch,
    error: null,
    notice: `AI 自动推演完成：${steps} 步到终局（TP ${current.session.state.tp}）`,
  };
}

function aiAutoPlayTakeover(state: UiState, maxSteps: number): UiState {
  const control = state.aiControl;
  const controlLabel = teamLabel(control);
  let current = state;
  let steps = 0;
  while (current.session.state.phase !== "game_end" && steps < maxSteps) {
    const side = pendingTeam(current.session.state);
    if (side !== null && side !== control) break;
    const next = aiStep(current);
    if (next.session === current.session) {
      return {
        ...next,
        error: next.error ?? "AI 推演没有推进对局状态",
      };
    }
    current = next;
    steps += 1;
  }
  if (current.session.state.phase === "game_end") {
    const patch = appendLog(
      current,
      "info",
      "AI 自动推演完成",
      `共 ${steps} 步（AI 接管 ${controlLabel}） · 终局 ${current.session.state.phase} · TP ${current.session.state.tp}`,
    );
    return {
      ...current,
      ...patch,
      error: null,
      notice: `AI 自动推演完成：${steps} 步到终局（TP ${current.session.state.tp}）`,
    };
  }
  const side = pendingTeam(current.session.state);
  if (side !== null && side !== control) {
    const detail =
      steps === 0
        ? `当前轮到 ${teamLabel(side)}（由玩家操作）；AI 只接管 ${controlLabel}，未推进`
        : `已由 ${controlLabel} 推进 ${steps} 步，停在 ${teamLabel(side)} 回合（由玩家操作）`;
    const patch = appendLog(current, "info", "AI 自动推演暂停", detail);
    return {
      ...current,
      ...patch,
      error: null,
      notice: `AI 接管 ${controlLabel}：${detail}`,
    };
  }
  const patch = appendLog(
    current,
    "error",
    "AI 自动推演超步数上限",
    `已推演 ${steps} 步仍未到 game_end（上限 ${maxSteps}）`,
  );
  return { ...current, ...patch, error: `AI 自动推演超过步数上限 ${maxSteps}`, notice: null };
}

// ---------------------------------------------------------------------------
// LLM 战术意图接管当前棋盘会话（Stage 35，§40）
// ---------------------------------------------------------------------------

export const BOARD_INTENT_ENDPOINT = "/api/llm/board-intent";

/** 测试/运行时可注入的 fetch 形状（只要求 POST JSON 并返回可解析 JSON 的响应）。 */
export type BoardIntentFetch = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    /** Stage 37（§42）：取消等待 / 切换开关 / 重置 / 导入时用于中止底层 HTTP 请求。 */
    signal?: AbortSignal;
  },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type AiLlmRejectCode = "disabled" | "game_end" | "not_window" | "already_recorded" | "pending";

export interface AiLlmRequest {
  tp: number;
  perspective: TeamId;
  summary: TacticalSummary;
  /** 请求发起时的会话种子与回放步数：响应回来时会话已推进/重置则丢弃。 */
  baseSeed: string;
  baseSteps: number;
}

export type AiLlmPrepareResult =
  | { ok: true; request: AiLlmRequest }
  | { ok: false; code: AiLlmRejectCode; detail: string };

export type BoardIntentTransportResult =
  | { ok: true; response: unknown }
  | {
      ok: false;
      reason: "provider_error" | "invalid_schema";
      error: string;
      /** Stage 37：请求被 AbortSignal 取消（不是提供商错误，不按 N1 写默认权重）。 */
      aborted?: true;
    };

function llmFallbackReasonLabel(reason: string | null): string {
  switch (reason) {
    case "unavailable":
      return "无可用 LLM 提供商";
    case "timeout":
      return "调用超时";
    case "cancelled":
      return "请求已被调用方取消";
    case "provider_error":
      return "提供商/网络错误";
    case "empty":
      return "LLM 返回空串";
    case "invalid_json":
      return "LLM 输出不是合法 JSON";
    case "invalid_schema":
      return "LLM 输出不符合 schema";
    case null:
      return "未知原因";
    default:
      return reason;
  }
}

/**
 * 准备一次 LLM 意图请求（纯函数）：只在 LLM 接管开启、当前处于 TP 开场
 * （`turning_point / strategy / roll`，与整局驱动 `prepareLlmIntent` 同窗口）
 * 且该 TP 尚未记录权重时构造脱敏摘要；摘要经 `engineBridge.boardTacticalSummary`
 * 走 `observe → buildTacticalSummary → assertTacticalSummarySafe`，不含隐藏信息。
 */
export function prepareLlmIntentRequest(state: UiState): AiLlmPrepareResult {
  if (state.session.state.eliminationRules !== undefined) {
    return {
      ok: false,
      code: "disabled",
      detail: "3D 全灭决斗只使用本地规则 AI，不发起任何 LLM 请求",
    };
  }
  if (!state.aiLlmEnabled) {
    return {
      ok: false,
      code: "disabled",
      detail: "LLM 意图接管未开启；不发起网络请求，AI 推演使用默认权重",
    };
  }
  const game = state.session.state;
  if (game.phase === "game_end") {
    return { ok: false, code: "game_end", detail: "对局已经结束，无法请求 LLM 战术意图" };
  }
  if (!llmIntentWindow(game)) {
    return {
      ok: false,
      code: "not_window",
      detail: "仅在每个 TP 开场（Strategy 掷骰前）可请求 LLM 战术意图",
    };
  }
  if (state.aiLlmPendingTp !== null) {
    return {
      ok: false,
      code: "pending",
      detail: `正在等待 TP ${state.aiLlmPendingTp} 的 LLM 意图响应，请稍候`,
    };
  }
  const tp = game.tp;
  if (
    Object.hasOwn(state.session.replay.llmWeights, tp) ||
    Object.hasOwn(state.ai.tpWeights, tp)
  ) {
    return {
      ok: false,
      code: "already_recorded",
      detail: `TP ${tp} 已记录 LLM 意图权重（每个 TP 至多请求一次）`,
    };
  }
  const summary = boardTacticalSummary(state.session, state.ai, state.aiControl);
  return {
    ok: true,
    request: {
      tp,
      perspective: summary.perspective,
      summary,
      baseSeed: state.session.seed,
      baseSteps: state.session.replay.steps.length,
    },
  };
}

export function rejectLlmIntentRequest(state: UiState, detail: string): UiState {
  return rejectWithLog(state, "LLM 意图请求被拒绝", detail);
}

/** 标记进入等待状态（清空旧通知/错误、写中文日志；不改对局状态与回放步骤）。 */
export function beginLlmIntent(state: UiState, request: AiLlmRequest): UiState {
  if (state.aiLlmPendingTp !== null) return state;
  const detail = `TP ${request.tp} · ${teamLabel(request.perspective)} · 仅发送脱敏战况摘要（不含种子/敌方 order/骰点），服务端按已保存配置取意图`;
  const patch = appendLog(state, "info", "请求 LLM 战术意图", detail);
  return {
    ...state,
    ...patch,
    aiLlmPendingTp: request.tp,
    error: null,
    notice: `正在请求 LLM 战术意图（TP ${request.tp} · ${teamLabel(request.perspective)}）…`,
  };
}

export async function sendLlmIntentRequest(
  request: AiLlmRequest,
  fetchImpl: BoardIntentFetch,
  signal?: AbortSignal,
): Promise<BoardIntentTransportResult> {
  const abortedResult = (): BoardIntentTransportResult => ({
    ok: false,
    reason: "provider_error",
    error: "LLM 意图请求已被调用方取消（AbortSignal）",
    aborted: true,
  });
  if (signal?.aborted) return abortedResult();
  let res: { ok: boolean; status: number; json(): Promise<unknown> };
  try {
    res = await fetchImpl(BOARD_INTENT_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ summary: request.summary }),
      ...(signal !== undefined ? { signal } : {}),
    });
  } catch (error) {
    if (signal?.aborted) return abortedResult();
    return {
      ok: false,
      reason: "provider_error",
      error: `请求 ${BOARD_INTENT_ENDPOINT} 失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (signal?.aborted) return abortedResult();
  let payload: unknown;
  let hasJson = false;
  try {
    payload = await res.json();
    hasJson = true;
  } catch {
    hasJson = false;
  }
  if (!res.ok) {
    let message = "";
    if (hasJson && payload !== null && typeof payload === "object" && !Array.isArray(payload)) {
      const raw = (payload as Record<string, unknown>).error;
      if (typeof raw === "string") message = raw;
    }
    return {
      ok: false,
      reason: "provider_error",
      error: `服务端返回 HTTP ${res.status}${message ? `：${message}` : ""}`,
    };
  }
  if (!hasJson) {
    return { ok: false, reason: "invalid_schema", error: "服务端返回了非 JSON 响应" };
  }
  return { ok: true, response: payload };
}

/**
 * 应用 LLM 意图响应（纯函数，不改 GameState/回放步骤）：
 * - 合法成功：合并 LLM 权重覆盖为生效权重；
 * - 无提供商 / 超时 / 提供商错误 / 非法响应 / 过期：按 N1 退回默认权重；
 * - 两种情况下都把生效权重不可变写入 `ReplayLog.llmWeights[tp]` 与 `ai.tpWeights[tp]`，
 *   使同种子 + 同权重记录可复现（N2），并写中文日志（成功/回退均带 fallback 标记）。
 */
export function finishLlmIntent(
  state: UiState,
  request: AiLlmRequest,
  transport: BoardIntentTransportResult,
): UiState {
  if (state.aiLlmPendingTp !== request.tp) return state;
  if (!transport.ok && transport.aborted) {
    // Stage 37：被调用方取消（AbortSignal）——不记回退、不写权重、不更新 aiLlmLast。
    const patch = appendLog(
      state,
      "info",
      "LLM 意图请求已取消",
      `TP ${request.tp} · 请求在等待期间被中止（AbortSignal），未写权重，AI 推演改用当前已记录/默认权重`,
    );
    return {
      ...state,
      ...patch,
      aiLlmPendingTp: null,
      notice: null,
      error: null,
    };
  }
  const game = state.session.state;
  if (
    state.session.seed !== request.baseSeed ||
    state.session.replay.steps.length !== request.baseSteps ||
    game.phase !== "turning_point" ||
    game.tp !== request.tp ||
    !llmIntentWindow(game)
  ) {
    const patch = appendLog(
      state,
      "info",
      "LLM 意图结果已过期",
      "等待响应期间对局已推进或重置，本次结果未应用",
    );
    return {
      ...state,
      ...patch,
      aiLlmPendingTp: null,
      notice: null,
      error: null,
    };
  }

  let ok = false;
  let intent: string | null = null;
  let reason: string | null = null;
  let error: string | null = null;
  let attempts = 0;
  let provider: string | null = null;
  let llmUsed = false;
  let rawWeights: Record<string, number> | undefined;

  if (transport.ok) {
    const parsed = parseBoardIntentResponse(transport.response);
    if (!parsed.ok) {
      reason = "invalid_schema";
      error = `服务端意图响应不合法：${parsed.error}`;
    } else if (
      parsed.value.tp !== request.tp ||
      parsed.value.perspective !== request.perspective
    ) {
      reason = "provider_error";
      error = `服务端意图响应与请求不一致（tp=${parsed.value.tp}，perspective=${parsed.value.perspective}）`;
    } else {
      const value = parsed.value;
      attempts = value.attempts;
      provider = value.provider;
      llmUsed = value.llmUsed;
      if (value.ok && value.intent !== null) {
        ok = true;
        intent = value.intent;
        rawWeights = value.weights;
      } else {
        reason = value.reason ?? "provider_error";
        error = value.error ?? null;
      }
    }
  } else {
    reason = transport.reason;
    error = transport.error;
  }

  const effective = mergeLlmWeights(rawWeights);
  const record: AiLlmRecord = {
    tp: request.tp,
    perspective: request.perspective,
    ok,
    fallback: !ok,
    intent: ok ? intent : null,
    reason: ok ? null : reason,
    error: ok ? null : error,
    attempts,
    provider,
    llmUsed,
    weights: effective,
  };

  const nextSession = recordLlmWeightsForSession(state.session, request.tp, effective);
  const nextAi = recordLlmWeightsForTurn(state.ai, request.tp, effective);
  const perspectiveLabel = teamLabel(request.perspective);
  let logText: string;
  let logDetail: string;
  let notice: string;
  if (ok) {
    logText = "LLM 战术意图生效";
    logDetail = `TP ${request.tp} · ${perspectiveLabel} · 意图「${intent}」· 来源：${provider ?? "未知"} · 生效权重已写入 ReplayLog.llmWeights · fallback=false`;
    notice = `LLM 意图（TP ${request.tp}）：${intent}`;
  } else {
    const reasonLabel = llmFallbackReasonLabel(reason);
    logText = "LLM 战术意图回退默认权重";
    logDetail = `TP ${request.tp} · ${perspectiveLabel} · fallback=true · 原因：${reasonLabel}${error ? `（${error}）` : ""} · 已按 N1 退回默认权重并写入 ReplayLog.llmWeights`;
    notice = `LLM 意图回退默认权重（TP ${request.tp}）：${reasonLabel}`;
  }
  const patch = appendLog(state, "info", logText, logDetail);
  return {
    ...state,
    ...patch,
    session: nextSession,
    ai: nextAi,
    aiLlmPendingTp: null,
    aiLlmLast: record,
    error: null,
    notice,
    report: { ...state.report, snapshotText: null, snapshotNote: null },
  };
}

/** 切换 LLM 意图接管开关（不触碰对局状态；关闭时立即取消等待中的展示标记）。 */
export function setAiLlmEnabled(state: UiState, enabled: boolean): UiState {
  if (state.session.state.eliminationRules !== undefined) {
    if (!enabled && !state.aiLlmEnabled) return state;
    return {
      ...state,
      aiLlmEnabled: false,
      aiLlmPendingTp: null,
      error: enabled ? "3D 全灭决斗禁止 LLM 接管；只使用本地规则 AI" : null,
      notice: "3D 全灭决斗：本地规则 AI，零 token",
    };
  }
  if (state.aiLlmEnabled === enabled) return state;
  const detail = enabled
    ? "LLM 战术意图接管已开启：在每个 TP 开场按已保存配置请求一次意图与权重；无配置或失败时按 N1 退回默认权重"
    : "LLM 战术意图接管已关闭：AI 推演改用内置默认权重（不发网络请求）";
  const patch = appendLog(state, "info", "切换 LLM 意图接管", detail);
  return {
    ...state,
    ...patch,
    aiLlmEnabled: enabled,
    aiLlmPendingTp: null,
    error: null,
    notice: detail,
  };
}

/**
 * LLM 接管下推演一步（异步）：TP 开场且本 TP 未记录权重时先请求一次服务端意图
 * （成功用 LLM 权重，失败/无配置按 N1 退回默认权重并记录），再走同步 `aiStep`
 * ——提交仍只经 `dispatchAction → applyAction → commit` 单入口。
 */
export async function aiLlmStep(
  state: UiState,
  fetchImpl: BoardIntentFetch,
  onPending?: (pending: UiState) => void,
  shouldContinue?: () => boolean,
  signal?: AbortSignal,
): Promise<UiState> {
  if (state.session.state.eliminationRules !== undefined) return aiStep(state);
  if (!state.aiLlmEnabled) return aiStep(state);
  let current = state;
  const prepared = prepareLlmIntentRequest(current);
  if (prepared.ok) {
    current = beginLlmIntent(current, prepared.request);
    onPending?.(current);
    const transport = await sendLlmIntentRequest(prepared.request, fetchImpl, signal);
    // 等待期间调用方已取消/推进了会话（store 会丢弃结果）：不再应用或提交动作。
    if (shouldContinue && !shouldContinue()) return current;
    // Stage 37：被调用方取消（AbortSignal）⇒ 记「LLM 意图请求已取消」、不写权重、也不替该 TP 推演。
    if (!transport.ok && transport.aborted) {
      return finishLlmIntent(current, prepared.request, transport);
    }
    current = finishLlmIntent(current, prepared.request, transport);
  } else if (prepared.code === "pending") {
    return rejectLlmIntentRequest(current, prepared.detail);
  }
  return aiStep(current);
}

/**
 * LLM 接管下自动推演（异步）：每个 TP 开场等待一次服务端意图（可等待状态经
 * `onPending` 回调发布），随后仍按 Stage 34 的关闭/单阵营接管规则推演到终局、
 * 人类回合或步数上限；每一步仍经 `aiStep → dispatchAction` 单入口。
 */
export async function aiLlmAutoPlay(
  state: UiState,
  fetchImpl: BoardIntentFetch,
  maxSteps: number = AI_AUTO_MAX_STEPS,
  onPending?: (pending: UiState) => void,
  shouldContinue?: () => boolean,
  signal?: AbortSignal,
): Promise<UiState> {
  if (state.session.state.eliminationRules !== undefined) return aiAutoPlay(state, maxSteps);
  if (!state.aiLlmEnabled) return aiAutoPlay(state, maxSteps);
  if (state.aiLlmPendingTp !== null) {
    return rejectLlmIntentRequest(
      state,
      `正在等待 TP ${state.aiLlmPendingTp} 的 LLM 意图响应，请稍候`,
    );
  }
  const takeover = state.aiControl !== "off";
  const control = state.aiControl;
  const controlLabel = teamLabel(control);
  let current = state;
  let steps = 0;
  while (current.session.state.phase !== "game_end" && steps < maxSteps) {
    if (shouldContinue && !shouldContinue()) return current;
    if (takeover) {
      const side = pendingTeam(current.session.state);
      if (side !== null && side !== control) break;
    }
    const game = current.session.state;
    if (llmIntentWindow(game) && !Object.hasOwn(current.session.replay.llmWeights, game.tp)) {
      const prepared = prepareLlmIntentRequest(current);
      if (prepared.ok) {
        current = beginLlmIntent(current, prepared.request);
        onPending?.(current);
        const transport = await sendLlmIntentRequest(prepared.request, fetchImpl, signal);
        // 等待期间调用方已取消/推进了会话（store 会丢弃结果）：不再继续请求或提交后续步骤。
        if (shouldContinue && !shouldContinue()) return current;
        // Stage 37：请求被 AbortSignal 取消 ⇒ 记录取消后立即停止（不再推演后续步骤/请求）。
        if (!transport.ok && transport.aborted) {
          return finishLlmIntent(current, prepared.request, transport);
        }
        current = finishLlmIntent(current, prepared.request, transport);
      } else if (prepared.code === "pending") {
        return rejectLlmIntentRequest(current, prepared.detail);
      }
    }
    const next = aiStep(current);
    if (next.session === current.session) {
      return { ...next, error: next.error ?? "AI 推演没有推进对局状态" };
    }
    current = next;
    steps += 1;
  }
  if (current.session.state.phase === "game_end") {
    const patch = appendLog(
      current,
      "info",
      "AI 自动推演完成",
      takeover
        ? `共 ${steps} 步（AI 接管 ${controlLabel}） · 终局 ${current.session.state.phase} · TP ${current.session.state.tp}`
        : `共 ${steps} 步 · 终局 ${current.session.state.phase} · TP ${current.session.state.tp}`,
    );
    return {
      ...current,
      ...patch,
      error: null,
      notice: `AI 自动推演完成：${steps} 步到终局（TP ${current.session.state.tp}）`,
    };
  }
  if (takeover) {
    const side = pendingTeam(current.session.state);
    if (side !== null && side !== control) {
      const detail =
        steps === 0
          ? `当前轮到 ${teamLabel(side)}（由玩家操作）；AI 只接管 ${controlLabel}，未推进`
          : `已由 ${controlLabel} 推进 ${steps} 步，停在 ${teamLabel(side)} 回合（由玩家操作）`;
      const patch = appendLog(current, "info", "AI 自动推演暂停", detail);
      return {
        ...current,
        ...patch,
        error: null,
        notice: `AI 接管 ${controlLabel}：${detail}`,
      };
    }
  }
  const patch = appendLog(
    current,
    "error",
    "AI 自动推演超步数上限",
    `已推演 ${steps} 步仍未到 game_end（上限 ${maxSteps}）`,
  );
  return { ...current, ...patch, error: `AI 自动推演超过步数上限 ${maxSteps}`, notice: null };
}

/**
 * 跳到回放某个步数（0 = 初始状态，total = 末尾），只读查看该步之后的状态摘要。
 * 缺少 initial、序号越界或重放校验失败时不改对局状态，返回 error + 日志。
 */
export function seekReplay(state: UiState, index: number): UiState {
  const total = replayLength(state.session);
  if (!Number.isInteger(index) || index < 0 || index > total) {
    const detail = `回放步数越界：${String(index)} 不在 0..${total}`;
    return {
      ...state,
      error: detail,
      notice: null,
      ...appendLog(state, "error", "回放跳转被拒绝", detail),
    };
  }
  if (!state.session.initial) {
    const detail = "当前会话缺少可重放的初始状态，无法逐步查看回放";
    return {
      ...state,
      error: detail,
      notice: null,
      ...appendLog(state, "error", "回放跳转被拒绝", detail),
    };
  }
  const frame = replayFrameAt(state.session, index);
  if (!frame) {
    const detail = `回放第 ${index} 步重放校验失败（日志与初始状态不一致）`;
    return {
      ...state,
      error: detail,
      notice: null,
      ...appendLog(state, "error", "回放跳转被拒绝", detail),
    };
  }
  return {
    ...state,
    error: null,
    notice: `已重放到第 ${frame.index} / ${frame.total} 步（${frame.phase}${frame.tp > 0 ? ` · TP${frame.tp}` : ""}）`,
    report: {
      ...state.report,
      open: true,
      replayIndex: frame.index,
      replayFrame: frame,
    },
  };
}

export function replayStepBy(state: UiState, delta: number): UiState {
  const total = replayLength(state.session);
  const current = state.report.replayFrame?.index ?? state.report.replayIndex ?? 0;
  return seekReplay(state, current + delta);
}

/**
 * 从回放第 index 步分叉继续对局（Stage 39，§44）：
 * - 会话被截断到第 index 步（`forkSessionAt`），状态由 `initial + 前缀` 重放得到（纯函数 ⇒ 与实战一致）；
 * - AI 运行时按前缀重建公开动作历史与权重；`aiLlmPendingTp`/`aiLlmLast` 清空，`aiLlmEnabled` 保留；
 * - 选择/预览/错误/通知全部清空，写 info 日志「从回放继续对局」与 notice；
 * - 缺 initial、序号越界或重放失败时只记错误日志并保留当前对局（不抛错）。
 */
export function resumeFromReplay(state: UiState, index: number): UiState {
  const total = replayLength(state.session);
  if (!state.session.initial) {
    const detail = "当前会话缺少可重放的初始状态，无法从回放继续对局";
    return rejectWithLog(state, "从回放继续对局被拒绝", detail);
  }
  if (!Number.isInteger(index) || index < 0 || index > total) {
    const detail = `回放步数越界：${String(index)} 不在 0..${total}`;
    return rejectWithLog(state, "从回放继续对局被拒绝", detail);
  }
  const forked = forkSessionAt(state.session, index);
  if (!forked) {
    const detail = `回放第 ${index} 步重放失败，日志与初始状态不一致`;
    return rejectWithLog(state, "从回放继续对局被拒绝", detail);
  }
  const history = aiHistoryFromReplay(state.session, index);
  const dropped = total - index;
  const detail = `回放到第 ${index} / ${total} 步并从这里继续：丢弃后续 ${dropped} 步，历史 ${history.length} 条，TP ${forked.state.tp}`;
  const patch = appendLog(state, "info", "从回放继续对局", detail);
  return {
    ...state,
    ...patch,
    session: forked,
    selectedOperativeId: null,
    selectedTargetId: null,
    moveMode: null,
    measureResult: null,
    deployPreview: null,
    movePreview: null,
    error: null,
    notice: `已回退到第 ${index} 步并从该处继续对局（丢弃 ${dropped} 步）`,
    report: {
      ...initialReportPanel(),
      open: state.report.open,
    },
    ai: {
      tpWeights: { ...forked.replay.llmWeights },
      history,
    },
    aiLlmPendingTp: null,
    aiLlmLast: null,
  };
}

/** 生成当前状态的快照 JSON 文本（只读，不下载、不写文件）。 */
export function exportSnapshotText(state: UiState): UiState {
  try {
    const text = exportSessionSnapshot(state.session);
    const patch = appendLog(state, "info", "导出会话快照", `${text.length} 字符 · 未写文件`);
    return {
      ...state,
      ...patch,
      error: null,
      notice: `快照已生成（${text.length} 字符，请复制保存；不自动写盘）`,
      report: {
        ...state.report,
        open: true,
        snapshotText: text,
        snapshotNote: `导出成功：${text.length} 字符（确定性 JSON，同状态同回放逐字符一致）`,
      },
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const patch = appendLog(state, "error", "导出会话快照失败", detail);
    return {
      ...state,
      ...patch,
      error: detail,
      notice: null,
      report: { ...state.report, open: true, snapshotNote: `导出失败：${detail}` },
    };
  }
}

/** 进入干员主视角前，仅清理 UI 中的未提交预览/选择，不派发任何引擎动作。 */
export function preparePovView(state: UiState): UiState {
  return { ...state, activeTool: "select", selectedOperativeId: null, selectedTargetId: null, moveMode: null, measureResult: null, deployPreview: null, movePreview: null, error: null, notice: null };
}

/**
 * 从快照文本恢复会话（N6 跨版本/篡改由引擎拒绝）。
 * 成功则替换 session 并清空选择/预览，保留复盘面板为收起状态；失败原样保留当前对局。
 */
export function importSnapshotText(state: UiState, raw: string, rosters?: SessionRosters): UiState {
  if (raw.trim() === "") {
    const detail = "请先粘贴快照 JSON";
    return {
      ...state,
      error: detail,
      notice: null,
      ...appendLog(state, "error", "导入快照被拒绝", detail),
    };
  }
  try {
    const session = restoreSessionSnapshot(raw, state.session.params, rosters);
    const patch = appendLog(
      state,
      "info",
      "导入会话快照",
      `种子 ${session.seed} · 已重放 ${session.replay.steps.length} 步`,
    );
    const elimination = session.state.eliminationRules !== undefined;
    const aiControl = elimination
      ? "beta"
      : state.aiControl === "off" || session.state.teams.includes(state.aiControl)
        ? state.aiControl
        : "off";
    const { alphaTeam, betaTeam } = inferTeamsFromState(session.state);
    const { alphaChapterTactics, betaChapterTactics } = inferChapterTacticsFromState(session.state);
    const alphaEquipment = [...(session.state.equipment?.alpha ?? [])];
    const betaEquipment = [...(session.state.equipment?.beta ?? [])];
    const veteranTactics = inferVeteranTacticsFromState(session.state);
    return {
      ...state,
      ...patch,
      session,
      aiControl,
      ...(elimination ? { aiLlmEnabled: false } : {}),
      alphaTeam,
      betaTeam,
      alphaChapterTactics: tacticSelectionFromList(alphaChapterTactics),
      betaChapterTactics: tacticSelectionFromList(betaChapterTactics),
      alphaEquipment,
      betaEquipment,
      alphaVeteranTactic: veteranTactics.alpha,
      betaVeteranTactic: veteranTactics.beta,
      alphaCustomRoster:
        state.alphaCustomRoster && state.alphaCustomRoster.team === alphaTeam
          ? state.alphaCustomRoster
          : null,
      betaCustomRoster:
        state.betaCustomRoster && state.betaCustomRoster.team === betaTeam
          ? state.betaCustomRoster
          : null,
      // 新会话的公开历史从空开始；权重从新快照的 replay.llmWeights 恢复（N2）。
      ai: newAiTurn(session),
      aiLlmPendingTp: null,
      aiLlmLast: null,
      selectedOperativeId: null,
      selectedTargetId: null,
      moveMode: null,
      measureResult: null,
      deployPreview: null,
      movePreview: null,
      error: null,
      notice: `快照已恢复：种子 ${session.seed} · ${session.replay.steps.length} 步回放`,
      // 面板保持当前展开状态（用户正在面板里操作），但内容清空待重新刷新。
      report: { ...initialReportPanel(), open: state.report.open },
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const patch = appendLog(state, "error", "导入快照被拒绝", detail);
    return {
      ...state,
      ...patch,
      error: detail,
      notice: null,
    };
  }
}

/**
 * 从快照状态推断 Chapter Veteran 额外战规（Stage 67 §73）：队伍主/副战规写在全队 AOD 干员上，
 * 军士的 `chapterTactics` 多出的那一项即额外战规。
 */
function inferVeteranTacticsFromState(state: GameState): { alpha: string; beta: string } {
  const out = { alpha: "", beta: "" };
  for (const team of state.teams) {
    const aod = state.operatives.filter(
      (o) => o.team === team && o.keywords.includes("ANGEL OF DEATH"),
    );
    if (aod.length === 0) continue;
    const veteran = aod.find((o) => (o.chapterTactics?.length ?? 0) >= 3);
    if (!veteran?.chapterTactics) continue;
    const shared = (aod[0]!.chapterTactics ?? []).filter((t) =>
      aod.every((o) => (o.chapterTactics ?? []).includes(t)),
    );
    const extra = veteran.chapterTactics.find((t) => !shared.includes(t));
    if (!extra) continue;
    if (team === "alpha") out.alpha = extra;
    else if (team === "beta") out.beta = extra;
  }
  return out;
}

/** 3D 全灭决斗开局表单可覆盖的选项；不改动已保存的旧开放对战。 */
export interface StartEliminationDuelGameOptions {
  seed?: string;
  alphaTeam?: string;
  betaTeam?: string;
  alphaChapterTactics?: readonly string[];
  betaChapterTactics?: readonly string[];
  alphaEquipment?: readonly string[];
  betaEquipment?: readonly string[];
  alphaVeteranTactic?: string;
  betaVeteranTactic?: string;
}

/**
 * 新开一局 3D 全灭决斗：Alpha 由玩家指挥、Beta 归本地确定性 AI。
 * 这是显式 opt-in 的新模式；只复用官方队伍/合法预设名册/已接入选项，不带任务、军表自由编辑或 LLM。
 */
export function startEliminationDuelGame(
  state: UiState,
  options: StartEliminationDuelGameOptions = {},
): UiState {
  const raw = options.seed ?? state.seedDraft;
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ...state, seedDraft: raw, error: "随机种子不能为空（N2：同种子可复现）", notice: null };
  }
  try {
    const next = createInitialUiState(trimmed, {
      alphaTeam: options.alphaTeam ?? state.alphaTeam,
      betaTeam: options.betaTeam ?? state.betaTeam,
      alphaChapterTactics: options.alphaChapterTactics ?? tacticListFromSelection(state.alphaChapterTactics),
      betaChapterTactics: options.betaChapterTactics ?? tacticListFromSelection(state.betaChapterTactics),
      alphaEquipment: options.alphaEquipment ?? state.alphaEquipment,
      betaEquipment: options.betaEquipment ?? state.betaEquipment,
      alphaVeteranTactic: options.alphaVeteranTactic ?? state.alphaVeteranTactic,
      betaVeteranTactic: options.betaVeteranTactic ?? state.betaVeteranTactic,
      eliminationRules: { version: 1 },
    });
    return {
      ...next,
      aiLlmEnabled: false,
      aiLlmPendingTp: null,
      aiLlmLast: null,
      notice: "3D 全灭决斗 · 唯一胜负：全灭 · 本地离线规则 AI（零 token）",
    };
  } catch (error) {
    return { ...state, error: error instanceof Error ? error.message : String(error), notice: null };
  }
}

/** 远征战斗显式启动器：只接受战役层固化好的名册与有效值来源。 */
export interface StartExpeditionBattleGameOptions {
  seed: string;
  alphaRoster: Roster<string>;
  betaRoster: Roster<string>;
  campaign: CampaignBattleContext;
}
export function startExpeditionBattleGame(state: UiState, options: StartExpeditionBattleGameOptions): UiState {
  try {
    const seed = options.seed.trim();
    const session = createUiGame({ seed, alphaTeam: "angels_of_death", betaTeam: "legionaries", alphaRoster: options.alphaRoster, betaRoster: options.betaRoster, eliminationRules: { version: 1 }, campaign: options.campaign });
    const next = uiStateForSession(session, seed, { alphaTeam: "angels_of_death", betaTeam: "legionaries" }, { ...EMPTY_TACTIC_SELECTION }, { ...EMPTY_TACTIC_SELECTION }, options.alphaRoster, options.betaRoster);
    return { ...next, aiControl: "beta", aiLlmEnabled: false, aiLlmPendingTp: null, aiLlmLast: null, notice: "远征战斗开始 · 胜利后回舱图结算；负或平返回入口并保留长期进度" };
  } catch (error) {
    return { ...state, error: error instanceof Error ? error.message : String(error), notice: null };
  }
}

/** 新开 Approved Ops 2026 合成试验场；旧开放对战仍由 resetGame 创建，互不改写。 */
export function startApprovedOpsGame(
  state: UiState,
  options: CreateApprovedOpsUiGameOptions = {},
): UiState {
  const raw = options.seed ?? state.seedDraft;
  const seed = raw.trim();
  if (seed === "") return { ...state, error: "随机种子不能为空（N2：同种子可复现）", notice: null };
  try {
    const session = createApprovedOpsUiGame({ ...options, seed });
    const next = uiStateForSession(session, seed, { alphaTeam: "legionaries", betaTeam: "legionaries" });
    return {
      ...next,
      notice: "Approved Ops 2026 合成试验场（二手规则参考，非官方认证）",
      log: [{ id: 1, kind: "info", text: "新局开始：种子 " + seed + " · Approved Ops 2026 合成试验场（非官方）" }],
      nextLogId: 2,
    };
  } catch (error) {
    return { ...state, error: error instanceof Error ? error.message : String(error), notice: null };
  }
}

export function resetGame(state: UiState, seed?: string): UiState {
  const raw = seed === undefined ? state.seedDraft : seed;
  const trimmed = raw.trim();
  if (trimmed === "") {
    return {
      ...state,
      seedDraft: raw,
      error: "随机种子不能为空（N2：同种子可复现）",
      notice: null,
    };
  }
  try {
    // 保留当前选定的对阵队伍、Chapter Tactics 与自定义军表（Stage 41/43/50）：先选好，点「新开一局」生效。
    return createInitialUiState(trimmed, {
      alphaTeam: state.alphaTeam,
      betaTeam: state.betaTeam,
      alphaChapterTactics: tacticListFromSelection(state.alphaChapterTactics),
      betaChapterTactics: tacticListFromSelection(state.betaChapterTactics),
      ...(state.alphaEquipment.length > 0 ? { alphaEquipment: state.alphaEquipment } : {}),
      ...(state.betaEquipment.length > 0 ? { betaEquipment: state.betaEquipment } : {}),
      ...(state.alphaVeteranTactic !== "" ? { alphaVeteranTactic: state.alphaVeteranTactic } : {}),
      ...(state.betaVeteranTactic !== "" ? { betaVeteranTactic: state.betaVeteranTactic } : {}),
      ...(state.alphaCustomRoster ? { alphaRoster: state.alphaCustomRoster } : {}),
      ...(state.betaCustomRoster ? { betaRoster: state.betaCustomRoster } : {}),
      ...(state.session.state.eliminationRules !== undefined
        ? { eliminationRules: { version: 1 as const } }
        : {}),
    });
  } catch (error) {
    return {
      ...state,
      seedDraft: raw,
      error: error instanceof Error ? error.message : String(error),
      notice: null,
    };
  }
}

/**
 * 切换对阵队伍（Stage 41，§46）：只改界面选择，不立刻重开对局；
 * 点「新开一局」时由 `resetGame` 用它们建新会话。
 * 校验白名单（`availableTeamIds`），同值返回原引用，变更写中文日志与 notice。
 */
export function setGameTeams(state: UiState, alphaTeam: string, betaTeam: string): UiState {
  const allowed = availableTeamIds();
  if (!allowed.includes(alphaTeam) || !allowed.includes(betaTeam)) {
    const bad = !allowed.includes(alphaTeam) ? alphaTeam : betaTeam;
    return rejectWithLog(
      state,
      "切换对阵队伍被拒绝",
      `未知队伍：${bad}（可选：${allowed.join(", ")}）`,
    );
  }
  if (state.alphaTeam === alphaTeam && state.betaTeam === betaTeam) return state;
  const alphaLabel = teamDisplayName(alphaTeam);
  const betaLabel = teamDisplayName(betaTeam);
  const alphaCustomRoster =
    state.alphaCustomRoster && state.alphaCustomRoster.team === alphaTeam ? state.alphaCustomRoster : null;
  const betaCustomRoster =
    state.betaCustomRoster && state.betaCustomRoster.team === betaTeam ? state.betaCustomRoster : null;
  const cleared: string[] = [];
  if (state.alphaCustomRoster && !alphaCustomRoster) cleared.push("Alpha");
  if (state.betaCustomRoster && !betaCustomRoster) cleared.push("Beta");
  const clearedText = cleared.length > 0 ? `；已清除不匹配的自定义军表（${cleared.join(" / ")}）` : "";
  const detail = `Alpha：${alphaLabel} · Beta：${betaLabel}；点「新开一局」后生效（当前对局不受影响）${clearedText}`;
  const patch = appendLog(state, "info", "切换对阵队伍", detail);
  return {
    ...state,
    ...patch,
    alphaTeam,
    betaTeam,
    alphaCustomRoster,
    betaCustomRoster,
    error: null,
    notice: detail,
  };
}

/**
 * 切换 Chapter Tactic（Stage 43，§48）：只改界面选择的主/副槽位，不立刻重开对局；
 * 点「新开一局」时由 `resetGame` 用它们建新会话（只对 Angels of Death 一侧生效）。
 * 校验白名单（仅已接入引擎的选项；`""` = 清空该槽位），同值返回原引用；
 * 主/副不能选同一项（同一 CHAPTER TACTIC 不叠加，[AOD] p.4）；变更写中文日志与 notice。
 */
export function setGameChapterTactics(
  state: UiState,
  side: "alpha" | "beta",
  slot: "primary" | "secondary",
  tacticId: string,
): UiState {
  const allowed = implementedChapterTacticIds();
  if (tacticId !== "" && !allowed.includes(tacticId)) {
    return rejectWithLog(
      state,
      "切换 CHAPTER TACTIC 被拒绝",
      `未知或未接入的 CHAPTER TACTIC：${tacticId}（可选：${allowed.join(", ")}）`,
    );
  }
  const key = side === "alpha" ? "alphaChapterTactics" : "betaChapterTactics";
  const current = state[key];
  const otherSlot = slot === "primary" ? current.secondary : current.primary;
  if (tacticId !== "" && otherSlot === tacticId) {
    return rejectWithLog(
      state,
      "切换 CHAPTER TACTIC 被拒绝",
      `主、副 CHAPTER TACTIC 不能相同（${chapterTacticName(tacticId)} 不叠加，[AOD] p.4）`,
    );
  }
  if (current[slot] === tacticId) return state;
  const next: ChapterTacticSelection = { ...current, [slot]: tacticId };
  const sideLabel = side === "alpha" ? "Alpha" : "Beta";
  const slotLabel = slot === "primary" ? "主" : "副";
  const label = tacticId === "" ? "（未选）" : chapterTacticName(tacticId);
  // 主/副与 Chapter Veteran 额外战规冲突时自动清除后者（保持三项互不重复）。
  const veteranKey = side === "alpha" ? "alphaVeteranTactic" : "betaVeteranTactic";
  const clearVeteran = tacticId !== "" && state[veteranKey] === tacticId;
  const clearedText = clearVeteran
    ? `；已清除与原 Chapter Veteran 额外战规重复的 ${chapterTacticName(tacticId)}`
    : "";
  const detail = `${sideLabel} ${slotLabel} CHAPTER TACTIC：${label}；点「新开一局」后生效（当前对局不受影响）${clearedText}`;
  const patch = appendLog(state, "info", "切换 CHAPTER TACTIC", detail);
  const base = {
    ...state,
    ...patch,
    error: null as string | null,
    notice: detail,
    ...(clearVeteran ? { [veteranKey]: "" } : {}),
  };
  return side === "alpha"
    ? { ...base, alphaChapterTactics: next }
    : { ...base, betaChapterTactics: next };
}

/**
 * 切换 Chapter Veteran 额外战规（[AOD] p.1–2，Stage 67 §73）：只改界面选择，点「新开一局」后
 * 由默认 AOD 军表的 `veteranChapterTactic` 生效（仅追加给拥有该能力的军士）。
 * 校验：该侧须为含 Chapter Veteran 干员的 Angels of Death 军表、白名单、不得与主/副重复；"" = 清空。
 */
export function setGameVeteranTactic(
  state: UiState,
  side: "alpha" | "beta",
  tacticId: string,
): UiState {
  const teamId = side === "alpha" ? state.alphaTeam : state.betaTeam;
  const slotKey = side === "alpha" ? "alphaVeteranTactic" : "betaVeteranTactic";
  const tactics = side === "alpha" ? state.alphaChapterTactics : state.betaChapterTactics;
  if (tacticId !== "") {
    if (!teamDefaultHasChapterVeteran(teamId, side)) {
      return rejectWithLog(
        state,
        "切换 CHAPTER VETERAN 被拒绝",
        `${side === "alpha" ? "Alpha" : "Beta"} 军表没有 Chapter Veteran 干员（ASSAULT / INTERCESSOR SERGEANT）`,
      );
    }
    const allowed = implementedChapterTacticIds();
    if (!allowed.includes(tacticId)) {
      return rejectWithLog(
        state,
        "切换 CHAPTER VETERAN 被拒绝",
        `未知或未接入的 CHAPTER TACTIC：${tacticId}（可选：${allowed.join(", ")}）`,
      );
    }
    if (tacticId === tactics.primary || tacticId === tactics.secondary) {
      return rejectWithLog(
        state,
        "切换 CHAPTER VETERAN 被拒绝",
        `Chapter Veteran 的额外战规不能与主/副 CHAPTER TACTIC 重复（${chapterTacticName(tacticId)}）`,
      );
    }
  }
  if (state[slotKey] === tacticId) return state;
  const sideLabel = side === "alpha" ? "Alpha" : "Beta";
  const label = tacticId === "" ? "（未选）" : chapterTacticName(tacticId);
  const detail = `${sideLabel} Chapter Veteran 额外战规：${label}；点「新开一局」后生效（当前对局不受影响）`;
  const patch = appendLog(state, "info", "切换 CHAPTER VETERAN", detail);
  return { ...state, ...patch, [slotKey]: tacticId, error: null, notice: detail };
}

/**
 * 切换战前装备选择（Stage 66 补齐）：只改界面草稿，不重开对局；
 * 点「新开一局」时由 `resetGame` 传入 `createUiGame` 生效。
 * 仅允许当前所选队伍已接入的装备；每队至多 `maxEquipmentSelections()` 项，不可重复。
 */
export function toggleGameEquipment(
  state: UiState,
  side: "alpha" | "beta",
  equipmentId: string,
): UiState {
  const teamId = side === "alpha" ? state.alphaTeam : state.betaTeam;
  const allowed = equipmentForTeamUI(teamId)
    .filter((e) => e.implemented)
    .map((e) => e.id);
  if (!allowed.includes(equipmentId)) {
    return rejectWithLog(
      state,
      "切换装备被拒绝",
      `队伍 ${teamId} 没有可用装备：${equipmentId}`,
    );
  }
  const key = side === "alpha" ? "alphaEquipment" : "betaEquipment";
  const current = state[key];
  let next: string[];
  if (current.includes(equipmentId)) {
    next = current.filter((id) => id !== equipmentId);
  } else {
    if (current.length >= maxEquipmentSelections()) {
      return rejectWithLog(
        state,
        "切换装备被拒绝",
        `每队最多选择 ${maxEquipmentSelections()} 项装备`,
      );
    }
    next = [...current, equipmentId];
  }
  const sideLabel = side === "alpha" ? "Alpha" : "Beta";
  const selectedLabel =
    next.length === 0 ? "未选" : next.map((id) => equipmentName(id)).join("、");
  const detail = `${sideLabel} 装备：${selectedLabel}；点「新开一局」后生效（当前对局不受影响）`;
  const patch = appendLog(state, "info", "切换装备", detail);
  return side === "alpha"
    ? { ...state, ...patch, alphaEquipment: next, error: null, notice: detail }
    : { ...state, ...patch, betaEquipment: next, error: null, notice: detail };
}

export type RosterSide = "alpha" | "beta";
export type RosterExportFormat = "ros" | "rosz";

export interface RosterExportFile {
  side: RosterSide;
  format: RosterExportFormat;
  fileName: string;
  mime: string;
  /** `.ros` 文本内容（format = "ros" 时非 null）。 */
  text: string | null;
  /** `.rosz` ZIP 字节（format = "rosz" 时非 null）。 */
  bytes: Uint8Array | null;
}

export interface RosterExportResult {
  state: UiState;
  /** 成功时可下载文件描述（由组件触发浏览器下载）；失败为 null。 */
  file: RosterExportFile | null;
}

function rosterSideLabel(side: RosterSide): string {
  return side === "alpha" ? "Alpha" : "Beta";
}

function rosterFileName(rosterName: string, side: RosterSide, extension: string): string {
  const cleaned = rosterName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .slice(0, 60)
    .trim();
  return `${cleaned || `roster-${side}`}.${extension}`;
}

/**
 * 导入一方军表（Stage 50，§55）：解析 `.ros`/`.rosz` → 保存为待用自定义军表，并把该侧队伍选择
 * 切换到军表所属队伍；只改界面状态，不立刻重开对局（点「新开一局」才生效）。
 * 失败只记中文错误日志与 error，不改当前对局与已有选择。
 */
export function importRosterForSide(
  state: UiState,
  side: RosterSide,
  fileName: string,
  bytes: Uint8Array,
): UiState {
  const result = importRosterFile(fileName, bytes);
  const label = rosterSideLabel(side);
  if (!result.ok) {
    return rejectWithLog(state, "导入军表被拒绝", `${label} 军表 ${fileName}：${result.error}`);
  }
  const detail = `${fileName} → ${label}（${rosterSummaryText(result.summary)}，${result.source === "rosz" ? ".rosz" : ".ros"}）；点「新开一局」后生效（当前对局不受影响）`;
  const patch = appendLog(state, "info", "导入军表", detail);
  return {
    ...state,
    ...patch,
    alphaTeam: side === "alpha" ? result.roster.team : state.alphaTeam,
    betaTeam: side === "beta" ? result.roster.team : state.betaTeam,
    alphaCustomRoster: side === "alpha" ? result.roster : state.alphaCustomRoster,
    betaCustomRoster: side === "beta" ? result.roster : state.betaCustomRoster,
    error: null,
    notice: detail,
  };
}

/** 记录文件读取失败（Stage 50）：由 store 在 `File.arrayBuffer()` 抛错时调用。 */
export function rejectRosterFileRead(
  state: UiState,
  side: RosterSide,
  fileName: string,
  detail: string,
): UiState {
  return rejectWithLog(
    state,
    "导入军表被拒绝",
    `${rosterSideLabel(side)} 军表 ${fileName} 读取失败：${detail}`,
  );
}

/** 清除一方待用自定义军表（恢复默认军表；只改界面状态，不影响当前对局）。 */
export function clearCustomRoster(state: UiState, side: RosterSide): UiState {
  const current = side === "alpha" ? state.alphaCustomRoster : state.betaCustomRoster;
  if (current === null) return state;
  const label = rosterSideLabel(side);
  const detail = `${label} 自定义军表已清除（${current.name}）；点「新开一局」后使用默认军表（当前对局不受影响）`;
  const patch = appendLog(state, "info", "清除自定义军表", detail);
  return side === "alpha"
    ? { ...state, ...patch, alphaCustomRoster: null, error: null, notice: detail }
    : { ...state, ...patch, betaCustomRoster: null, error: null, notice: detail };
}

/**
 * 导出当前会话某一方的军表（Stage 50，§55）：读取 `session.rosters`（创建会话时的军表定义），
 * 生成确定性 `.ros` 文本或 `.rosz` ZIP 字节。快照恢复的会话没有军表定义 → 拒绝并记日志。
 * 纯函数：只返回文件描述，由组件在用户点击事件里触发浏览器下载（不自动写盘）。
 */
export function exportSessionRoster(
  state: UiState,
  side: RosterSide,
  format: RosterExportFormat,
): RosterExportResult {
  const label = rosterSideLabel(side);
  const roster = state.session.rosters?.[side];
  if (!roster) {
    return {
      state: rejectWithLog(
        state,
        "导出军表被拒绝",
        `${label}：当前会话没有保存军表定义（从快照恢复的会话无法反推军表；请新开一局后再导出）`,
      ),
      file: null,
    };
  }
  try {
    if (format === "ros") {
      const text = exportRosterRosText(roster);
      const fileName = rosterFileName(roster.name, side, "ros");
      const detail = `${label} ${fileName}（${text.length} 字符，.ros）`;
      const patch = appendLog(state, "info", "导出军表", detail);
      return {
        state: {
          ...state,
          ...patch,
          error: null,
          notice: `已准备 ${label} 军表 ${fileName}（.ros）`,
        },
        file: { side, format, fileName, mime: "application/xml", text, bytes: null },
      };
    }
    const bytes = exportRosterRoszBytes(roster);
    const fileName = rosterFileName(roster.name, side, "rosz");
    const detail = `${label} ${fileName}（${bytes.length} 字节，.rosz）`;
    const patch = appendLog(state, "info", "导出军表", detail);
    return {
      state: {
        ...state,
        ...patch,
        error: null,
        notice: `已准备 ${label} 军表 ${fileName}（.rosz）`,
      },
      file: { side, format, fileName, mime: "application/zip", text: null, bytes },
    };
  } catch (error) {
    return {
      state: rejectWithLog(
        state,
        "导出军表被拒绝",
        `${label}：${error instanceof Error ? error.message : String(error)}`,
      ),
      file: null,
    };
  }
}

export function setSeedDraft(state: UiState, value: string): UiState {
  return { ...state, seedDraft: value };
}

export function setActiveTool(state: UiState, tool: BoardTool): UiState {
  if (state.activeTool === tool) return state;
  return {
    ...state,
    activeTool: tool,
    moveMode: null,
    movePreview: null,
    deployPreview: null,
    measureResult: null,
    selectedTargetId: null,
    error: null,
    notice: tool === "measure" ? "测距工具：在棋盘上按住拖动，显示英寸距离与射程/视线判定" : null,
  };
}

export function selectOperative(state: UiState, id: string | null): UiState {
  if (id === null) {
    return {
      ...state,
      selectedOperativeId: null,
      selectedTargetId: null,
      moveMode: state.moveMode === "onslaught_charge" ? null : state.moveMode,
      movePreview: null,
      error: null,
    };
  }
  const exists = state.session.state.operatives.some((o) => o.id === id);
  if (!exists) return state;
  if (state.selectedOperativeId === id && state.selectedTargetId === null) {
    return {
      ...state,
      selectedOperativeId: null,
      moveMode: state.moveMode === "onslaught_charge" ? null : state.moveMode,
      movePreview: null,
      error: null,
    };
  }
  return {
    ...state,
    selectedOperativeId: id,
    selectedTargetId: null,
    moveMode: state.moveMode === "onslaught_charge" ? null : state.moveMode,
    movePreview: null,
    deployPreview: null,
    error: null,
  };
}

export function selectTarget(state: UiState, id: string | null): UiState {
  const nextId = id !== null && state.selectedTargetId === id ? null : id;
  if (state.moveMode === "onslaught_charge" && nextId === null) {
    return {
      ...state,
      selectedTargetId: null,
      moveMode: null,
      movePreview: null,
      error: null,
    };
  }
  return {
    ...state,
    selectedTargetId: nextId,
    movePreview: null,
    error: null,
  };
}

/** 只有存在引擎认可的冲锋落点，才进入目标落点交互模式。 */
function hasOnslaughtLanding(state: UiState, targetId: string): boolean {
  return legalActionsFor(state.session.state, state.session.params).some((action) => {
    const spec = actionSpecOf(action);
    return spec?.kind === "onslaught_charge" && spec.targetId === targetId;
  });
}

export function setMoveMode(state: UiState, kind: MovePreviewKind | null): UiState {
  if (kind === "onslaught_charge") {
    const game = state.session.state;
    const window = game.pendingDevastatingOnslaught;
    if (!window) {
      return rejectWithLog(state, "移动模式被拒绝", "当前没有 Devastating Onslaught 响应窗口");
    }
    if (state.moveMode === "onslaught_charge") {
      return {
        ...state,
        moveMode: null,
        selectedTargetId: null,
        movePreview: null,
        error: null,
      };
    }
    const butcher = game.operatives.find((o) => o.id === window.operativeId);
    const target = state.selectedTargetId
      ? game.operatives.find((o) => o.id === state.selectedTargetId)
      : undefined;
    if (!butcher || !target || !isDevastatingOnslaughtTarget(butcher, target)) {
      return rejectWithLog(
        state,
        "移动模式被拒绝",
        `请先在棋盘上点选 ${window.operativeId} 的 2″ 内合格敌方目标`,
      );
    }
    if (!hasOnslaughtLanding(state, target.id)) {
      return rejectWithLog(
        state,
        "移动模式被拒绝",
        `所选目标 ${target.id} 暂时没有合法的冲锋落点`,
      );
    }
    return {
      ...state,
      activeTool: "select",
      moveMode: "onslaught_charge",
      movePreview: null,
      deployPreview: null,
      measureResult: null,
      error: null,
    };
  }
  const nextKind = kind !== null && state.moveMode === kind ? null : kind;
  const leavingOnslaught = state.moveMode === "onslaught_charge" && nextKind === null;
  return {
    ...state,
    activeTool: nextKind === null ? state.activeTool : "select",
    moveMode: nextKind,
    movePreview: null,
    deployPreview: null,
    measureResult: nextKind === null ? state.measureResult : null,
    selectedTargetId: nextKind === null && !leavingOnslaught ? state.selectedTargetId : null,
    error: null,
  };
}

// ---------------------------------------------------------------------------
// 部署预览
// ---------------------------------------------------------------------------

function resolveDeployOpId(state: UiState, explicitOpId?: string | null): string | null {
  const s = state.session.state;
  if (s.phase !== "deploy" || s.activeTeam === null) return null;
  const candidateId = explicitOpId ?? state.selectedOperativeId;
  if (candidateId) {
    const op = s.operatives.find((o) => o.id === candidateId);
    if (op && op.team === s.activeTeam && !op.deployed && op.woundsCurrent > 0) return op.id;
  }
  return (
    s.operatives.find(
      (o) => o.team === s.activeTeam && !o.deployed && o.woundsCurrent > 0,
    )?.id ?? null
  );
}

/** 实时部署合法性预览（只读）；不修改对局状态。 */
export function previewDeployAt(state: UiState, point: Point, opId?: string | null): UiState {
  const { state: game, params } = state.session;
  const resolved = resolveDeployOpId(state, opId);
  if (resolved === null) {
    return {
      ...state,
      deployPreview: { point, legal: false, action: null, reason: "当前没有可部署的干员" },
      movePreview: null,
      error: null,
      notice: null,
    };
  }
  const preview = previewDeploy(game, resolved, point, params);
  return {
    ...state,
    selectedOperativeId: resolved,
    deployPreview: preview,
    movePreview: null,
    moveMode: null,
    activeTool: "select",
    error: null,
    notice: null,
  };
}

export function clearDeployPreview(state: UiState): UiState {
  if (state.deployPreview === null) return state;
  return { ...state, deployPreview: null };
}

export function commitDeployPreview(state: UiState): UiState {
  const preview = state.deployPreview;
  if (!preview) {
    return rejectWithLog(state, "部署被拒绝", "当前没有部署落点预览");
  }
  if (!preview.legal || !preview.action) {
    return rejectWithLog(state, "部署被拒绝", preview.reason ?? "该落点不满足部署条件");
  }
  return dispatchAction(state, preview.action);
}

// ---------------------------------------------------------------------------
// 移动预览
// ---------------------------------------------------------------------------

function resolveMoveActorId(state: UiState): string | null {
  const s = state.session.state;
  if (state.moveMode === "finish_move" && s.pendingMove !== null) return s.pendingMove.actorId;
  if (state.moveMode === "onslaught_charge") {
    return s.pendingDevastatingOnslaught?.operativeId ?? null;
  }
  if (s.activeOperativeId !== null) return s.activeOperativeId;
  return state.selectedOperativeId;
}

/** 实时移动落点预览（只读）；不修改对局状态。 */
export function previewMoveAt(state: UiState, point: Point): UiState {
  const kind = state.moveMode;
  if (kind === null) return state;
  const actorId = resolveMoveActorId(state);
  const { state: game, params } = state.session;
  if (actorId === null) {
    return {
      ...state,
      movePreview: { kind, point, legal: false, action: null, reason: "当前没有可移动的干员" },
      error: null,
    };
  }
  const preview = previewMove(
    game,
    actorId,
    kind,
    point,
    params,
    kind === "onslaught_charge" ? state.selectedTargetId : undefined,
  );
  return {
    ...state,
    movePreview: preview,
    deployPreview: null,
    error: null,
    notice: null,
  };
}

export function clearMovePreview(state: UiState): UiState {
  if (state.movePreview === null) return state;
  return { ...state, movePreview: null };
}

export function commitMovePreview(state: UiState): UiState {
  const preview = state.movePreview;
  if (!preview) {
    return rejectWithLog(state, "移动被拒绝", "当前没有移动落点预览");
  }
  if (!preview.legal || !preview.action) {
    return rejectWithLog(state, "移动被拒绝", preview.reason ?? "该落点不能满足移动条件");
  }
  return dispatchAction(state, preview.action);
}

// ---------------------------------------------------------------------------
// 测距
// ---------------------------------------------------------------------------

export interface MeasureOptions {
  attackerId?: string | null;
  snapIn?: number;
}

export function measureAt(
  state: UiState,
  from: Point,
  to: Point,
  options: MeasureOptions = {},
): UiState {
  const result: MeasureResult = measureLine(state.session.state, from, to, {
    params: state.session.params,
    ...(options.attackerId !== undefined ? { attackerId: options.attackerId } : {}),
    ...(options.snapIn !== undefined ? { snapIn: options.snapIn } : {}),
  });
  return { ...state, measureResult: result, error: null };
}

export function clearMeasure(state: UiState): UiState {
  if (state.measureResult === null) return state;
  return { ...state, measureResult: null };
}

// ---------------------------------------------------------------------------
// 棋盘点击（不依赖 Canvas 的语义入口，便于测试与无障碍操作）
// ---------------------------------------------------------------------------

export function boardClick(state: UiState, point: Point): UiState {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return state;
  if (state.activeTool === "measure") return state;
  const { state: game, params } = state.session;

  if (game.phase === "deploy") {
    const existingZones = Object.keys(game.dropZones).length > 0;
    if (!existingZones) {
      const edge = edgeForPoint(point, params);
      if (edge === null) {
        return rejectWithLog(state, "部署区选择被拒绝", "请点击棋盘边缘的部署带来选择部署区");
      }
      const actions = legalActionsFor(game, params);
      const action =
        actions.find((a) => {
          const spec = actionSpecOf(a);
          return spec?.kind === "choose_drop_zone" && spec.edge === edge;
        }) ?? null;
      if (!action) {
        return rejectWithLog(state, "部署区选择被拒绝", "当前不能选择部署区");
      }
      return dispatchAction(state, action);
    }
    const previewed = previewDeployAt(state, point);
    if (previewed.deployPreview?.legal && previewed.deployPreview.action) {
      return dispatchAction(previewed, previewed.deployPreview.action);
    }
    return rejectWithLog(
      previewed,
      "部署被拒绝",
      previewed.deployPreview?.reason ?? "该落点不能部署",
    );
  }

  if (game.phase !== "turning_point" || game.subPhase !== "firefight") {
    return state;
  }

  const view = viewOf(state);
  const focusActorId = view.highlights.focusActorId;
  const onslaughtWindow = game.pendingDevastatingOnslaught;

  if (onslaughtWindow !== undefined) {
    const hit = findOperativeAtPoint(view, point);
    const onslaughtTarget =
      hit !== null &&
      view.highlights.targets.find(
        (t) => t.targetId === hit.id && t.kinds.includes("onslaught_charge"),
      ) !== undefined;
    if (hit && onslaughtTarget) {
      if (state.moveMode === "onslaught_charge" && state.selectedTargetId === hit.id) {
        return {
          ...state,
          selectedTargetId: null,
          moveMode: null,
          movePreview: null,
          error: null,
        };
      }
      if (!hasOnslaughtLanding(state, hit.id)) {
        const rejected = rejectWithLog(state, "冲锋目标被拒绝", `目标 ${hit.id} 暂时没有合法的冲锋落点`);
        return { ...rejected, selectedTargetId: hit.id, moveMode: null, movePreview: null };
      }
      return {
        ...state,
        activeTool: "select",
        selectedTargetId: hit.id,
        moveMode: "onslaught_charge",
        movePreview: null,
        deployPreview: null,
        error: null,
        notice: null,
      };
    }
  }

  if (state.moveMode !== null && focusActorId !== null) {
    const previewed = previewMoveAt(state, point);
    if (previewed.movePreview?.legal && previewed.movePreview.action) {
      return dispatchAction(previewed, previewed.movePreview.action);
    }
    return rejectWithLog(
      previewed,
      "移动被拒绝",
      previewed.movePreview?.reason ?? "该落点不能移动",
    );
  }

  const hit = findOperativeAtPoint(view, point);
  if (hit) {
    const isTarget = view.highlights.targets.some((t) => t.targetId === hit.id);
    if (isTarget && hit.id !== focusActorId) {
      return selectTarget(state, hit.id);
    }
    return selectOperative(state, hit.id);
  }

  // 空白处点击：清除目标/选中项（当前激活焦点仍由 activeOperativeId 决定）。
  if (state.selectedTargetId !== null) {
    return { ...state, selectedTargetId: null, error: null };
  }
  if (state.selectedOperativeId !== null) {
    return { ...state, selectedOperativeId: null, error: null };
  }
  return state;
}

/** 当前是否显示反制窗口（给界面提示用，直接走桥接只读判定）。 */
export function isCounteractWindowOpen(state: UiState): boolean {
  return inCounteractWindow(state.session.state);
}

/** 供测试/组件使用：根据当前 UiState 构造完整视图模型。 */
export function selectView(state: UiState) {
  return viewOf(state);
}

/** 把动作的 spec 暴露给测试（只读）。 */
export function actionSpec(action: Action): ActionSpec | undefined {
  return actionSpecOf(action);
}
