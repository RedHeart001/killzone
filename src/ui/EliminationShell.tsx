"use client";

import { useMemo } from "react";
import type { FormEvent } from "react";
import { ActionPanel } from "./ActionPanel";
import { EventLog } from "./EventLog";
import { EliminationBoard3D } from "./EliminationBoard3D";
import { MeasurePanel } from "./MeasurePanel";
import { OperativePanel } from "./OperativePanel";
import { ReportPanel } from "./ReportPanel";
import { localizeGameView, zhText } from "./zhTerms";
import { eliminationRosterSurvivors, eliminationSurvivors, pendingTeam } from "./engineBridge";
import { useGameStore } from "./gameStore";
import {
  buildGameView,
  buildTeamPickerVM,
  teamLabel,
  type ActivationQueueVM,
  type GameView,
} from "./viewModel";

/** 与对战面板共用，但只读显示；全灭模式没有 TPVP 和分数条。 */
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
                    <span key={op.id} className={`chip ${op.isActive ? "chip-active" : "chip-ready"}`}>
                      {op.isActive ? `▶ ${op.label}` : op.label}
                    </span>
                  ))
                )}
              </div>
              {team.expended.length > 0 && (
                <div className="queue-expended">已激活 {team.expended.length}：{team.expended.map((o) => o.label).join("、")}</div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-hint">部署开始后，这里显示双方本 TP 未激活干员。</p>
      )}
    </section>
  );
}

const phaseNames: Record<string, string> = {
  setup: "开局准备",
  deploy: "部署",
  turning_point: "行动轮",
  game_end: "全灭·终局",
};

export interface EliminationShellProps {
  /** 远征战斗：由远征父界面管理存档，禁止用普通决斗的“按设置重开”。 */
  expeditionMode?: boolean;
  onOpenExpedition?: () => void;
}

