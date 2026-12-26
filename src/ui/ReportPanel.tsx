"use client";

import { useMemo, useState } from "react";
import { replayLength, replayStepLabel, type BattleReport } from "./engineBridge";
import { useGameStore } from "./gameStore";
import { operativeZh, zhDeep, zhText } from "./zhTerms";
import {
  massifBallistusEdgeText,
  missionActionLabel,
  missionTpRuleSchedule,
  missionVpRuleText,
  operativeLabel,
  teamLabel,
} from "./viewModel";

/**
 * 复盘面板（M9 打磨 Stage 19）：战报、逐步回放查看与快照导出/导入。
 *
 * 只做展示与调用 controller 的只读查询 / 快照入口，不做任何规则判定：
 * - 战报来自 `engineBridge.reportForSession`（有 initial 时重放统计存活与伤害，§22）；
 * - 回放查看是只读重放到第 N 步（不改对局状态）；
 * - 快照导出/导入走 `engineBridge` 的确定性 JSON（无自动写文件、无网络）。
 */

function perTeam(record: Record<string, number>, teams: string[]): string {
  return teams.map((t) => `${zhText(teamLabel(t))} ${record[t] ?? 0}`).join(" · ");
}

function ReportBody({ report, elimination = false }: { report: BattleReport; elimination?: boolean }) {
  const teams = report.teams;
  const mission = report.mission;
  const massifText = mission
    ? massifBallistusEdgeText(mission.randomMassifBallistusEdge, mission.massifBallistusEdge)
    : null;
  const tpSchedule = mission
    ? missionTpRuleSchedule({
        moveStatModifiers: mission.moveStatModifiers,
        dashStumble: mission.dashStumble,
        readyStepEffects: mission.readyStepEffects,
      })
    : [];
  return (
    <div className="report-body" data-testid="report-body">
      <div className="report-row" data-testid="report-summary">
        <span className="report-key">终局</span>
        <span>
          {report.result
            ? elimination
              ? report.result.outcome === "win"
                ? `全灭决胜：${zhText(teamLabel(report.result.winner))} 获胜（${report.result.basis} v${report.result.eliminationRuleVersion ?? 1}）`
                : `同时全灭 · 平局（${report.result.basis} v${report.result.eliminationRuleVersion ?? 1}）`
              : report.result.outcome === "win"
                ? `${zhText(teamLabel(report.result.winner))} 获胜（${report.result.basis}）`
                : `平局（${report.result.basis}）`
            : `未终局（${report.phase}${report.tp > 0 ? ` · TP${report.tp}` : ""}）`}
          {" · "}回放步数 {report.steps ?? "—"} · 存活来源 {report.survivalSource}
        </span>
      </div>
      <div className="report-row" data-testid="report-vp-cp">
        <span className="report-key">{elimination ? "CP（VP 不参与胜负）" : "VP / CP"}</span>
        <span>
          {elimination ? "" : `VP ${perTeam(report.vp, teams)} ｜ `}CP 结余 {perTeam(report.cpTotals.closing, teams)}
          {" ｜ "}累计获得 {perTeam(report.cpTotals.gained, teams)} · 累计花费{" "}
          {perTeam(report.cpTotals.spent, teams)}
        </span>
      </div>
      <div className="report-row" data-testid="report-damage">
        <span className="report-key">伤害</span>
        <span>
          {report.damageSource === "replay"
            ? `输出 ${perTeam(report.damageOutput, teams)} ｜ 承伤 ${perTeam(report.damageTaken, teams)} ｜ 友军误伤 ${perTeam(report.friendlyFire, teams)} ｜ Hot 自伤 ${perTeam(report.selfDamage, teams)}`
            : "不可用（无回放日志，不臆造）"}
        </span>
      </div>
      {mission && !elimination && (
        <div className="report-row" data-testid="report-mission">
          <span className="report-key">任务</span>
          <span>
            VP 自 TP{mission.vpFromTp} 起结算
            {mission.vpRules.length > 0
              ? `：${mission.vpRules.map((rule) => `${missionVpRuleText(rule)}（${rule.id}）`).join(" ｜ ")}`
              : "：无 VP 条件"}
            {" ｜ "}VP 流水 {mission.vpLedger.length} 条
            {massifText ? ` ｜ ${massifText}` : ""}
            {mission.missionActions.length > 0
              ? ` ｜ 任务动作：${mission.missionActions.map((action) => missionActionLabel(action.id)).join("、")}`
              : ""}
            {` ｜ 传输中 objective：${mission.transmittingObjectives.length > 0 ? mission.transmittingObjectives.join("、") : "无"}`}
            {` ｜ Shockwave token：${
              mission.shockwaveOperatives.length > 0
                ? mission.shockwaveOperatives.map((id) => operativeZh(id)).join("、")
                : "无"
            }`}
            {tpSchedule.length > 0
              ? ` ｜ TP 规则：${tpSchedule
                  .map((row) => `TP${row.tp} ${row.lines.join("；")}`)
                  .join(" ｜ ")}`
              : ""}
          </span>
        </div>
      )}
      {!elimination && <div className="report-row" data-testid="report-objectives">
        <span className="report-key">Objective</span>
        <span>
          {report.objectives.length === 0
            ? mission
              ? "无（本任务没有 objective）"
              : "无（开放对战不结算任务控制）"
            : report.objectives
                .map((o) =>
                  mission
                    ? `${o.id}:${perTeam(o.controlledTps, teams)}（${
                        o.controller ? `${zhText(teamLabel(o.controller))} 控制` : "未被控制"
                      }${o.transmitting ? " · 传输中" : ""}）`
                    : `${o.id}:${perTeam(o.controlledTps, teams)}`,
                )
                .join(" ｜ ")}
          {" · "}合计 {perTeam(report.objectiveControlTotals, teams)}
        </span>
      </div>}
      <div className="report-row" data-testid="report-operatives">
        <span className="report-key">干员</span>
        <span>
          {report.operatives
            .map(
              (o) =>
                `${operativeZh(o.id)}（${zhText(teamLabel(o.team))}）存活 ${o.survivedTps} TP${o.alive ? "" : " · 已失能"}`,
            )
            .join(" ｜ ")}
        </span>
      </div>
      <div className="report-row" data-testid="report-cp-curve">
        <span className="report-key">CP 曲线</span>
        <span>
          {report.cpCurve
            .map(
              (p) =>
                `TP${p.tp} +${p.gained[teams[0] ?? "alpha"] ?? 0}/${p.gained[teams[1] ?? "beta"] ?? 0} −${p.spent[teams[0] ?? "alpha"] ?? 0}/${p.spent[teams[1] ?? "beta"] ?? 0}`,
            )
            .join(" ｜ ")}
        </span>
      </div>
      {report.casualties.length > 0 && (
        <div className="report-row" data-testid="report-casualties">
          <span className="report-key">失能</span>
          <span>
            {report.casualties
              .map((c) => `${operativeZh(c.id)}（${c.team ? zhText(teamLabel(c.team)) : "未知阵营"}）`)
              .join(" ｜ ")}
          </span>
        </div>
      )}
    </div>
  );
}

