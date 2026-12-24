"use client";

import { useGameStore } from "./gameStore";
import { actionTargetId, MOVE_KIND_LABELS, type GameView } from "./viewModel";

export function ActionPanel({ view }: { view: GameView }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const setMoveMode = useGameStore((s) => s.setMoveMode);
  const selectTarget = useGameStore((s) => s.selectTarget);
  const state = view.session.state;
  const onslaughtActive =
    state.pendingDevastatingOnslaught !== undefined || view.moveMode === "onslaught_charge";
  const actionBar = view.actionBar;
  const selectedTargetId = view.selectedTargetId;
  const targetLabel =
    selectedTargetId !== null
      ? (view.operatives.find((o) => o.id === selectedTargetId)?.label ?? selectedTargetId)
      : null;

  const sections = actionBar.sections
    .map((section) => {
      if (
        selectedTargetId !== null &&
        (section.id === "attack" || section.id === "guard_window")
      ) {
        return {
          ...section,
          options: section.options.filter(
            (option) =>
              option.kind === "skip_guard" || actionTargetId(option.action) === selectedTargetId,
          ),
        };
      }
      return section;
    })
    .filter((section) => {
      if (section.options.length === 0) return false;
      if (onslaughtActive && (section.id === "attack" || section.id === "guard_window" || section.id === "ploy")) {
        return false;
      }
      return true;
    });

  const focusOp =
    actionBar.focusActorId !== null
      ? (view.operatives.find((o) => o.id === actionBar.focusActorId) ?? null)
      : null;
  const choosingEdge =
    state.phase === "deploy" && Object.keys(state.dropZones).length === 0;
  const deploying =
    state.phase === "deploy" && Object.keys(state.dropZones).length > 0;
  const hasAnyPanelAction = sections.length > 0 || actionBar.moveModes.length > 0;

  return (
    <section className="panel action-panel" aria-label="合法动作" data-testid="action-panel">
      <div className="panel-head">
        <h3>动作</h3>
        <span className="panel-hint" data-testid="focus-actor">
          {focusOp
            ? `焦点：${focusOp.label}`
            : choosingEdge
              ? "选择部署边"
              : "—"}
        </span>
      </div>

      {deploying && (
        <div className="deploy-status" data-testid="deploy-status">
          <div className="deploy-status-title">
            当前部署：<strong>{view.highlights.deploy.opLabel ?? "无可部署干员"}</strong>
          </div>
          {view.deployPreview ? (
            <div className={view.deployPreview.legal ? "status-ok" : "status-bad"}>
              {view.deployPreview.legal
                ? `可放置 (${view.deployPreview.point.x.toFixed(2)}″, ${view.deployPreview.point.y.toFixed(2)}″)`
                : (view.deployPreview.reason ?? "该落点不可放置")}
            </div>
          ) : (
            <div className="status-muted">
              在棋盘上移动/拖动实时检查；绿点 = 合法部署落点，绿色虚线圈 = 可放置。
            </div>
          )}
        </div>
      )}

      {(actionBar.moveModes.length > 0 || view.moveMode !== null) && (
        <div className="move-modes" data-testid="move-modes">
          <div className="move-modes-head">
            <strong>移动方式</strong>
            <span className="panel-hint">选一种后在棋盘上拖动或点击落点</span>
          </div>
          <div className="move-mode-row">
            {actionBar.moveModes.map((mode) => (
              <button
                key={mode.kind}
                type="button"
                className={`btn move-mode-btn${mode.selected ? " is-selected" : ""}`}
                style={{ borderColor: mode.color }}
                data-testid={`move-mode-${mode.kind}`}
                data-selected={mode.selected ? "true" : "false"}
                onClick={() => setMoveMode(mode.kind)}
              >
                <span className="move-mode-name" style={{ color: mode.color }}>
                  {mode.label}
                </span>
                <span className="move-mode-meta">
                  {mode.ap}AP · ≤{mode.maxIn.toFixed(2)}″ · 采样 {mode.count}
                </span>
              </button>
            ))}
          </div>
          {view.moveMode !== null && (
            <div className="move-mode-active">
              <span>
                当前：{actionBar.moveModes.find((m) => m.kind === view.moveMode)?.label ?? MOVE_KIND_LABELS[view.moveMode]}
                ；在棋盘上拖动/点击落点（再点一次按钮或点取消退出）。
              </span>
              <button
                type="button"
                className="btn btn-small"
                data-testid="move-mode-cancel"
                onClick={() => setMoveMode(null)}
              >
                取消移动模式
              </button>
            </div>
          )}
          {view.movePreview && (
            <div
              className={view.movePreview.legal ? "status-ok" : "status-bad"}
              data-testid="move-preview-status"
            >
              {view.movePreview.legal
                ? `可移动 (${view.movePreview.point.x.toFixed(2)}″, ${view.movePreview.point.y.toFixed(2)}″)`
                : (view.movePreview.reason ?? "该落点不可移动")}
            </div>
          )}
        </div>
      )}

      {targetLabel !== null && (
        <div className="target-filter" data-testid="target-filter">
          <span>{onslaughtActive ? "已选 Devastating Onslaught 目标" : "目标筛选"}：{targetLabel}</span>
          <button type="button" className="btn btn-small" onClick={() => selectTarget(null)}>
            {onslaughtActive ? "取消目标" : "显示全部目标"}
          </button>
        </div>
      )}

      {!hasAnyPanelAction && (
        <p className="empty-hint">
          {choosingEdge
            ? "点击棋盘四条边缘的部署带，或使用下方「流程动作」按钮选择部署边。"
            : state.phase === "game_end"
              ? "对局已结束。可在顶部输入种子后点击「新开一局」重开。"
              : "当前没有合法动作；按阶段提示操作或结束激活。"}
        </p>
      )}

      {sections.map((section) => (
        <div key={section.id} className={`action-section action-section-${section.id}`}>
          <h4>
            {section.title}
            <span className="section-count">{section.options.length}</span>
          </h4>
          {section.hint && <p className="section-hint">{section.hint}</p>}
          <div className="action-options">
            {section.options.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`btn action-btn kind-${option.kind}`}
                data-testid={`action-${option.kind}`}
                data-action-kind={option.kind}
                title={`${option.label}（${option.costText}）`}
                onClick={() => dispatch(option.action)}
              >
                <span className="action-btn-label">{option.label}</span>
                <span className="action-btn-cost">{option.costText}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