export function EliminationShell({ expeditionMode = false, onOpenExpedition }: EliminationShellProps = {}) {
  const ui = useGameStore();
  const game = ui.session.state;
  const isDuel = game.eliminationRules?.version === 1;

  const teamPicker = useMemo(
    () => buildTeamPickerVM(
      game,
      ui.alphaTeam,
      ui.betaTeam,
      ui.alphaChapterTactics,
      ui.betaChapterTactics,
      ui.alphaEquipment,
      ui.betaEquipment,
      ui.alphaVeteranTactic,
      ui.betaVeteranTactic,
    ),
    [game, ui.alphaTeam, ui.betaTeam, ui.alphaChapterTactics, ui.betaChapterTactics, ui.alphaEquipment, ui.betaEquipment, ui.alphaVeteranTactic, ui.betaVeteranTactic],
  );

  const baseView = useMemo(
    () => buildGameView({
      session: ui.session,
      selectedOperativeId: ui.selectedOperativeId,
      selectedTargetId: ui.selectedTargetId,
      activeTool: ui.activeTool,
      moveMode: ui.moveMode,
      measureResult: null,
      deployPreview: null,
      movePreview: null,
    }),
    [ui.session, ui.selectedOperativeId, ui.selectedTargetId, ui.activeTool, ui.moveMode],
  );
  const view: GameView = useMemo(
    () => localizeGameView({
      ...baseView,
      measure: ui.measureResult,
      deployPreview: ui.deployPreview,
      movePreview: ui.movePreview,
    }),
    [baseView, ui.measureResult, ui.deployPreview, ui.movePreview],
  );

  const submitDuel = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    ui.startEliminationDuel();
  };
  const onLegacy = ui.session.state.mode === "open_play" && ui.session.state.eliminationRules === undefined;
  const pendingSide = isDuel ? pendingTeam(game) : null;
  const alphaAlive = isDuel ? eliminationRosterSurvivors(game, "alpha") : 0;
  const betaAlive = isDuel ? eliminationRosterSurvivors(game, "beta") : 0;
  const endResult = game.result;

  return (
    <div className="app-shell elimination-shell" data-testid="elimination-shell">
      <header className="app-header">
        <div className="brand">
          <h1>{expeditionMode ? "KillZone Local · 静默舱段 · 战斗" : "KillZone Local · 3D 全灭决斗"}</h1>
          <p>WARHAMMER 40,000 同人 · Kill Team 第 3 版基础战斗 · 玩家整队 vs 本地规则 AI</p>
        </div>
        <div className="header-actions">
          <a className="btn btn-small" href="/legacy" data-testid="legacy-link">旧规则实验台</a>
          {onOpenExpedition && (
            <button type="button" className="btn btn-small" data-testid="open-expedition" onClick={onOpenExpedition}>远征 · 静默舱段</button>
          )}
          {isDuel && !expeditionMode && (
            <button type="button" className="btn btn-small" data-testid="elimination-restart" onClick={() => ui.startEliminationDuel()}>
              按当前设置重开
            </button>
          )}
        </div>
      </header>

      {!isDuel ? (
        <main className="elimination-landing" data-testid="elimination-landing">
          <form className="panel elimination-setup" onSubmit={submitDuel}>
            <h2>开始 3D 决斗</h2>
            <p className="panel-hint">
              没有任务、目标或 VP。唯一胜负：对手全部失能。双方仍有人时不会因轮数结束；你的队伍由你指挥，Beta 由本地 AI 指挥。
            </p>
            <p className="panel-hint">
              首版使用一张 30″ × 22″ 原创决斗场（单层 Heavy / Blocking 实心障碍）；只使用两支已接入小队、预置名册与已接通的官方选项。
            </p>
            <label htmlFor="elimination-seed">种子（相同种子与操作可复现）</label>
            <div className="new-game-row">
              <input id="elimination-seed" data-testid="elimination-seed" type="text" value={ui.seedDraft} spellCheck={false} onChange={(e) => ui.updateSeedDraft(e.target.value)} />
            </div>
            <div className="new-game-row team-picker-row">
              <label htmlFor="elimination-alpha-team">玩家（Alpha）</label>
              <select id="elimination-alpha-team" data-testid="elimination-alpha-team" value={teamPicker.alphaTeam} onChange={(e) => ui.setGameTeams(e.target.value, teamPicker.betaTeam)}>
                {teamPicker.teams.map((team) => <option key={team.id} value={team.id}>{zhText(team.label)}</option>)}
              </select>
              <label htmlFor="elimination-beta-team">本地 AI（Beta）</label>
              <select id="elimination-beta-team" data-testid="elimination-beta-team" value={teamPicker.betaTeam} onChange={(e) => ui.setGameTeams(teamPicker.alphaTeam, e.target.value)}>
                {teamPicker.teams.map((team) => <option key={team.id} value={team.id}>{zhText(team.label)}</option>)}
              </select>
            </div>
            {(teamPicker.chapterTactics.alpha.enabled || teamPicker.chapterTactics.beta.enabled) && (
              <div className="new-game-row team-picker-row">
                {(["alpha", "beta"] as const).map((side) => {
                  const vm = side === "alpha" ? teamPicker.chapterTactics.alpha : teamPicker.chapterTactics.beta;
                  if (!vm.enabled) return null;
                  const label = side === "alpha" ? "玩家" : "本地 AI";
                  return (
                    <span key={side} className="elimination-picker-pair">
                      <label>{label} 主战规
                        <select data-testid={`elimination-${side}-primary-tactic`} value={vm.primary} onChange={(e) => ui.setChapterTactic(side, "primary", e.target.value)}>
                          <option value="">（未选）</option>
                          {teamPicker.chapterTactics.options.map((tactic) => <option key={tactic.id} value={tactic.id}>{zhText(tactic.label)}</option>)}
                        </select>
                      </label>
                      <label>{label} 副战规
                        <select data-testid={`elimination-${side}-secondary-tactic`} value={vm.secondary} onChange={(e) => ui.setChapterTactic(side, "secondary", e.target.value)}>
                          <option value="">（未选）</option>
                          {teamPicker.chapterTactics.options.map((tactic) => <option key={tactic.id} value={tactic.id}>{zhText(tactic.label)}</option>)}
                        </select>
                      </label>
                      {vm.veteranEnabled && (
                        <label>老兵额外战规
                          <select data-testid={`elimination-${side}-veteran-tactic`} value={vm.veteran} onChange={(e) => ui.setVeteranTactic(side, e.target.value)}>
                            <option value="">（未选）</option>
                            {teamPicker.chapterTactics.options.map((tactic) => <option key={tactic.id} value={tactic.id}>{zhText(tactic.label)}</option>)}
                          </select>
                        </label>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
            {(teamPicker.equipment.alpha.enabled || teamPicker.equipment.beta.enabled) && (
              <div className="new-game-row team-picker-row" data-testid="elimination-equipment-picker">
                {(["alpha", "beta"] as const).map((side) => {
                  const eq = side === "alpha" ? teamPicker.equipment.alpha : teamPicker.equipment.beta;
                  if (!eq.enabled) return null;
                  const label = side === "alpha" ? "玩家" : "本地 AI";
                  return (
                    <div key={side} className="equipment-side" data-testid={`elimination-${side}-equipment`}>
                      <span>{label} 装备（至多 {teamPicker.equipment.maxSelections} 项）</span>
                      {teamPicker.equipment.options.map((option) => (
                        <label key={option.id} title={`${option.name}：${option.text}（${option.source}）`}>
                          <input type="checkbox" data-testid={`elimination-${side}-equipment-${option.id}`} checked={eq.selected.includes(option.id)} onChange={() => ui.toggleEquipment(side, option.id)} />
                          {zhText(option.name)}
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            {(teamPicker.chapterTactics.statusText !== null || teamPicker.equipment.statusText !== null) && (
              <p className="panel-hint" data-testid="elimination-setup-options">
                {teamPicker.chapterTactics.statusText ?? ""} {teamPicker.equipment.statusText ?? ""}
              </p>
            )}
            <p className="panel-hint">Beta（本地 AI）由确定性行为树与效用评分行动；不联网、不调用 LLM、不消耗 token。首版使用预置名册，不支持自由军表编辑。</p>
            <button type="submit" className="btn btn-primary" data-testid="start-elimination-duel">开始 3D 全灭决斗</button>
          </form>
        </main>
      ) : (
        <>
          <section className="status-area elimination-status" data-testid="elimination-status" aria-label="全灭决斗状态">
            <div className="panel">
              <div className="panel-head"><h2 className="phase-title">{phaseNames[game.phase] ?? game.phase}{game.tp > 0 ? ` · 第 ${game.tp} 行动轮` : ""}</h2></div>
              <div className="elimination-status-row">
                <span data-testid="elimination-alive-alpha" data-team="alpha">玩家 · {teamLabel("alpha")} · 存活 <strong>{alphaAlive}</strong></span>
                <span data-testid="elimination-alive-beta" data-team="beta">本地 AI · {teamLabel("beta")} · 存活 <strong>{betaAlive}</strong></span>
                <span data-testid="elimination-upkeep">唯一胜负：全灭对手 · 无任务目标 / 无 VP / 无轮数上限</span>
                <span data-testid="elimination-ai-mode">本地规则 AI · 零网络 · 零 token</span>
              </div>
              {game.phase === "game_end" && endResult && (
                <div className="banner banner-notice elimination-result" data-testid="elimination-result" data-basis={endResult.basis} data-winner={endResult.winner ?? ""}>
                  {endResult.outcome === "draw" ? "同时全灭 · 平局" : `${endResult.winner === "alpha" ? "玩家" : "本地 AI"}获胜 · 全灭决胜`}
                  {` · TP ${endResult.tp}`}
                </div>
              )}
            </div>
          </section>

          {(ui.error || ui.notice) && (
            <div className="banner-row">
              {ui.error && (
                <div className="banner banner-error" role="alert" data-testid="error-banner">
                  <span><strong>操作未生效：</strong>{ui.error}</span>
                  <button type="button" className="btn btn-small" onClick={() => ui.dismiss()}>关闭</button>
                </div>
              )}
              {ui.notice && (
                <div className="banner banner-notice" role="status" data-testid="notice-banner">
                  <span>{ui.notice}</span>
                  {!ui.error && <button type="button" className="btn btn-small" onClick={() => ui.dismiss()}>关闭</button>}
                </div>
              )}
            </div>
          )}

          <main className="game-grid">
            <OperativePanel view={view} />
            <div className="center-column">
              <section className="panel board-panel" aria-label="3D 棋盘与测距">
                <MeasurePanel view={view} />
                <EliminationBoard3D view={view} />
                <div className="board-footnote">
                  <span>30″ × 22″ 单层决斗场 · 移动/部署/冲锋/后撤与掩体共享同一套实心几何 · 3D 仅负责显示；不含门窗、上下层、攀爬或特殊地形</span>
                  <span>右键拖动旋转镜头；中键或 Shift+左键拖动平移；滚轮缩放。镜头变化不写入对局状态或哈希。</span>
                </div>
              </section>
            </div>
            <div className="side-column">
              <ActionPanel view={view} />
              <section className="panel elimination-ai-panel" data-testid="elimination-ai-panel" aria-label="本地规则 AI">
                <div className="panel-head">
                  <h3>本地规则 AI · Beta</h3>
                  <span className="panel-hint">{pendingSide === "beta" ? "轮到本地 AI" : pendingSide === "alpha" ? "轮到玩家" : "等待下一步"}</span>
                </div>
                <p className="panel-hint">仅接管 Beta。每一步通过同一合法 Action 单入口提交；不读取密钥、不请求模型服务、不消耗 token。自动推演步数上限只停止循环，不决定胜负。</p>
                <div className="panel-actions">
                  <button type="button" className="btn btn-primary" data-testid="elimination-ai-auto" disabled={game.phase === "game_end"} onClick={() => ui.aiAutoPlay(12000)}>AI 自动推演（到我的回合）</button>
                  <button type="button" className="btn" data-testid="elimination-ai-step" disabled={game.phase === "game_end"} onClick={() => ui.aiStep()}>AI 走一步</button>
                </div>
              </section>
              <ActivationQueue queue={view.activationQueue} />
              <ReportPanel />
              <EventLog log={ui.log} />
            </div>
          </main>
        </>
      )}
      {onLegacy && <span className="sr-only" data-testid="elimination-instruction">请选择队伍并开始决斗</span>}
    </div>
  );
}
