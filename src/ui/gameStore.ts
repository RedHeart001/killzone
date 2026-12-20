import { create } from "zustand";
import type { Action, AiControl, MovePreviewKind, Point } from "./engineBridge";
import {
  aiAutoPlay,
  aiStep,
  boardClick,
  clearDeployPreview,
  clearMeasure,
  clearMovePreview,
  commitDeployPreview,
  commitMovePreview,
  createInitialUiState,
  dispatchAction,
  exportSnapshotText,
  importSnapshotText,
  measureAt,
  previewDeployAt,
  previewMoveAt,
  refreshReport,
  replayStepBy,
  resetGame,
  seekReplay,
  selectOperative,
  selectTarget,
  setActiveTool,
  setAiControl,
  setMoveMode,
  setSeedDraft,
  toggleReportPanel,
  type MeasureOptions,
  type UiState,
} from "./gameController";
import type { BoardTool } from "./viewModel";

export interface GameActions {
  dispatch: (action: Action) => void;
  reset: (seed?: string) => void;
  updateSeedDraft: (value: string) => void;
  setTool: (tool: BoardTool) => void;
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
  exportSnapshotText: () => void;
  importSnapshotText: (raw: string) => void;
  /** AI 接管单一阵营（"off" 关闭 / Alpha / Beta；只限制 AI 何时行动，不触碰对局状态）。 */
  setAiControl: (control: AiControl) => void;
  /** AI 推演一步（只选动作，提交仍走 dispatchAction 单入口；接管开启时只推进受控阵营）。 */
  aiStep: () => void;
  /** AI 自动推演到终局（关闭接管）或到人类回合/终局（开启接管），或步数上限。 */
  aiAutoPlay: () => void;
}

export type GameStore = UiState & GameActions;

/**
 * Zustand 5 store：只把 `gameController.ts` 的纯函数接到 React。
 * 所有对局写入都落到 `dispatch` → `dispatchAction` → `engineBridge.applyAction` → 引擎 `commit`。
 */
export const useGameStore = create<GameStore>()((set) => ({
  ...createInitialUiState(),
  dispatch: (action) => set((s) => dispatchAction(s, action)),
  reset: (seed) => set((s) => resetGame(s, seed)),
  updateSeedDraft: (value) => set((s) => setSeedDraft(s, value)),
  setTool: (tool) => set((s) => setActiveTool(s, tool)),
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
  importSnapshotText: (raw) => set((s) => importSnapshotText(s, raw)),
  setAiControl: (control) => set((s) => setAiControl(s, control)),
  aiStep: () => set((s) => aiStep(s)),
  aiAutoPlay: () => set((s) => aiAutoPlay(s)),
}));
