"use client";

import { useMemo } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { ActionPanel } from "./ActionPanel";
import { AiPanel } from "./AiPanel";
import { ApprovedOpsPanel } from "./ApprovedOpsPanel";
import { BoardCanvas } from "./BoardCanvas";
import { EventLog } from "./EventLog";
import type { RosterExportFormat, RosterSide } from "./gameController";
import { useGameStore } from "./gameStore";
import { MeasurePanel } from "./MeasurePanel";
import { MissionPanel } from "./MissionPanel";
import { OperativePanel } from "./OperativePanel";
import { ReportPanel } from "./ReportPanel";
import { PhaseBar, ScoreBar } from "./StatusBars";
import {
  buildGameView,
  buildRosterPickerVM,
  buildTeamPickerVM,
  type ActivationQueueVM,
  type GameView,
} from "./viewModel";

function ActivationQueue({ queue }: { queue: ActivationQueueVM }) {
  return (
    <section className="panel queue-panel" aria-label="激活序列" data-testid="activation-queue">
      <div className="panel-head">
        <h3>激活序列</h3>
        <span className="panel-hint">
          {queue.active ? `本 TP 剩余未激活 ${queue.totalReady} 枚` : "尚未进入火拼阶段"}
        </span>
      </div>
      {queue.active ? (
        <div className="queue-teams">
          {queue.teams.map((team) => (
            <div key={team.team} className="queue-team">
              <div className="queue-team-head">
                <span className="team-dot" style={{ background: team.color }} aria-hidden="true" />
                <strong>{team.label}</strong>
                <span className="queue-count">未激活 {team.ready.length}</span>
              </div>
              <div className="queue-chips">
                {team.ready.length === 0 ? (
                  <span className="queue-empty">没有 ready 干员</span>
                ) : (
                  team.ready.map((op) => (
                    <span
                      key={op.id}
                      className={`chip ${op.isActive ? "chip-active" : "chip-ready"}`}
                      title={op.isActive ? "当前激活中" : "Ready（尚未激活）"}
                    >
                      {op.isActive ? `▶ ${op.label}` : op.label}
                    </span>
                  ))
                )}
              </div>
              {team.expended.length > 0 && (
                <div className="queue-expended" title={team.expended.map((o) => o.label).join("、")}>
                  已激活 {team.expended.length}：{team.expended.map((o) => o.label).join("、")}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-hint">进入 Turning Point 的 Firefight 后，这里显示双方剩余未激活干员。</p>
      )}
    </section>
  );
}

export function GameShell() {
  const session = useGameStore((s) => s.session);
  const selectedOperativeId = useGameStore((s) => s.selectedOperativeId);
  const selectedTargetId = useGameStore((s) => s.selectedTargetId);
  const activeTool = useGameStore((s) => s.activeTool);
  const moveMode = useGameStore((s) => s.moveMode);
  const measureResult = useGameStore((s) => s.measureResult);
  const deployPreview = useGameStore((s) => s.deployPreview);
  const movePreview = useGameStore((s) => s.movePreview);
  const error = useGameStore((s) => s.error);
  const notice = useGameStore((s) => s.notice);
  const seedDraft = useGameStore((s) => s.seedDraft);
  const log = useGameStore((s) => s.log);
  const reset = useGameStore((s) => s.reset);
  const updateSeedDraft = useGameStore((s) => s.updateSeedDraft);
  const dismiss = useGameStore((s) => s.dismiss);
  const alphaTeam = useGameStore((s) => s.alphaTeam);
  const betaTeam = useGameStore((s) => s.betaTeam);
  const alphaChapterTactics = useGameStore((s) => s.alphaChapterTactics);
  const betaChapterTactics = useGameStore((s) => s.betaChapterTactics);
  const setGameTeams = useGameStore((s) => s.setGameTeams);
  const setChapterTactic = useGameStore((s) => s.setChapterTactic);
  const alphaEquipment = useGameStore((s) => s.alphaEquipment);
  const betaEquipment = useGameStore((s) => s.betaEquipment);
  const toggleEquipment = useGameStore((s) => s.toggleEquipment);
  const alphaVeteranTactic = useGameStore((s) => s.alphaVeteranTactic);
  const betaVeteranTactic = useGameStore((s) => s.betaVeteranTactic);
  const setVeteranTactic = useGameStore((s) => s.setVeteranTactic);
  const alphaCustomRoster = useGameStore((s) => s.alphaCustomRoster);
  const betaCustomRoster = useGameStore((s) => s.betaCustomRoster);
  const importRosterFile = useGameStore((s) => s.importRosterFile);
  const clearCustomRoster = useGameStore((s) => s.clearCustomRoster);
  const exportRoster = useGameStore((s) => s.exportRoster);
  const teamPicker = useMemo(
    () =>
      buildTeamPickerVM(
        session.state,
        alphaTeam,
        betaTeam,
        alphaChapterTactics,
        betaChapterTactics,
        alphaEquipment,
        betaEquipment,
        alphaVeteranTactic,
        betaVeteranTactic,
      ),
    [
      session.state,
      alphaTeam,
      betaTeam,
      alphaChapterTactics,
      betaChapterTactics,
      alphaEquipment,
      betaEquipment,
      alphaVeteranTactic,
      betaVeteranTactic,
    ],
  );
  const rosterPicker = useMemo(
    () => buildRosterPickerVM(session, alphaCustomRoster, betaCustomRoster),
    [session, alphaCustomRoster, betaCustomRoster],
  );

  // 预览/测距是高频临时状态：基础视图只在引擎状态或选择变化时重算（合法动作枚举较重）。
  const baseView = useMemo(
    () =>
      buildGameView({
        session,
        selectedOperativeId,
        selectedTargetId,
        activeTool,
        moveMode,
        measureResult: null,
        deployPreview: null,
        movePreview: null,
      }),
    [session, selectedOperativeId, selectedTargetId, activeTool, moveMode],
  );
  const view: GameView = useMemo(
    () => ({
      ...baseView,
      measure: measureResult,
      deployPreview,
      movePreview,
    }),
    [baseView, measureResult, deployPreview, movePreview],
  );

  const onNewGame = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    reset();
  };

  const onRosterFileChange = (side: RosterSide, e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    void importRosterFile(side, file);
    input.value = "";
  };

  const onExportRoster = (side: RosterSide, format: RosterExportFormat) => {
    const file = exportRoster(side, format);
    if (!file || typeof URL.createObjectURL !== "function") return;
    let blob: Blob;
    if (file.text !== null) {
      blob = new Blob([file.text], { type: `${file.mime};charset=utf-8` });
    } else {
      const bytes = file.bytes ?? new Uint8Array();
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      blob = new Blob([buffer], { type: file.mime });
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <h1>KillZone Local</h1>
          <p>
            Kill Team 第 3 版 · 纯本地数字对战台 · 固定版本 <code>{session.params.edition}</code>
          </p>
        </div>
        <div className="header-actions">
          <a className="btn btn-small" href="/knowledge" data-testid="knowledge-link">
            知识库校验台 →
          </a>
          <a className="btn btn-small" href="/llm" data-testid="llm-link">
            LLM 设置 →
          </a>
          <form className="new-game-form" onSubmit={onNewGame}>
            <label htmlFor="seed-input">种子（同种子同动作序列可复现 · N2）</label>
            <div className="new-game-row">
              <input
                id="seed-input"
                data-testid="seed-input"
                type="text"
                value={seedDraft}
                spellCheck={false}
                onChange={(e) => updateSeedDraft(e.target.value)}
                placeholder="输入随机种子"
              />
              <button type="submit" className="btn btn-primary" data-testid="new-game-btn">
                新开一局
              </button>
            </div>
            <div className="new-game-row team-picker-row">
              <label htmlFor="alpha-team-select">Alpha 队伍</label>
              <select
                id="alpha-team-select"
                data-testid="alpha-team-select"
                value={teamPicker.alphaTeam}
                onChange={(e) => setGameTeams(e.target.value, teamPicker.betaTeam)}
              >
                {teamPicker.teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.label}
                  </option>
                ))}
              </select>
              <label htmlFor="beta-team-select">Beta 队伍</label>
              <select
                id="beta-team-select"
                data-testid="beta-team-select"
                value={teamPicker.betaTeam}
                onChange={(e) => setGameTeams(teamPicker.alphaTeam, e.target.value)}
              >
                {teamPicker.teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.label}
                  </option>
                ))}
              </select>
            </div>
            {(teamPicker.chapterTactics.alpha.enabled || teamPicker.chapterTactics.beta.enabled) && (
              <div className="new-game-row team-picker-row">
                {teamPicker.chapterTactics.alpha.enabled ? (
                  <>
                    <label htmlFor="alpha-primary-tactic">Alpha 主 Chapter Tactic</label>
                    <select
                      id="alpha-primary-tactic"
                      data-testid="alpha-primary-tactic"
                      value={teamPicker.chapterTactics.alpha.primary}
                      onChange={(e) => setChapterTactic("alpha", "primary", e.target.value)}
                    >
                      <option value="">（未选）</option>
                      {teamPicker.chapterTactics.options.map((tactic) => (
                        <option key={tactic.id} value={tactic.id}>
                          {tactic.label}
                        </option>
                      ))}
                    </select>
                    <label htmlFor="alpha-secondary-tactic">Alpha 副 Chapter Tactic</label>
                    <select
                      id="alpha-secondary-tactic"
                      data-testid="alpha-secondary-tactic"
                      value={teamPicker.chapterTactics.alpha.secondary}
                      onChange={(e) => setChapterTactic("alpha", "secondary", e.target.value)}
                    >
                      <option value="">（未选）</option>
                      {teamPicker.chapterTactics.options.map((tactic) => (
                        <option key={tactic.id} value={tactic.id}>
                          {tactic.label}
                        </option>
                      ))}
                    </select>
                  </>
                ) : null}
                {teamPicker.chapterTactics.beta.enabled ? (
                  <>
                    <label htmlFor="beta-primary-tactic">Beta 主 Chapter Tactic</label>
                    <select
                      id="beta-primary-tactic"
                      data-testid="beta-primary-tactic"
                      value={teamPicker.chapterTactics.beta.primary}
                      onChange={(e) => setChapterTactic("beta", "primary", e.target.value)}
                    >
                      <option value="">（未选）</option>
                      {teamPicker.chapterTactics.options.map((tactic) => (
                        <option key={tactic.id} value={tactic.id}>
                          {tactic.label}
                        </option>
                      ))}
                    </select>
                    <label htmlFor="beta-secondary-tactic">Beta 副 Chapter Tactic</label>
                    <select
                      id="beta-secondary-tactic"
                      data-testid="beta-secondary-tactic"
                      value={teamPicker.chapterTactics.beta.secondary}
                      onChange={(e) => setChapterTactic("beta", "secondary", e.target.value)}
                    >
                      <option value="">（未选）</option>
                      {teamPicker.chapterTactics.options.map((tactic) => (
                        <option key={tactic.id} value={tactic.id}>
                          {tactic.label}
                        </option>
                      ))}
                    </select>
                  </>
                ) : null}
              </div>
            )}
            {teamPicker.chapterTactics.alpha.veteranEnabled ||
            teamPicker.chapterTactics.beta.veteranEnabled ? (
              <div className="new-game-row team-picker-row" data-testid="veteran-tactic-picker">
                {(["alpha", "beta"] as const).map((side) => {
                  const vm =
                    side === "alpha"
                      ? teamPicker.chapterTactics.alpha
                      : teamPicker.chapterTactics.beta;
                  if (!vm.veteranEnabled) return null;
                  const label = side === "alpha" ? "Alpha" : "Beta";
                  return (
                    <label key={side}>
                      {label} Chapter Veteran 额外战规
                      <select
                        data-testid={`${side}-veteran-tactic`}
                        value={vm.veteran}
                        onChange={(e) => setVeteranTactic(side, e.target.value)}
                      >
                        <option value="">（未选）</option>
                        {teamPicker.chapterTactics.options.map((tactic) => (
                          <option key={tactic.id} value={tactic.id}>
                            {tactic.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            ) : null}
            {teamPicker.chapterTactics.statusText !== null && (
              <p className="panel-hint" data-testid="chapter-tactics-status">
                {teamPicker.chapterTactics.statusText}
              </p>
            )}
            {(teamPicker.equipment.alpha.enabled || teamPicker.equipment.beta.enabled) && (
              <div className="new-game-row team-picker-row" data-testid="equipment-picker">
                {(["alpha", "beta"] as const).map((side) => {
                  const eq = side === "alpha" ? teamPicker.equipment.alpha : teamPicker.equipment.beta;
                  if (!eq.enabled) return null;
                  const label = side === "alpha" ? "Alpha" : "Beta";
                  return (
                    <div key={side} className="equipment-side" data-testid={`${side}-equipment`}>
                      <span>{label} 装备（至多 {teamPicker.equipment.maxSelections} 项）</span>
                      {teamPicker.equipment.options.map((option) => (
                        <label key={option.id} title={`${option.name}：${option.text}（${option.source}）`}>
                          <input
                            type="checkbox"
                            data-testid={`${side}-equipment-${option.id}`}
                            checked={eq.selected.includes(option.id)}
                            onChange={() => toggleEquipment(side, option.id)}
                          />
                          {option.name}
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            {teamPicker.equipment.statusText !== null && (
              <p className="panel-hint" data-testid="equipment-status">
                {teamPicker.equipment.statusText}
              </p>
            )}
            <p className="panel-hint" data-testid="team-picker-status">
              {teamPicker.statusText}
            </p>
            <div className="new-game-row roster-picker-row" data-testid="roster-picker">
              {(["alpha", "beta"] as const).map((side) => {
                const vm = side === "alpha" ? rosterPicker.alpha : rosterPicker.beta;
                const label = side === "alpha" ? "Alpha" : "Beta";
                const custom = side === "alpha" ? alphaCustomRoster : betaCustomRoster;
                return (
                  <div key={side} className="roster-side-row" data-testid={`${side}-roster-row`}>
                    <label htmlFor={`${side}-roster-file`}>{label} 军表（.ros / .rosz）</label>
                    <input
                      id={`${side}-roster-file`}
                      data-testid={`${side}-roster-file`}
                      type="file"
                      accept=".ros,.rosz,application/xml,application/zip"
                      onChange={(e) => onRosterFileChange(side, e)}
                    />
                    {custom && (
                      <button
                        type="button"
                        className="btn btn-small"
                        data-testid={`${side}-roster-clear`}
                        onClick={() => clearCustomRoster(side)}
                      >
                        清除
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-small"
                      data-testid={`${side}-export-ros`}
                      disabled={!vm.canExport}
                      onClick={() => onExportRoster(side, "ros")}
                    >
                      导出 .ros
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      data-testid={`${side}-export-rosz`}
                      disabled={!vm.canExport}
                      onClick={() => onExportRoster(side, "rosz")}
                    >
                      导出 .rosz
                    </button>
                    {vm.pendingChange && (
                      <span className="roster-pending" data-testid={`${side}-roster-pending`}>
                        待用
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="panel-hint" data-testid="roster-picker-status">
              Alpha：{rosterPicker.alpha.pendingText}（当前：{rosterPicker.alpha.sessionText ?? "未保存军表定义"}）；
              Beta：{rosterPicker.beta.pendingText}（当前：{rosterPicker.beta.sessionText ?? "未保存军表定义"}）。
              {rosterPicker.statusText}
            </p>
          </form>
        </div>
      </header>

      <section className="status-area">
        <PhaseBar phase={view.phase} />
        <ScoreBar score={view.score} />
      </section>

      {(error || notice) && (
        <div className="banner-row">
          {error && (
            <div className="banner banner-error" role="alert" data-testid="error-banner">
              <span>
                <strong>操作未生效：</strong>
                {error}
              </span>
              <button type="button" className="btn btn-small" onClick={() => dismiss()}>
                关闭
              </button>
            </div>
          )}
          {notice && (
            <div className="banner banner-notice" role="status" data-testid="notice-banner">
              <span>{notice}</span>
              {!error && (
                <button type="button" className="btn btn-small" onClick={() => dismiss()}>
                  关闭
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <main className="game-grid">
        <OperativePanel view={view} />

        <div className="center-column">
          <section className="panel board-panel" aria-label="棋盘与测距">
            <MeasurePanel view={view} />
            <BoardCanvas view={view} />
            <div className="board-footnote">
              <span>棋盘 30″ × 22″ · 坐标以英寸存储，仅在 Canvas 渲染时换算像素</span>
              <span>拖动部署/移动时实时显示绿色可放置或红色原因；非法落点不会提交</span>
            </div>
          </section>
          <ApprovedOpsPanel view={view} />
          <MissionPanel mission={view.mission} />
        </div>

        <div className="side-column">
          <ActionPanel view={view} />
          {view.session.state.mode !== "approved_ops" && <AiPanel />}
          <ActivationQueue queue={view.activationQueue} />
          <ReportPanel />
          <EventLog log={log} />
        </div>
      </main>

      <footer className="app-footer">
        <strong>实现口径（v4 M6 / rules-notes §18）：</strong>
        第 3 版没有独立 scout 阶段——部署即 Conceal；v4 的「侦察先后手与移动范围」映射为部署选边、逐模型部署区高亮与
        Strategy phase 的先后手选择（roll / choose initiative）。本地暂无点数（pts）数据：新开一局默认为
        <strong> 无任务开放对战</strong>（VP 保留 <code>vp_comparison</code> 钩子并恒为 0–0）；载入带{" "}
        <code>missionRules</code> 的任务对局时，界面展示 objective 控制、任务 VP 条件、transmitting、Shockwave token
        与随机 Massif Ballistus 边（任务地图坐标仍不编造）。已登记 Legionaries 的 Strategy / Firefight ploy
        框架与首批效果（未接入效果者显式标注，不伪造）；战略诡计轮次可使用战略诡计或 Pass。UI 与引擎之间只经{" "}
        <code>Action</code> 单入口（<code>engineBridge.applyAction → commit</code>）。
      </footer>
    </div>
  );
}
