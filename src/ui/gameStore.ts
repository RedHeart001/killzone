import { create } from "zustand";
import type { Action, AiControl, CreateApprovedOpsUiGameOptions, MovePreviewKind, Point } from "./engineBridge";
import {
  AI_AUTO_MAX_STEPS,
  aiAutoPlay,
  aiLlmAutoPlay as runAiLlmAutoPlay,
  aiLlmStep as runAiLlmStep,
  aiStep,
  beginLlmIntent,
  boardClick,
  clearCustomRoster,
  clearDeployPreview,
  clearMeasure,
  clearMovePreview,
  commitDeployPreview,
  commitMovePreview,
  createInitialUiState,
  dispatchAction,
  exportSessionRoster,
  exportSnapshotText,
  finishLlmIntent,
  importRosterForSide,
  importSnapshotText,
  measureAt,
  prepareLlmIntentRequest,
  previewDeployAt,
  preparePovView,
  previewMoveAt,
  refreshReport,
  rejectLlmIntentRequest,
  rejectRosterFileRead,
  replayStepBy,
  resetGame,
  startEliminationDuelGame,
  startExpeditionBattleGame,
  type StartExpeditionBattleGameOptions,
  startApprovedOpsGame,
  type StartEliminationDuelGameOptions,
  resumeFromReplay,
  seekReplay,
  selectOperative,
  selectTarget,
  sendLlmIntentRequest,
  setActiveTool,
  setAiControl,
  setAiLlmEnabled,
  setGameChapterTactics,
  setGameTeams,
  setMoveMode,
  setSeedDraft,
  setGameVeteranTactic,
  toggleGameEquipment,
  toggleReportPanel,
  type BoardIntentFetch,
  type MeasureOptions,
  type RosterExportFile,
  type RosterExportFormat,
  type RosterSide,
  type UiState,
} from "./gameController";
import type { BoardTool } from "./viewModel";

function getBoardIntentFetch(): BoardIntentFetch {
  const candidate = (globalThis as { fetch?: unknown }).fetch;
  if (typeof candidate !== "function") {
    return async () => {
      throw new Error("当前环境缺少 fetch，无法请求 LLM 意图");
    };
  }
  return candidate.bind(globalThis) as unknown as BoardIntentFetch;
}

async function readUploadedFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("FileReader 读取失败"));
    reader.readAsArrayBuffer(file);
  });
}

/** 每次发起/取消 LLM 意图等待递增：旧请求回来时若代数已变，丢弃结果不改当前状态。 */
let llmRunEpoch = 0;
/** 当前等待中的请求控制器（Stage 37，§42）：取消/切开关/重置/导入/新请求时中止底层 HTTP。 */
let llmAbortController: AbortController | null = null;

/** 中止进行中的 LLM 意图请求（若有）。幂等；不影响代数（调用方自行递增）。 */
function cancelLlmRequest(): void {
  const controller = llmAbortController;
  llmAbortController = null;
  if (controller && !controller.signal.aborted) controller.abort();
}

/**
 * 执行一次带等待态的异步控制器调用：
 * - `onPending` 收到中间等待状态时，仅当 store 仍停留在同一会话且没有其他等待请求时才发布；
 * - 最终结果只在没有外部推进/重置/切换开关、且代数未变时应用（等待期间用户改的接管设置、
 *   种子草稿与复盘面板展开状态不被旧结果覆盖）；被丢弃时清掉本请求遗留的等待标记。
 */
