"use client";

import type { MissionViewVM } from "./viewModel";

/**
 * 任务规则与状态面板（M9 Stage 33，§38）。
 *
 * 只消费 `viewModel.buildMissionView` 派生的只读 VM，不自行计算规则判定或数值：
 * - objective 控制（controller / controlledTps / transmitting）；
 * - 任务 VP 条件与结算起始 TP；
 * - 当前 TP 规则与各 TP 规则一览（Move 修正 / Dash 失误 / Ready step 伤害与 Shockwave token）；
 * - 随机 Massif Ballistus 边；
 * - Shockwave token 持有者与任务动作（如 INITIATE TRANSMISSION）。
 *
 * `mission === null`（开放对战或带旧任务包无 rules）时不渲染面板。
 */
export function MissionPanel({ mission }: { mission: MissionViewVM | null }) {
  if (!mission) return null;
  return (
    <section
      className="panel mission-panel"
      aria-label="任务规则与状态"
      data-testid="mission-panel"
    >
      <div className="panel-head">
        <h3>任务规则与状态</h3>
        <span className="panel-hint">
          {mission.currentTp > 0 ? `missionRules · TP${mission.currentTp}` : "missionRules"}
        </span>
      </div>
      <div className="mission-body">
        <div className="mission-row" data-testid="mission-vp">
          <span className="mission-key">任务 VP</span>
          <div>
            <div>{mission.vpFromTpText}</div>
            <div>{mission.scoringStatusText}</div>
            {mission.vpRules.length > 0 && (
              <ul className="mission-list" data-testid="mission-vp-rules">
                {mission.vpRules.map((rule) => (
                  <li key={rule.id} data-testid={`mission-vp-rule-${rule.id}`}>
                    {rule.text}（{rule.id}）
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="mission-row" data-testid="mission-objectives">
          <span className="mission-key">Objective</span>
          <div>
            {mission.objectives.length === 0 ? (
              <span>本任务没有 objective</span>
            ) : (
              <ul className="mission-list">
                {mission.objectives.map((objective) => (
                  <li
                    key={objective.id}
                    data-testid={`mission-objective-${objective.id}`}
                    data-transmitting={objective.transmitting ? "true" : "false"}
                  >
                    目标 {objective.id} · {objective.kindLabel} · {objective.controllerLabel}
                    {objective.transmitting ? " · 传输中 transmitting" : ""}
                    {" · 累计控制 "}
                    {objective.controlledTpsText}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {mission.massifEdge && (
          <div className="mission-row" data-testid="mission-massif-edge">
            <span className="mission-key">随机边</span>
            <span>{mission.massifEdge.text}</span>
          </div>
        )}

        {mission.currentTpLines.length > 0 && (
          <div className="mission-row" data-testid="mission-current-tp">
            <span className="mission-key">TP{mission.currentTp} 规则</span>
            <ul className="mission-list">
              {mission.currentTpLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        {mission.tpSchedule.length > 0 && (
          <details className="mission-schedule" data-testid="mission-tp-schedule">
            <summary>各 TP 规则一览</summary>
            <ul className="mission-list">
              {mission.tpSchedule.map((row) => (
                <li key={row.tp}>
                  TP{row.tp}：{row.lines.join("；")}
                </li>
              ))}
            </ul>
          </details>
        )}

        {(mission.shockwaveTokenRequired || mission.shockwaveOperatives.length > 0) && (
          <div className="mission-row" data-testid="mission-shockwave">
            <span className="mission-key">Shockwave</span>
            <div>
              {mission.shockwaveOperatives.length > 0 ? (
                <div>
                  Shockwave token 持有者：
                  {mission.shockwaveOperatives
                    .map((op) => `${op.label}（${op.teamLabel}）`)
                    .join("、")}
                </div>
              ) : (
                <div>当前没有干员持有 Shockwave token</div>
              )}
              {mission.shockwaveTokenRequired && (
                <div className="mission-hint">本任务含 Shockwave token 规则（生效条件见各 TP 规则）</div>
              )}
            </div>
          </div>
        )}

        {mission.actions.length > 0 && (
          <div className="mission-row" data-testid="mission-actions">
            <span className="mission-key">任务动作</span>
            <ul className="mission-list">
              {mission.actions.map((action) => (
                <li key={action.id} data-testid={`mission-action-${action.id}`}>
                  <strong>{action.label}</strong>（{action.costText}）
                  {action.constraints.length > 0
                    ? ` · 限制：${action.constraints.join("；")}`
                    : ""}
                  {" · 效果："}
                  {action.effectText}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
