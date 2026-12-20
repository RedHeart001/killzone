import {
  DEFAULT_GAME_SEED,
  actionSpecOf,
  aiNextAction,
  applyAction,
  createUiGame,
  edgeForPoint,
  exportSessionSnapshot,
  extendAiTurn,
  inCounteractWindow,
  legalActionsFor,
  measureLine,
  newAiTurn,
  pendingTeam,
  previewDeploy,
  previewMove,
  replayFrameAt,
  replayLength,
  reportForSession,
  restoreSessionSnapshot,
  type Action,
  type ActionSpec,
  type AiControl,
  type AiTurnState,
  type DeployPreview,
  type GameState,
  type MeasureResult,
  type MovePreview,
  type MovePreviewKind,
  type Point,
  type ReplayFrame,
  type RuleParams,
  type SessionReportResult,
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

export function createInitialUiState(seed: string = DEFAULT_GAME_SEED): UiState {
  const trimmed = seed.trim();
  const session = createUiGame({ seed: trimmed });
  return uiStateForSession(session, trimmed);
}

function uiStateForSession(session: UiGameSession, seedDraft: string): UiState {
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
        text: `新局开始：种子 ${seedDraft.trim()} · 无任务开放对战（双方 Legionaries）`,
      },
    ],
    nextLogId: 2,
    report: initialReportPanel(),
    ai: newAiTurn(session),
    aiControl: "off",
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
    if (result.outcome === "win") return `终局：${teamLabel(result.winner)} 获胜`;
    return `终局：平局（VP ${next.teams.map((t) => `${teamLabel(t)} ${next.vp[t] ?? 0}`).join(" / ")}）`;
  }
  if (
    next.phase === "turning_point" &&
    (prev.phase !== "turning_point" || next.tp !== prev.tp)
  ) {
    return `进入第 ${next.tp} / ${params.turningPoints} TP · Strategy 阶段`;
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

/**
 * 从快照文本恢复会话（N6 跨版本/篡改由引擎拒绝）。
 * 成功则替换 session 并清空选择/预览，保留复盘面板为收起状态；失败原样保留当前对局。
 */
export function importSnapshotText(state: UiState, raw: string): UiState {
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
    const session = restoreSessionSnapshot(raw, state.session.params);
    const patch = appendLog(
      state,
      "info",
      "导入会话快照",
      `种子 ${session.seed} · 已重放 ${session.replay.steps.length} 步`,
    );
    const aiControl =
      state.aiControl === "off" || session.state.teams.includes(state.aiControl)
        ? state.aiControl
        : "off";
    return {
      ...state,
      ...patch,
      session,
      aiControl,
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
    return createInitialUiState(trimmed);
  } catch (error) {
    return {
      ...state,
      seedDraft: raw,
      error: error instanceof Error ? error.message : String(error),
      notice: null,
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
    return { ...state, selectedOperativeId: null, selectedTargetId: null, error: null };
  }
  const exists = state.session.state.operatives.some((o) => o.id === id);
  if (!exists) return state;
  if (state.selectedOperativeId === id && state.selectedTargetId === null) {
    return { ...state, selectedOperativeId: null, error: null };
  }
  return {
    ...state,
    selectedOperativeId: id,
    selectedTargetId: null,
    movePreview: null,
    deployPreview: null,
    error: null,
  };
}

export function selectTarget(state: UiState, id: string | null): UiState {
  const nextId = id !== null && state.selectedTargetId === id ? null : id;
  return {
    ...state,
    selectedTargetId: nextId,
    error: null,
  };
}

export function setMoveMode(state: UiState, kind: MovePreviewKind | null): UiState {
  const nextKind = kind !== null && state.moveMode === kind ? null : kind;
  return {
    ...state,
    activeTool: nextKind === null ? state.activeTool : "select",
    moveMode: nextKind,
    movePreview: null,
    deployPreview: null,
    measureResult: nextKind === null ? state.measureResult : null,
    selectedTargetId: nextKind === null ? state.selectedTargetId : null,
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
  const preview = previewMove(game, actorId, kind, point, params);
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