async function runWithLlmPending(
  start: UiState,
  run: (
    onPending: (pending: UiState) => void,
    shouldContinue: () => boolean,
    signal: AbortSignal,
  ) => Promise<UiState>,
): Promise<void> {
  cancelLlmRequest();
  const epoch = ++llmRunEpoch;
  const controller = new AbortController();
  llmAbortController = controller;
  // store 里最后一次由本次推演发布的状态（起始态或等待态）；对局推进/重置/导入/关开关后不再匹配。
  let lastPublished = useGameStore.getState();
  const compatible = (state: UiState): boolean =>
    state === lastPublished ||
    (state.session === lastPublished.session &&
      state.session.seed === lastPublished.session.seed &&
      state.ai === lastPublished.ai &&
      state.aiLlmEnabled);
  const mergeLocal = (state: UiState, next: UiState): UiState => ({
    ...next,
    aiControl: state.aiControl,
    seedDraft: state.seedDraft,
    report: { ...next.report, open: state.report.open },
  });
  const onPending = (pending: UiState): void => {
    if (llmRunEpoch !== epoch) return;
    const current = useGameStore.getState();
    // 只有 store 仍停在本次推演上次发布的等待态/起始态时才发布新的等待态，
    // 避免把等待期间用户做的其他操作（接管切换、拒绝日志、对局推进等）覆盖掉。
    if (current !== lastPublished) return;
    useGameStore.setState(pending);
    lastPublished = useGameStore.getState();
  };
  const shouldContinue = (): boolean =>
    llmRunEpoch === epoch && compatible(useGameStore.getState());
  let result: UiState;
  try {
    result = await run(onPending, shouldContinue, controller.signal);
  } finally {
    if (llmAbortController === controller) llmAbortController = null;
  }
  if (llmRunEpoch !== epoch) return;
  const current = useGameStore.getState();
  if (!compatible(current)) {
    if (current.aiLlmPendingTp !== null) {
      useGameStore.setState({ aiLlmPendingTp: null });
    }
    return;
  }
  useGameStore.setState((state) => {
    if (llmRunEpoch !== epoch || !compatible(state)) return state;
    return mergeLocal(state, result);
  });
}

export interface GameActions {
  dispatch: (action: Action) => void;
  reset: (seed?: string) => void;
  /** 新开 Approved Ops 2026 合成试验场（不替换旧开放对战 reset 行为）。 */
  startApprovedOps: (options?: CreateApprovedOpsUiGameOptions) => void;
  /** 新开 3D 全灭决斗：玩家 Alpha，Beta 仅由本地同步规则 AI 操作，不调用 LLM。 */
  startEliminationDuel: (options?: StartEliminationDuelGameOptions) => void;
  /** 从远征档案进入已固化名册与有效数值的全灭战斗；无 LLM。 */
  startExpeditionBattle: (options: StartExpeditionBattleGameOptions) => void;
  updateSeedDraft: (value: string) => void;
  setTool: (tool: BoardTool) => void;
  /** 主视角进入前的 UI 清理：取消未提交的预览/测距但不派发任何动作。 */
  preparePovView: () => void;
  selectOperative: (id: string | null) => void;
  selectTarget: (id: string | null) => void;
  setMoveMode: (kind: MovePreviewKind | null) => void;
  previewDeployAt: (point: Point, opId?: string | null) => void;
  commitDeployPreview: () => void;
  clearDeployPreview: () => void;
  previewMoveAt: (point: Point) => void;
  commitMovePreview: () => void;
  clearMovePreview: () => void;
  measureAt: (from: Point, to: Point, options?: MeasureOptions) => void;
  clearMeasure: () => void;
  boardClick: (point: Point) => void;
  dismiss: () => void;
  toggleReportPanel: () => void;
  refreshReport: () => void;
  seekReplay: (index: number) => void;
  replayStepBy: (delta: number) => void;
  /** 从回放第 index 步分叉继续对局（截断后续步骤并按前缀重建 AI 历史/权重；Stage 39，§44）。 */
  resumeFromReplay: (index: number) => void;
  exportSnapshotText: () => void;
  importSnapshotText: (raw: string) => void;
  /** AI 接管单一阵营（"off" 关闭 / Alpha / Beta；只限制 AI 何时行动，不触碰对局状态）。 */
  setAiControl: (control: AiControl) => void;
  /** 导入一方军表（Stage 50，§55）：读文件字节 → 解析并保存为下一局待用军表（失败记日志不改当前对局）。 */
  importRosterFile: (side: RosterSide, file: File) => Promise<void>;
  /** 清除一方待用自定义军表（恢复该侧默认军表；只改界面状态）。 */
  clearCustomRoster: (side: RosterSide) => void;
  /** 导出当前会话某一方军表（Stage 50）：返回文件描述供组件触发下载；无定义/校验失败返回 null。 */
  exportRoster: (side: RosterSide, format: RosterExportFormat) => RosterExportFile | null;
  /** 切换对阵队伍（Stage 41，§46）：只改界面选择，点「新开一局」后生效。 */
  setGameTeams: (alphaTeam: string, betaTeam: string) => void;
  /** 切换 Chapter Tactic（Stage 43，§48）：只改界面选择，点「新开一局」后生效。 */
  setChapterTactic: (side: "alpha" | "beta", slot: "primary" | "secondary", tacticId: string) => void;
  /** 切换战前装备选择（Stage 66 补齐）：只改界面选择，点「新开一局」后生效。 */
  toggleEquipment: (side: "alpha" | "beta", equipmentId: string) => void;
  /** 切换 Chapter Veteran 额外战规（Stage 67 §73）：只改界面选择，点「新开一局」后生效。 */
  setVeteranTactic: (side: "alpha" | "beta", tacticId: string) => void;
  /** AI 推演一步（只选动作，提交仍走 dispatchAction 单入口；接管开启时只推进受控阵营）。 */
  aiStep: () => void;
  /** AI 自动推演到终局（关闭接管）或到人类回合/终局（开启接管），或步数上限。 */
  aiAutoPlay: (maxSteps?: number) => void;
  /** 切换 LLM 战术意图接管（关闭时不发网络请求，行为与 Stage 34 完全一致）。 */
  setAiLlmEnabled: (enabled: boolean) => void;
  /** 为当前 TP 开场请求一次服务端 LLM 意图（仅显式点击；失败/无配置按 N1 退回默认权重）。 */
  requestLlmIntent: () => Promise<void>;
  /** LLM 接管下推演一步：TP 开场先取意图，再经 Action 单入口提交。 */
  aiLlmStep: () => Promise<void>;
  /** LLM 接管下自动推演：每个 TP 开场等待意图，再按关闭/单阵营接管规则推进。 */
  aiLlmAutoPlay: () => Promise<void>;
}

