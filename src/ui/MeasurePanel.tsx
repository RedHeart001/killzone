"use client";

import { useGameStore } from "./gameStore";
import {
  MOVE_KIND_COLORS,
  MOVE_KIND_LABELS,
  type BoardTool,
  type GameView,
} from "./viewModel";
import { zhText } from "./zhTerms";

function toolLabel(tool: BoardTool): string {
  return tool === "measure" ? "测距" : "选择 / 操作";
}

export function MeasurePanel({ view }: { view: GameView }) {
  const setTool = useGameStore((s) => s.setTool);
  const clearMeasure = useGameStore((s) => s.clearMeasure);
  const measure = view.measure;
  const deployPreview = view.deployPreview;
  const movePreview = view.movePreview;
  const focusOp =
    view.highlights.focusActorId !== null
      ? (view.operatives.find((o) => o.id === view.highlights.focusActorId) ?? null)
      : null;

  return (
    <div className="board-tools" data-testid="board-tools">
      <div className="tool-bar">
        <div className="tool-group" role="group" aria-label="棋盘工具">
          <button
            type="button"
            className={`btn tool-btn${view.activeTool === "select" ? " is-active" : ""}`}
            data-testid="tool-select"
            aria-pressed={view.activeTool === "select"}
            onClick={() => setTool("select")}
          >
            选择 / 操作
          </button>
          <button
            type="button"
            className={`btn tool-btn${view.activeTool === "measure" ? " is-active" : ""}`}
            data-testid="tool-measure"
            aria-pressed={view.activeTool === "measure"}
            onClick={() => setTool("measure")}
          >
            测距（拖线）
          </button>
        </div>
        <span className="tool-hint">
          当前工具：<strong>{toolLabel(view.activeTool)}</strong>
          {view.activeTool === "measure"
            ? " · 按住拖动测距，起点/终点靠近干员时自动吸附并判定射程与视线"
            : " · 点击干员/目标/部署带或落点；部署与移动可直接拖动"}
        </span>
      </div>

      {measure && (
        <div
          className="readout measure-readout"
          data-testid="measure-readout"
          style={{ borderColor: measure.color }}
        >
          <div className="readout-head">
            <strong style={{ color: measure.color }}>测距 {measure.label}</strong>
            <span className="readout-sub">
              {measure.gapIn !== null ? `基座边缘间距 ${measure.gapIn.toFixed(2)}″` : "自由测距"}
              {measure.verdict === "ok"
                ? " · 射程与视线满足"
                : measure.verdict === "partial"
                  ? " · 仅满足其一"
                  : measure.verdict === "fail"
                    ? " · 射程/视线不满足"
                    : " · 未判定"}
            </span>
            <button type="button" className="btn btn-small" onClick={() => clearMeasure()}>
              清除测距线
            </button>
          </div>
          <div className="readout-body">
            <div className="readout-row">
              <span className="readout-label">起点</span>
              <span>
                {measure.attackerId
                  ? (view.operatives.find((o) => o.id === measure.attackerId)?.label ??
                    measure.attackerId)
                  : "自由点"}
                （{measure.from.x.toFixed(2)}″, {measure.from.y.toFixed(2)}″）
              </span>
            </div>
            <div className="readout-row">
              <span className="readout-label">终点</span>
              <span>
                {measure.targetId
                  ? (view.operatives.find((o) => o.id === measure.targetId)?.label ?? measure.targetId)
                  : "自由点"}
                （{measure.to.x.toFixed(2)}″, {measure.to.y.toFixed(2)}″）
              </span>
            </div>
            {measure.attackerId !== null && (
              <>
                <div className="readout-row">
                  <span className="readout-label">射程</span>
                  <span className="weapon-checks">
                    {measure.weapons.length === 0 ? (
                      <span className="status-bad">无远程武器</span>
                    ) : (
                      measure.weapons.map((weapon) => (
                        <span
                          key={weapon.weaponId}
                          className={`weapon-check ${weapon.inRange ? "is-ok" : "is-bad"}`}
                        >
                          {zhText(weapon.name)}（{weapon.rangeIn === null ? "无限制" : `${weapon.rangeIn}″`}）
                          {weapon.inRange ? " ✓" : " ✗"}
                        </span>
                      ))
                    )}
                  </span>
                </div>
                <div className="readout-row">
                  <span className="readout-label">视线</span>
                  <span className={measure.losOk ? "status-ok" : "status-bad"}>
                    {measure.losOk ? "可见 / 无遮挡" : "被阻挡"}
                  </span>
                  <span className="readout-label">掩体</span>
                  <span>
                    {measure.cover === "none"
                      ? "无掩体"
                      : measure.cover === "light"
                        ? "轻掩体"
                        : measure.cover === "heavy"
                          ? "重掩体"
                          : "—"}
                  </span>
                </div>
                <div className="readout-row readout-status">{zhText(measure.statusText)}</div>
              </>
            )}
          </div>
        </div>
      )}

      {deployPreview && (
        <div
          className={`readout preview-readout ${deployPreview.legal ? "is-ok" : "is-bad"}`}
          data-testid="deploy-readout"
        >
          <strong>{deployPreview.legal ? "部署预览：可放置" : "部署预览：不可放置"}</strong>
          <span>
            落点 ({deployPreview.point.x.toFixed(2)}″, {deployPreview.point.y.toFixed(2)}″)
            {deployPreview.reason ? ` · ${deployPreview.reason}` : " · 松开鼠标即部署"}
          </span>
        </div>
      )}

      {movePreview && (
        <div
          className={`readout preview-readout ${movePreview.legal ? "is-ok" : "is-bad"}`}
          data-testid="move-readout"
        >
          <strong>
            {zhText(MOVE_KIND_LABELS[movePreview.kind])}：
            {movePreview.legal ? "可移动" : "不可移动"}
          </strong>
          <span>
            落点 ({movePreview.point.x.toFixed(2)}″, {movePreview.point.y.toFixed(2)}″)
            {focusOp
              ? ` · 距离 ${Math.hypot(
                  movePreview.point.x - focusOp.position.x,
                  movePreview.point.y - focusOp.position.y,
                ).toFixed(2)}″`
              : ""}
            {movePreview.reason ? ` · ${movePreview.reason}` : " · 松开鼠标即执行"}
          </span>
        </div>
      )}

      <div className="legend" aria-label="颜色图例">
        <span className="legend-item">
          <i style={{ background: "#2ecc71" }} /> 测距：射程+视线满足
        </span>
        <span className="legend-item">
          <i style={{ background: "#f1c40f" }} /> 仅满足其一
        </span>
        <span className="legend-item">
          <i style={{ background: "#e74c3c" }} /> 都不满足
        </span>
        <span className="legend-item">
          <i style={{ background: "#9fb3c8" }} /> 仅测距
        </span>
        <span className="legend-sep" />
        <span className="legend-item">
          <i style={{ background: "#22c55e" }} /> 目标：无掩体
        </span>
        <span className="legend-item">
          <i style={{ background: "#f59e0b" }} /> 轻掩体
        </span>
        <span className="legend-item">
          <i style={{ background: "#ef4444" }} /> 重掩体
        </span>
        <span className="legend-sep" />
        {(Object.keys(MOVE_KIND_LABELS) as (keyof typeof MOVE_KIND_LABELS)[]).map((kind) => (
          <span key={kind} className="legend-item">
            <i style={{ background: MOVE_KIND_COLORS[kind] }} /> {zhText(MOVE_KIND_LABELS[kind])}
          </span>
        ))}
      </div>
    </div>
  );
}