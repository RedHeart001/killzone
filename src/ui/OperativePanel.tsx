"use client";

import { actionSpecOf, type Action } from "./engineBridge";
import { useGameStore } from "./gameStore";
import {
  statusDescription,
  statusLabel,
  type GameView,
  type OperativeCardVM,
} from "./viewModel";

function activateActionFor(view: GameView, opId: string, order: "engage" | "conceal"): Action | null {
  for (const action of view.legalActions) {
    const spec = actionSpecOf(action);
    if (spec?.kind === "activate" && spec.actorId === opId && spec.order === order) {
      return action;
    }
  }
  return null;
}

function OperativeCard({
  op,
  view,
  canDrag,
  onActivate,
}: {
  op: OperativeCardVM;
  view: GameView;
  canDrag: boolean;
  onActivate: (action: Action) => void;
}) {
  const selectOperative = useGameStore((s) => s.selectOperative);
  const engage = op.hasOrderAction ? activateActionFor(view, op.id, "engage") : null;
  const conceal = op.hasOrderAction ? activateActionFor(view, op.id, "conceal") : null;
  const state = view.session.state;
  const isDeployTarget =
    state.phase === "deploy" &&
    op.team === state.activeTeam &&
    !op.deployed &&
    op.alive &&
    Object.keys(state.dropZones).length > 0;

  const classes = [
    "op-card",
    `team-${op.team}`,
    op.id === view.selectedOperativeId ? "is-selected" : "",
    op.isActive ? "is-active" : "",
    !op.alive ? "is-dead" : "",
    op.activationState === "expended" && op.deployed && op.alive ? "is-expended" : "",
    isDeployTarget ? "is-deploy-target" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const ranged = op.weapons.filter((w) => w.kind === "ranged");
  const melee = op.weapons.filter((w) => w.kind === "melee");
  const woundsPct =
    op.woundsMax > 0 ? Math.max(0, Math.min(100, (op.woundsCurrent / op.woundsMax) * 100)) : 0;
  const totalDots = Math.max(op.aplBase, op.aplEffective, 1);

  return (
    <article
      className={classes}
      data-testid={`op-card-${op.id}`}
      data-selected={op.id === view.selectedOperativeId ? "true" : "false"}
      onClick={() => selectOperative(op.id)}
      draggable={canDrag}
      onDragStart={(e) => {
        if (!canDrag) return;
        e.dataTransfer.setData("text/plain", op.id);
        e.dataTransfer.effectAllowed = "move";
        // 注意：selectOperative 对已选中干员是「切换取消」，拖拽时不能让已选中干员被取消，
        // 否则拖放会回退到默认第一名待部署干员，导致逐模型部署落错人。
        if (useGameStore.getState().selectedOperativeId !== op.id) selectOperative(op.id);
      }}
    >
      <header className="op-card-head">
        <span className="team-dot" style={{ background: op.color }} aria-hidden="true" />
        <strong className="op-name">{op.label}</strong>
        <span className="op-team">{op.teamLabel}</span>
      </header>

      <div className="op-chips">
        {!op.deployed && <span className="chip chip-muted">未部署</span>}
        {!op.alive && <span className="chip chip-dead">失能</span>}
        {op.alive && op.deployed && (
          <span
            className={`chip ${
              op.order === "engage"
                ? "chip-engage"
                : op.order === "conceal"
                  ? "chip-conceal"
                  : "chip-muted"
            }`}
            title={op.orderLabel}
          >
            Order：{op.order === "engage" ? "Engage" : op.order === "conceal" ? "Conceal" : "未指定"}
          </span>
        )}
        {op.alive && op.deployed && (
          <span className={`chip ${op.activationState === "ready" ? "chip-ready" : "chip-expended"}`}>
            {op.activationState === "ready" ? "Ready 未激活" : "Expended 已激活"}
          </span>
        )}
        {op.isActive && (
          <span className="chip chip-active">{op.isCounteracting ? "反制中" : "激活中"}</span>
        )}
        {op.onGuard && <span className="chip chip-guard">On Guard</span>}
        {op.injured && <span className="chip chip-injured">Injured</span>}
        {op.statuses.map((status) => (
          <span key={status} className="chip chip-status" title={statusDescription(status)}>
            {statusLabel(status)}
          </span>
        ))}
      </div>

      <div className="op-stats">
        <div className="op-apl" title={`APL 余额 ${op.aplRemaining} / 生效 ${op.aplEffective}`}>
          <span className="op-stat-label">APL</span>
          <span className="apl-dots" aria-hidden="true">
            {Array.from({ length: totalDots }, (_, i) => (
              <span key={i} className={`apl-dot${i < op.aplRemaining ? " is-filled" : ""}`} />
            ))}
          </span>
          <span className="apl-text">
            剩 {op.aplRemaining}/{op.aplEffective}
            {op.aplEffective !== op.aplBase ? `（基础 ${op.aplBase}）` : ""}
          </span>
        </div>
        <div className="op-wounds" title={`当前伤口 ${op.woundsCurrent} / ${op.woundsMax}`}>
          <span className="op-stat-label">伤口</span>
          <span className="wound-bar" aria-hidden="true">
            <span className="wound-fill" style={{ width: `${woundsPct}%` }} />
          </span>
          <span className="wound-text">
            {op.woundsCurrent}/{op.woundsMax}
          </span>
        </div>
      </div>

      {op.deployed && op.alive && (
        <div
          className="op-weapons"
          title={`${ranged.map((w) => w.name).join("、") || "无"} / ${melee.map((w) => w.name).join("、") || "无"}`}
        >
          <span>远程：{ranged.map((w) => w.name).join("、") || "无"}</span>
          <span>近战：{melee.map((w) => w.name).join("、") || "无"}</span>
        </div>
      )}

      {op.hasOrderAction && state.activeOperativeId === null && state.phase === "turning_point" && (
        <div className="op-actions">
          <button
            type="button"
            className="btn btn-engage"
            disabled={!engage}
            onClick={(e) => {
              e.stopPropagation();
              if (engage) onActivate(engage);
            }}
          >
            Engage 激活
          </button>
          <button
            type="button"
            className="btn btn-conceal"
            disabled={!conceal}
            onClick={(e) => {
              e.stopPropagation();
              if (conceal) onActivate(conceal);
            }}
          >
            Conceal 激活
          </button>
        </div>
      )}
      {isDeployTarget && (
        <p className="op-deploy-hint">拖到棋盘或选中后在棋盘上点击落位（部署即 Conceal）</p>
      )}
    </article>
  );
}

export function OperativePanel({ view }: { view: GameView }) {
  const dispatch = useGameStore((s) => s.dispatch);
  const state = view.session.state;
  return (
    <aside className="panel operatives-panel" aria-label="干员列表">
      <div className="panel-head">
        <h3>干员</h3>
        <span className="panel-hint">APL / 状态 / Order / 伤口</span>
      </div>
      {state.teams.map((team) => {
        const ops = view.operatives.filter((o) => o.team === team);
        const teamLabel = ops[0]?.teamLabel ?? team;
        return (
          <div key={team} className="op-group">
            <h4 className={`op-group-title team-${team}`}>
              <span className="team-dot" style={{ background: ops[0]?.color }} aria-hidden="true" />
              {teamLabel}
              {state.activeTeam === team ? <span className="chip chip-active">行动方</span> : null}
            </h4>
            <div className="op-list">
              {ops.map((op) => {
                const canDrag =
                  state.phase === "deploy" &&
                  op.team === state.activeTeam &&
                  !op.deployed &&
                  op.alive &&
                  Object.keys(state.dropZones).length > 0;
                return (
                  <OperativeCard
                    key={op.id}
                    op={op}
                    view={view}
                    canDrag={canDrag}
                    onActivate={(action) => dispatch(action)}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </aside>
  );
}