export type GameStore = UiState & GameActions;

/**
 * Zustand 5 store：只把 `gameController.ts` 的纯函数接到 React。
 * 所有对局写入都落到 `dispatch` → `dispatchAction` → `engineBridge.applyAction` → 引擎 `commit`。
 */
export const useGameStore = create<GameStore>()((set) => ({
  ...createInitialUiState(),
  dispatch: (action) => set((s) => dispatchAction(s, action)),
  reset: (seed) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => resetGame(s, seed));
  },
  startApprovedOps: (options) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => startApprovedOpsGame(s, options));
  },
  startEliminationDuel: (options) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => startEliminationDuelGame(s, options));
  },
  startExpeditionBattle: (options) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => startExpeditionBattleGame(s, options));
  },
  updateSeedDraft: (value) => set((s) => setSeedDraft(s, value)),
  setTool: (tool) => set((s) => setActiveTool(s, tool)),
  preparePovView: () => set((s) => preparePovView(s)),
  selectOperative: (id) => set((s) => selectOperative(s, id)),
  selectTarget: (id) => set((s) => selectTarget(s, id)),
  setMoveMode: (kind) => set((s) => setMoveMode(s, kind)),
  previewDeployAt: (point, opId) => set((s) => previewDeployAt(s, point, opId)),
  commitDeployPreview: () => set((s) => commitDeployPreview(s)),
  clearDeployPreview: () => set((s) => clearDeployPreview(s)),
  previewMoveAt: (point) => set((s) => previewMoveAt(s, point)),
  commitMovePreview: () => set((s) => commitMovePreview(s)),
  clearMovePreview: () => set((s) => clearMovePreview(s)),
  measureAt: (from, to, options) => set((s) => measureAt(s, from, to, options)),
  clearMeasure: () => set((s) => clearMeasure(s)),
  boardClick: (point) => set((s) => boardClick(s, point)),
  dismiss: () => set({ error: null, notice: null }),
  toggleReportPanel: () => set((s) => toggleReportPanel(s)),
  refreshReport: () => set((s) => refreshReport(s)),
  seekReplay: (index) => set((s) => seekReplay(s, index)),
  replayStepBy: (delta) => set((s) => replayStepBy(s, delta)),
  exportSnapshotText: () => set((s) => exportSnapshotText(s)),
  setAiControl: (control) => set((s) => setAiControl(s, control)),
  setGameTeams: (alphaTeam, betaTeam) =>
    set((s) => {
      // 只改界面选择，不重开对局；等点「新开一局」时 resetGame 才使用它们。
      return setGameTeams(s, alphaTeam, betaTeam);
    }),
  setChapterTactic: (side, slot, tacticId) =>
    set((s) => setGameChapterTactics(s, side, slot, tacticId)),
  toggleEquipment: (side, equipmentId) =>
    set((s) => toggleGameEquipment(s, side, equipmentId)),
  setVeteranTactic: (side, tacticId) =>
    set((s) => setGameVeteranTactic(s, side, tacticId)),
  importRosterFile: async (side, file) => {
    try {
      const bytes = await readUploadedFileBytes(file);
      set((s) => importRosterForSide(s, side, file.name, bytes));
    } catch (error) {
      set((s) =>
        rejectRosterFileRead(s, side, file.name, error instanceof Error ? error.message : String(error)),
      );
    }
  },
  clearCustomRoster: (side) => set((s) => clearCustomRoster(s, side)),
  exportRoster: (side, format) => {
    const result = exportSessionRoster(useGameStore.getState(), side, format);
    set(result.state);
    return result.file;
  },
  aiStep: () => set((s) => aiStep(s)),
  aiAutoPlay: (maxSteps) => set((s) => aiAutoPlay(s, maxSteps)),
  // 重置/导入会替换会话：取消等待中的 LLM 请求并丢弃其迟到结果（Stage 37）。
  importSnapshotText: (raw) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => importSnapshotText(s, raw));
  },
  setAiLlmEnabled: (enabled) =>
    set((s) => {
      if (s.aiLlmEnabled === enabled) return s;
      cancelLlmRequest();
      llmRunEpoch += 1;
      return setAiLlmEnabled(s, enabled);
    }),
  requestLlmIntent: async () => {
    const start = useGameStore.getState();
    const prepared = prepareLlmIntentRequest(start);
    if (!prepared.ok) {
      set((s) => rejectLlmIntentRequest(s, prepared.detail));
      return;
    }
    cancelLlmRequest();
    const epoch = ++llmRunEpoch;
    const controller = new AbortController();
    llmAbortController = controller;
    set((s) => beginLlmIntent(s, prepared.request));
    let transport;
    try {
      transport = await sendLlmIntentRequest(
        prepared.request,
        getBoardIntentFetch(),
        controller.signal,
      );
    } finally {
      if (llmAbortController === controller) llmAbortController = null;
    }
    if (llmRunEpoch !== epoch) return;
    set((s) => finishLlmIntent(s, prepared.request, transport));
  },
  aiLlmStep: async () => {
    const start = useGameStore.getState();
    if (!start.aiLlmEnabled) {
      set((s) => aiStep(s));
      return;
    }
    if (start.aiLlmPendingTp !== null) {
      set((s) =>
        rejectLlmIntentRequest(s, `正在等待 TP ${start.aiLlmPendingTp} 的 LLM 意图响应，请稍候`),
      );
      return;
    }
    await runWithLlmPending(start, (onPending, shouldContinue, signal) =>
      runAiLlmStep(start, getBoardIntentFetch(), onPending, shouldContinue, signal),
    );
  },
  aiLlmAutoPlay: async () => {
    const start = useGameStore.getState();
    if (!start.aiLlmEnabled) {
      set((s) => aiAutoPlay(s));
      return;
    }
    if (start.aiLlmPendingTp !== null) {
      set((s) =>
        rejectLlmIntentRequest(s, `正在等待 TP ${start.aiLlmPendingTp} 的 LLM 意图响应，请稍候`),
      );
      return;
    }
    await runWithLlmPending(start, (onPending, shouldContinue, signal) =>
      runAiLlmAutoPlay(
        start,
        getBoardIntentFetch(),
        AI_AUTO_MAX_STEPS,
        onPending,
        shouldContinue,
        signal,
      ),
    );
  },
  resumeFromReplay: (index) => {
    cancelLlmRequest();
    llmRunEpoch += 1;
    set((s) => resumeFromReplay(s, index));
  },
}));
