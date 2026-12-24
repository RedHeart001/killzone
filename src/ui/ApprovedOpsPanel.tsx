"use client";

import { useState } from "react";
import type { GameView } from "./viewModel";
import { operativeLabel, teamLabel } from "./viewModel";
import { CRIT_OPS, TAC_OPS, approvedOpsTitle, killThresholdsFor, type ApprovedOpsState } from "./engineBridge";
import { useGameStore } from "./gameStore";

/** 只显示已公开的机密信息；终局公开前不把隐藏选择当作可读状态。 */
function objectiveName(id: string): string {
  if (id === "ao-alpha") return "Alpha 主场";
  if (id === "ao-beta") return "Beta 主场";
  if (id === "ao-centre") return "中央";
  return id;
}

function flowGuide(ao: ApprovedOpsState, state: GameView["session"]["state"]): string {
  const active = state.activeTeam ? teamLabel(state.activeTeam) : "—";
  switch (ao.flow) {
    case "setup_tac": return "开局：双方秘密选择 Tac Op。公开前面板只显示「已选/未选」。";
    case "setup_roll": return "开局：掷 2D6 决定部署选边先手（平点重掷）。";
    case "setup_decide": return "部署选边胜者决定由哪一方选择部署区边；对手得其开局 Re-roll 卡。";
    case "setup_drop_zone": return "部署选边胜者选择自己的一条部署区边，对边自动归对手。";
    case "deploy": return `部署阶段：${active} 在所选边内部署全部干员（Conceal）。`;
    case "initiative_roll": return `TP${state.tp}：掷 2D6 先手骰。平点也可用卡修正；最终平点归上一 TP 非先手方。`;
    case "initiative_cards": return `${active} 的手牌回应窗口：使用一张卡，或 Pass；连续两次 Pass 结束。Re-roll 重掷两骰并清除自己已有数值修正。`;
    case "initiative_decide": return `先手骰胜者 ${teamLabel(ao.initiativeWinner)} 决定本 TP 先手；TP1 胜者与败者均获得策略 CP。`;
    case "primary": return "TP1：双方暗选 Primary（Crit / Kill / Tac），终局才公开并结算奖励。";
    case "sequence": return "Sequence Code：按 Alpha 主场 → Beta 主场 → 中央的顺序，为受控目标分配本 TP 尚未使用的 1–6 号代码。";
    case "gambit": return `策略诡计：${active} 可使用一次 Tac Op 战略诡计，或 Pass；双方连续 Pass 后进入火拼阶段。`;
    case "gambit_respond": return "对手从候选干员中选择 2 名（不足 2 名时全选），完成后进入火拼阶段。";
    case "firefight": return state.activeOperativeId ? `火拼阶段：${operativeLabel(state.activeOperativeId)} 可用 AP 激活或执行任务动作。` : "火拼阶段：选择一名 ready 干员激活。";
    default: return "按合法动作继续。";
  }
}

function markerText(ao: ApprovedOpsState, objectiveId: string, state: GameView["session"]["state"]): string {
  const m = ao.objectives[objectiveId];
  if (!m) return "—";
  const parts: string[] = [];
  if (m.securedBy) parts.push(`Secure：${teamLabel(m.securedBy)}`);
  if (m.lootedTp === state.tp) parts.push(`Loot：TP${m.lootedTp}`);
  if (m.transmittingBy) parts.push(`Transmission：${teamLabel(m.transmittingBy)}`);
  if (m.alignedBy) parts.push(`Data-Spirit：${teamLabel(m.alignedBy)}`);
  if (m.consecratedBy) parts.push(`Sacred：${teamLabel(m.consecratedBy)}`);
  if (m.activatedBy) parts.push(`Signal：${teamLabel(m.activatedBy)}`);
  if (m.taintedBy) parts.push(`Favoured：${teamLabel(m.taintedBy)} 已污化`);
  if (m.sequenceCode !== null && m.sequenceCode !== undefined) parts.push(`Sequence ${m.sequenceCode}`);
  for (const team of state.teams) {
    if (ao.unlockTokenAt[team] === objectiveId) parts.push(`${teamLabel(team)} Unlock token`);
    const key = ao.keyMarkers[team];
  }
  return parts.length > 0 ? parts.join(" · ") : "无标记";
}