export function ReportPanel() {
  const session = useGameStore((s) => s.session);
  const reportPanel = useGameStore((s) => s.report);
  const toggleReportPanel = useGameStore((s) => s.toggleReportPanel);
  const refreshReport = useGameStore((s) => s.refreshReport);
  const seekReplay = useGameStore((s) => s.seekReplay);
  const replayStepBy = useGameStore((s) => s.replayStepBy);
  const resumeFromReplay = useGameStore((s) => s.resumeFromReplay);
  const exportSnapshotText = useGameStore((s) => s.exportSnapshotText);
  const importSnapshotText = useGameStore((s) => s.importSnapshotText);
  const [snapshotDraft, setSnapshotDraft] = useState("");

  const total = replayLength(session);
  const elimination = session.state.eliminationRules !== undefined;
  const currentIndex = reportPanel.replayFrame?.index ?? reportPanel.replayIndex ?? 0;
  const frame = reportPanel.replayFrame;
  const stepLabels = useMemo(() => {
    if (!reportPanel.open) return [];
    const out: string[] = [];
    for (let i = 0; i < total; i++) out.push(replayStepLabel(session, i) ?? `#${i}`);
    return out;
  }, [reportPanel.open, session, total]);

  return (
    <section className="panel report-panel" aria-label="战报与回放" data-testid="report-panel">
      <div className="panel-head">
        <h3>战报 · 回放 · 快照</h3>
        <button
          type="button"
          className="btn btn-small"
          data-testid="report-toggle"
          onClick={() => toggleReportPanel()}
        >
          {reportPanel.open ? "收起" : "展开"}
        </button>
      </div>

      {!reportPanel.open ? (
        <p className="empty-hint">
          展开后可查看战报（CP 曲线、伤害输出、存活回合）、逐步回放与快照导出/导入。
        </p>
      ) : (
        <>
          <div className="report-actions">
            <button
              type="button"
              className="btn btn-small"
              data-testid="report-refresh"
              onClick={() => refreshReport()}
            >
              刷新战报（按回放重放统计）
            </button>
            <span className="panel-hint">回放 {total} 步</span>
          </div>

          {reportPanel.report ? (
            <>
              {reportPanel.report.error && (
                <div className="banner banner-error" data-testid="report-error">
                  {reportPanel.report.error}
                </div>
              )}
              <ReportBody report={zhDeep(reportPanel.report.report)} elimination={elimination} />
            </>
          ) : (
            <p className="empty-hint" data-testid="report-empty">
              尚未刷新战报：点击「刷新战报」。
            </p>
          )}

          <div className="replay-controls" data-testid="replay-controls">
            <div className="replay-row">
              <strong>回放查看</strong>
              <button
                type="button"
                className="btn btn-small"
                data-testid="replay-first"
                onClick={() => seekReplay(0)}
              >
                ⏮ 初始
              </button>
              <button
                type="button"
                className="btn btn-small"
                data-testid="replay-prev"
                onClick={() => replayStepBy(-1)}
              >
                ◀ 上一步
              </button>
              <button
                type="button"
                className="btn btn-small"
                data-testid="replay-next"
                onClick={() => replayStepBy(1)}
              >
                下一步 ▶
              </button>
              <button
                type="button"
                className="btn btn-small"
                data-testid="replay-last"
                onClick={() => seekReplay(total)}
              >
                末尾 ⏭
              </button>
              <span className="panel-hint" data-testid="replay-position">
                {currentIndex} / {total}
              </span>
            </div>
            {frame ? (
              <div className="replay-frame" data-testid="replay-frame">
                <span>
                  第 {frame.index} 步后：{frame.phase}
                  {frame.tp > 0 ? ` · TP${frame.tp}` : ""}
                  {frame.subPhase ? ` · ${frame.subPhase}` : ""}
                  {frame.activeTeam ? ` · 行动方 ${zhText(teamLabel(frame.activeTeam))}` : ""}
                  {frame.activeOperativeId ? ` · 激活 ${operativeZh(frame.activeOperativeId)}` : ""}
                </span>
                <span className="replay-survivors">
                  在场：
                  {frame.operatives
                    .filter((o) => o.deployed && o.woundsCurrent > 0)
                    .map((o) => `${operativeZh(o.id)}=${o.woundsCurrent}`)
                    .join("、") || "无"}
                  {frame.casualties.length > 0
                    ? ` ｜ 失能：${frame.casualties.map((id) => operativeZh(id)).join("、")}`
                    : ""}
                </span>
              </div>
            ) : (
              <p className="empty-hint" data-testid="replay-empty">
                点击上一步/下一步查看该步后的局面摘要（只读重放，不改对局状态）。
              </p>
            )}
            {frame && stepLabels[frame.index] && (
              <div className="replay-next-step" data-testid="replay-next-step">
                下一步为：{zhText(stepLabels[frame.index])}
              </div>
            )}
            <div className="replay-row replay-resume-row">
              <button
                type="button"
                className="btn btn-small"
                data-testid="replay-resume"
                disabled={frame === null}
                onClick={() => {
                  if (frame) resumeFromReplay(frame.index);
                }}
              >
                从这里继续对局（丢弃后续 {total - currentIndex} 步）
              </button>
              <span className="panel-hint">
                以第 {currentIndex} 步后的局面为起点继续；后续步骤会被截断（引擎纯函数 ⇒ 可复现）。
              </span>
            </div>
          </div>

          <div className="snapshot-controls" data-testid="snapshot-controls">
            <div className="snapshot-row">
              <strong>快照</strong>
              <button
                type="button"
                className="btn btn-small"
                data-testid="snapshot-export"
                onClick={() => exportSnapshotText()}
              >
                导出快照 JSON
              </button>
            </div>
            {reportPanel.snapshotNote && (
              <p className="panel-hint" data-testid="snapshot-note">
                {reportPanel.snapshotNote}
              </p>
            )}
            {reportPanel.snapshotText && (
              <textarea
                className="snapshot-text"
                data-testid="snapshot-output"
                readOnly
                value={reportPanel.snapshotText}
                rows={3}
              />
            )}
            <div className="snapshot-row">
              <textarea
                className="snapshot-text"
                data-testid="snapshot-input"
                placeholder="粘贴快照 JSON 后点击导入（N6：跨版本拒绝）"
                value={snapshotDraft}
                rows={2}
                spellCheck={false}
                onChange={(e) => setSnapshotDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-small"
                data-testid="snapshot-import"
                onClick={() => importSnapshotText(snapshotDraft)}
              >
                导入快照
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}