export function ApprovedOpsPanel({ view }: { view: GameView }) {
  const startApprovedOps = useGameStore((s) => s.startApprovedOps);
  const dispatch = useGameStore((s) => s.dispatch);
  const [seed, setSeed] = useState("ao-demo");
  const [critOpId, setCritOpId] = useState("OP-CRIT-2026-01");
  const [alphaTacOpId, setAlphaTacOpId] = useState("OP-TAC-2026-SECURITY-01");
  const [betaTacOpId, setBetaTacOpId] = useState("OP-TAC-2026-SEEKANDDESTROY-01");
  const state = view.session.state;
  const ao = state.mode === "approved_ops" ? state.approvedOps : undefined;
  if (!ao) {
    const tacOptions = TAC_OPS.filter((op) => op.implemented);
    return (
      <section className="panel approved-ops-panel" aria-label="Approved Ops 2026 合成试验场" data-testid="approved-ops-start">
        <div className="panel-head">
          <h3>Approved Ops 2026 · 合成试验场</h3>
          <span className="ao-badge">合成地图 · 二手规则参考 · 非官方认证</span>
        </div>
        <p className="ao-hint">
          在 30″ × 22″ 的合成棋盘上运行 AO2026 规则内核。当前可选两套合法合成的 Legionaries 军表；未实现的地形几何、地图坐标及未实现 Tac Op 不参与本局。
        </p>
        <form
          className="ao-start-form"
          onSubmit={(e) => {
            e.preventDefault();
            startApprovedOps({ seed, critOpId, alphaTacOpId, betaTacOpId });
          }}
        >
          <label>种子 <input aria-label="合成对局种子" value={seed} onChange={(e) => setSeed(e.target.value)} /></label>
          <label>Crit Op
            <select aria-label="选择 Crit Op" value={critOpId} onChange={(e) => setCritOpId(e.target.value)}>
              {CRIT_OPS.map((op) => <option key={op.id} value={op.id}>{op.title}</option>)}
            </select>
          </label>
          <label>Alpha Tac Op
            <select aria-label="选择 Alpha Tac Op" value={alphaTacOpId} onChange={(e) => setAlphaTacOpId(e.target.value)}>
              {tacOptions.map((op) => <option key={op.id} value={op.id}>{op.title} · {op.archetype}</option>)}
            </select>
          </label>
          <label>Beta Tac Op
            <select aria-label="选择 Beta Tac Op" value={betaTacOpId} onChange={(e) => setBetaTacOpId(e.target.value)}>
              {tacOptions.map((op) => <option key={op.id} value={op.id}>{op.title} · {op.archetype}</option>)}
            </select>
          </label>
          <button type="submit" className="ao-primary-button">开始 AO 合成对局</button>
        </form>
      </section>
    );
  }
  const crit = CRIT_OPS.find((op) => op.id === ao.critOpId);
  const aoOptions = view.actionBar.sections.find((s) => s.id === "approved_ops")?.options ?? [];
  return (
    <section className="panel approved-ops-panel" aria-label="Approved Ops 对局状态" data-testid="approved-ops-panel" data-flow={ao.flow}>
      <div className="panel-head">
        <h3>Approved Ops 2026 · 合成试验场</h3>
        <span className="ao-badge">合成地图 · 非官方 · 二手参考</span>
      </div>
      <div className="ao-summary">
        <span>规则版本 {ao.version === 1 ? "AO2026-secondary-v1" : ao.version}</span>
        <span>TP {state.tp} / 4</span>
        <span>流程 <code>{ao.flow}</code></span>
        <span>种子 <code>{view.session.seed}</code></span>
      </div>
      <p className="ao-guide" data-testid="ao-flow-guide"><strong>下一步：</strong>{flowGuide(ao, state)}</p>
      <div className="ao-crit-line">
        <strong>Crit Op：{crit?.title ?? ao.critOpId}</strong>（{ao.critOpId}）
        <p>{crit?.summary}</p>
      </div>
      <div className="ao-grid">
        {state.teams.map((team) => {
          const t = ao.teams[team];
          const enemy = state.teams.find((x) => x !== team);
          const thresholds = enemy ? killThresholdsFor(ao.startingEnemyCounts[team] ?? 0) : null;
          const primaryText = t.primary === null ? "未选择" : ao.primaryRevealed ? ({ crit: "Crit Op", kill: "Kill Op", tac: "Tac Op" } as const)[t.primary] : "已秘密选择";
          const tacText = t.tacRevealed ? approvedOpsTitle(t.tacOpId) : t.tacOpId ? "已选（保密，揭示前不显示卡名）" : "未选择";
          return (
            <div className="ao-team-card" key={team} data-testid={`ao-team-${team}`}>
              <div className="ao-team-head"><strong>{teamLabel(team)}</strong><span>总 VP <b>{state.vp[team] ?? 0}</b></span></div>
              <div className="ao-scores">
                <span>Crit {t.scores.crit}/6</span><span>Kill {t.scores.kill}/6</span><span>Tac {t.scores.tac}/6</span>
                <span>终局 Primary 奖励 +{t.primaryBonus}</span>
              </div>
              <div>Primary：{primaryText}</div>
              <div>Tac Op：{tacText}</div>
              <div>Kill Op：击倒 {t.kills} · grade {t.killGrade} / 5{thresholds ? `（阈值 ${thresholds.join(" / ")}）` : ""}</div>
              <div>Key 标记：{ao.keyMarkers[team]?.extracted ? (ao.keyMarkers[team]?.carrierId ? `由 ${operativeLabel(ao.keyMarkers[team].carrierId!)} 携带` : `已提取${ao.keyMarkers[team]?.position ? ` @ (${ao.keyMarkers[team].position!.x.toFixed(1)}″, ${ao.keyMarkers[team].position!.y.toFixed(1)}″)` : ""}`) : "未提取"}</div>
              {t.tacRevealed && <div className="ao-tac-detail">诡计已用 {t.usedGambits.length} · Seekers {t.seekers.length} · Targets {t.targets.length} · Trophies {t.trophyMarkers.length}/6</div>}
              {t.ritualSite && <div>Ritual：({t.ritualSite.x.toFixed(1)}″, {t.ritualSite.y.toFixed(1)}″)</div>}
            </div>
          );
        })}
      </div>
      <div className="ao-initiative" data-testid="ao-initiative">
        <strong>先手骰</strong><span> · 本 TP 先手：{state.initiative ? teamLabel(state.initiative) : "未定"}</span>
        {ao.initiativeWinner && <span> · 掷骰胜者：{teamLabel(ao.initiativeWinner)}</span>}
        <div className="ao-hands">
          {state.teams.map((team) => {
            const hand = ao.initiative?.hands?.[team] ?? [];
            const passed = ao.initiative?.passed?.[team];
            const raw = ao.initiative?.raw?.[team] ?? 0;
            const modifier = ao.initiative?.modifier?.[team] ?? 0;
            return (
              <span key={team}>
                {teamLabel(team)}：原始骰 {raw}{raw > 0 ? ` ${modifier >= 0 ? "+" : ""}${modifier} = ${raw + modifier}（不截断到 1–6）` : "（未掷）"}；手牌：{hand.length === 0 ? "无" : hand.map((c) => c.kind === "reroll" ? "Re-roll" : `${c.magnitude && c.magnitude > 0 ? "+" : ""}${c.magnitude}`).join("、")}{passed ? "（已 Pass）" : ""} · 
              </span>
            );
          })}
        </div>
      </div>
      <div className="ao-objectives">
        <strong>目标标记（合成）</strong>
        {state.objectives.map((o) => (
          <div key={o.id} className="ao-objective-row" data-testid={`ao-objective-${o.id}`}>
            <span><b>{objectiveName(o.id)}</b> · 控制 {teamLabel(o.controller)}</span>
            <span>{markerText(ao, o.id, state)}</span>
          </div>
        ))}
      </div>
      <details className="ao-ledger">
        <summary>VP 流水（{ao.ledger.length} 条，约 6 VP 上限外仅终局 Primary 奖励）</summary>
        {ao.ledger.length === 0 ? <p>尚无计分。</p> : (
          <ol>
            {ao.ledger.slice(-10).map((e) => (
              <li key={e.seq}>#{e.seq} TP{e.tp} {teamLabel(e.team)} {e.category} +{e.delta}{e.capped ? "（受轨道上限截断）" : ""} · {e.source}</li>
            ))}
          </ol>
        )}
      </details>
      {aoOptions.length > 0 && (
        <div className="ao-actions">
          <strong>当前合法 Approved Ops 动作（与右侧动作面板同步）</strong>
          <div className="ao-action-buttons">
            {aoOptions.map((o) => (
              <button key={o.key} type="button" onClick={() => dispatch(o.action)} data-testid="ao-quick-action">{o.label}{o.costText ? ` · ${o.costText}` : ""}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
