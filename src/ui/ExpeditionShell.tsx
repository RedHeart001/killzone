"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AOD_DATASHEETS, type AngelOfDeathRole,
  EXPEDITION_NODES, EXPEDITION_NODE_ORDER, armorForRoster, createExpeditionProfile, expeditionEnemyRoster,
  expeditionRank, loadoutDisplay, planExpeditionBattle, returnToEntry, roleDisplay,
  setExpeditionPaint, settleExpeditionBattle, updateExpeditionRoster, visitExpeditionNode,
  type ExpeditionNodeId, type ExpeditionOutcome, type ExpeditionProfile,
  ARMOR_NAMES, EXPEDITION_RANKS, PAINT_NAMES, ROLE_ARMOR, rankAtXp, roleUnlockedAt, type AstartesArmorClass,
  eliminationRosterSurvivors, exportSessionSnapshot,
} from "./engineBridge";
import { EliminationShell } from "./EliminationShell";
import { importSnapshotText } from "./gameController";
import { useGameStore } from "./gameStore";
import { clearExpeditionSave, downloadRawBackup, loadExpeditionSave, saveExpeditionProfile } from "./campaignStorage";
import { zhText } from "./zhTerms";

const ROLE_ORDER: AngelOfDeathRole[] = [
  "intercessor_sergeant", "assault_intercessor_sergeant", "space_marine_captain",
  "assault_intercessor_warrior", "assault_intercessor_grenadier", "eliminator_sniper",
  "intercessor_gunner", "heavy_intercessor_gunner", "intercessor_warrior",
];

interface Settlement { outcome: ExpeditionOutcome; nodeId: ExpeditionNodeId; title: string; beforeMerit: number; afterMerit: number; beforeRank: number; afterRank: number; alphaAlive: number; betaAlive: number; tp: number; }

function saveProfile(next: ExpeditionProfile, onError: (message: string) => void): boolean {
  try { saveExpeditionProfile(next); return true; } catch { onError("本机存档写入失败（可能是存储配额或隐私设置）。当前页面仍保留进度，请先不要刷新。"); return false; }
}

/** 远征档案、舱图与战斗之间的衔接；所有规则动作仍由原引擎和同一 Action 单入口处理。 */
export function ExpeditionShell({ onQuit }: { onQuit?: () => void }) {
  const session = useGameStore((s) => s.session);
  const game = session.state;
  const [profile, setProfile] = useState<ExpeditionProfile | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [badSave, setBadSave] = useState<{ raw: string; error: string } | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    let active = true;
    const loaded = loadExpeditionSave();
    if (loaded.kind === "bad") { setBadSave({ raw: loaded.raw, error: loaded.error }); setHydrated(true); return; }
    let initial: ExpeditionProfile;
    if (loaded.kind === "ok") initial = loaded.profile;
    else { initial = createExpeditionProfile(); if (!saveProfile(initial, setLocalError)) { /* 页面内仍可试玩，刷新前必须提示 */ } }
    setProfile(initial);
    const a = initial.activeBattle;
    if (a) {
      const current = useGameStore.getState();
      if (current.session.state.campaign?.battleId !== a.battleId) {
        if (!a.snapshot.trim()) setResumeError("进行中的战斗尚未保存快照，无法恢复。原始档案未删除。");
        else {
          useGameStore.setState((state) => importSnapshotText(state, a.snapshot, {
            alpha: initial.roster,
            beta: expeditionEnemyRoster(a.nodeId),
          }));
          const restored = useGameStore.getState();
          if (restored.session.state.campaign?.battleId !== a.battleId) setResumeError(restored.error ?? "战斗快照恢复失败，原始档案未删除。");
        }
      }
    }
    setHydrated(true);
    return () => { active = false; };
  }, []);

  // 每次引擎状态变化都先保存最新快照；终局时一次性结算并先写入本机，再从界面离开战场。
  useEffect(() => {
    if (!profile?.activeBattle || settlement || resumeError) return;
    const active = profile.activeBattle;
    if (game.campaign?.battleId !== active.battleId) return;
    if (game.phase === "game_end" && game.result?.basis === "elimination" && game.eliminationRules?.version === 1) {
      const outcome: ExpeditionOutcome = game.result.winner === "alpha" ? "win" : game.result.winner === "beta" ? "loss" : "draw";
      const before = profile; const next = settleExpeditionBattle(profile, outcome);
      const beforeRank = expeditionRank(before).rank; const afterRank = expeditionRank(next).rank;
      const screen: Settlement = { outcome, nodeId: active.nodeId, title: EXPEDITION_NODES[active.nodeId].title, beforeMerit: before.merit, afterMerit: next.merit, beforeRank, afterRank, alphaAlive: eliminationRosterSurvivors(game, "alpha"), betaAlive: eliminationRosterSurvivors(game, "beta"), tp: game.result.tp };
      if (saveProfile(next, setLocalError)) { setSettlement(screen); setProfile(next); }
      return;
    }
    try {
      const snapshot = exportSessionSnapshot(session);
      if (snapshot !== active.snapshot) {
        const next = { ...profile, activeBattle: { ...active, snapshot } };
        if (saveProfile(next, setLocalError)) setProfile(next);
      }
    } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
  }, [profile, session, game, settlement, resumeError]);

  const rank = profile ? expeditionRank(profile) : EXPEDITION_RANKS[0];
  const nextRank = profile ? EXPEDITION_RANKS.find((r) => r.threshold > profile.merit) : undefined;
  const node = profile ? EXPEDITION_NODES[profile.current] : null;

  const commitProfile = (next: ExpeditionProfile) => { if (saveProfile(next, setLocalError)) { setLocalError(null); setProfile(next); } };
  const chooseNext = (next: ExpeditionNodeId) => {
    if (!profile || settlement) return;
    const target = EXPEDITION_NODES[next];
    if (target.battle) { startBattle(next); return; }
    try { commitProfile(visitExpeditionNode(profile, next)); } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
  };

  function startBattle(nodeId: ExpeditionNodeId) {
    if (!profile) return;
    const seed = "silent-" + (profile.attempts + 1) + "-" + Date.now().toString(36);
    let planned: ReturnType<typeof planExpeditionBattle>;
    try { planned = planExpeditionBattle(profile, nodeId, seed); } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); return; }
    useGameStore.getState().startExpeditionBattle({ seed, alphaRoster: planned.alphaRoster, betaRoster: planned.betaRoster, campaign: planned.campaign });
    const started = useGameStore.getState();
    if (started.session.state.campaign?.battleId !== planned.campaign.battleId) { setLocalError(started.error ?? "远征战斗开局失败"); return; }
    try {
      const snapshot = exportSessionSnapshot(started.session);
      const next = { ...planned.profile, activeBattle: { ...planned.profile.activeBattle!, snapshot } };
      commitProfile(next); setSettlement(null);
    } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
  }

  if (!hydrated) return <main className="app-shell" style={{ padding: 32 }}><p>正在读取远征档案……</p></main>;
  if (badSave) return (
    <main className="app-shell" style={{ padding: 32, maxWidth: 900, margin: "0 auto" }}>
      <div className="panel elimination-setup">
        <h1>远征档案无法读取</h1><p role="alert">版本未知、档案损坏或内容不合法：{badSave.error}</p>
        <p>原始内容仍完整保留在本机，未被重置，也没有悄悄开新档。请先导出备份。</p>
        <textarea readOnly aria-label="损坏档案原文" value={badSave.raw} rows={8} style={{ width: "100%" }} />
        <div className="panel-actions"><button className="btn" onClick={() => downloadRawBackup(badSave.raw)}>导出损坏档案原文</button></div>
        {!confirmReset ? <button className="btn" onClick={() => setConfirmReset(true)}>我已备份，准备重新建档</button> : <div className="banner banner-notice"><p>重新建档会替换当前本机损坏档案。请确认已经导出。</p><button className="btn btn-primary" onClick={() => { clearExpeditionSave(); const next = createExpeditionProfile(); setBadSave(null); setConfirmReset(false); commitProfile(next); }}>确认放弃损坏档案并重新建档</button><button className="btn" onClick={() => setConfirmReset(false)}>取消</button></div>}
        {onQuit && <button className="btn btn-small" onClick={onQuit}>返回自由决斗</button>}
      </div>
    </main>
  );
  if (!profile || !node) return <main className="app-shell" style={{ padding: 32 }}><p>正在准备远征档案……</p></main>;

  if (resumeError) return (
    <main className="app-shell" style={{ padding: 32, maxWidth: 900, margin: "0 auto" }}>
      <div className="panel elimination-setup"><h1>无法恢复进行中的战斗</h1><p role="alert">{resumeError}</p><p>原始远征档案与长期军阶未删除。可先导出档案原文；也可保留档案并仅放弃无法恢复的当前战斗引用，回到舱图。</p>
      <button className="btn" onClick={() => downloadRawBackup(JSON.stringify(profile), "killzone-expedition-recovery.json")}>导出档案原文</button>
      <button className="btn" onClick={() => { setResumeError(null); const next = { ...profile }; delete next.activeBattle; commitProfile(next); }}>保留档案，回舱图放弃本场</button>
      {onQuit && <button className="btn btn-small" onClick={onQuit}>返回自由决斗</button>}</div>
    </main>
  );

  if (settlement) return (
    <main className="app-shell" style={{ padding: 32, maxWidth: 940, margin: "0 auto" }}>
      <div className="panel elimination-setup elimination-result" data-testid="expedition-settlement" data-outcome={settlement.outcome}>
        <h1>{settlement.outcome === "win" ? "战斗胜利 · 全灭敌军" : settlement.outcome === "draw" ? "同时全灭 · 平局" : "战斗失败 · 小队撤回"}</h1>
        <p>{settlement.title} · 第 {settlement.tp} 行动轮 · 我方存活 {settlement.alphaAlive} · 敌方存活 {settlement.betaAlive}</p>
        <p>战功：{settlement.beforeMerit} → {settlement.afterMerit}。{settlement.outcome === "win" ? "首次胜利奖励已入账；重走此节点不再重复发放。" : "没有获得本次战斗奖励；长期进度、军阶与装备均保留。"}</p>
        {settlement.afterRank > settlement.beforeRank && <div className="banner banner-notice">晋升：{rank.title}！可在舱图中查看新解锁的职责与甲型。</div>}
        <p>结算已先写入本机；刷新或重放不会再次发奖。</p>
        <button className="btn btn-primary" data-testid="expedition-settlement-continue" onClick={() => setSettlement(null)}>{settlement.outcome === "win" ? "带着功勋返回舱图" : "回到登船舱"}</button>
      </div>
    </main>
  );

  if (profile.activeBattle) {
    if (game.campaign?.battleId === profile.activeBattle.battleId && game.eliminationRules?.version === 1) return <EliminationShell expeditionMode />;
    return <main className="app-shell" style={{ padding: 32 }}><p>正在恢复已保存的战斗快照……</p></main>;
  }

  const changeSlot = (index: number, role: string, loadoutId?: number) => {
    try {
      const ds = AOD_DATASHEETS[role as AngelOfDeathRole]; if (!ds) return;
      const operatives = profile.roster.operatives.map((op, i) => {
        if (i !== index) return op;
        if (role === op.role && loadoutId === undefined) return op;
        const currentIndex = ds.allowedLoadouts.findIndex((l) => l.length === op.loadout.length && l.every((v) => op.loadout.includes(v)));
        const nextLoadout = ds.allowedLoadouts[loadoutId ?? (role === op.role && currentIndex >= 0 ? currentIndex : 0)];
        return { ...op, role, loadout: [...nextLoadout!] };
      });
      commitProfile(updateExpeditionRoster(profile, operatives));
    } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
  };
  const changePaint = (paint: string) => { try { commitProfile(setExpeditionPaint(profile, paint)); } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); } };

  return (
    <div className="app-shell elimination-shell" data-testid="expedition-shell">
      <header className="app-header">
        <div className="brand"><h1>KillZone Local · 静默舱段</h1><p>Warhammer 40,000 同人单人远征 · 官方 KT 全灭战斗 · 本地规则 AI</p></div>
        <div className="header-actions">{onQuit && <button className="btn btn-small" data-testid="expedition-back-duel" onClick={onQuit}>自由 3D 决斗</button>}</div>
      </header>
      <p className="panel-hint">建议先备份本机远征档案，未做联网账号。仅首次通关给成长；失败或平局回到登船舱，不清除已有军阶与装备。没有任务目标或 VP。</p>
      {localError && <div className="banner banner-error" role="alert" data-testid="expedition-error">{localError}</div>}
      <section className="status-area panel" data-testid="expedition-profile">
        <div className="panel-head"><h2>{rank.title} · 军阶 {rank.rank}/5</h2><span className="panel-hint">战功 {profile.merit}{nextRank ? " · 下一军阶 " + nextRank.threshold : " · 已达本章最高军阶"}</span></div>
        <p>{rank.note}</p>
        <p className="panel-hint">加值：最大生命 +{rank.bonus.wounds} · 主武器攻击 +{rank.bonus.weaponAttack} · 主武器命中有利 +{rank.bonus.weaponHit}。仅作用于本远征新战斗；APL、机动、豁免、射程、伤害与骰子仍为官方数据。军阶、节点奖励与有限加值为本地原创成长规则。</p>
        <div className="panel-actions"><button className="btn btn-small" onClick={() => downloadRawBackup(JSON.stringify(profile), "killzone-expedition-save.json")}>导出远征档案备份</button></div>
      </section>
      <main className="game-grid">
        <div className="center-column">
          <section className="panel elimination-setup" data-testid="expedition-room">
            <span className="panel-hint">{node.eyebrow}</span><h2>{node.title}</h2>
            {node.paragraphs.map((p) => <p key={p}>{p}</p>)}
            {node.battle && <div className="banner banner-notice"><p><strong>{node.battle.enemySign} · {node.battle.enemyName}</strong>：{node.battle.order}</p><p>此战只按全灭判胜负。敌方由本地零 token 规则 AI 指挥；战斗存档会随行动更新，刷新可继续。</p><button className="btn btn-primary" data-testid="expedition-start-battle" onClick={() => startBattle(node.id)}>进入战斗 · {node.battle.enemyName}</button></div>}
            <div className="panel-actions">{node.choices.map((choice) => <button key={choice.next} className="btn btn-primary" data-testid={"expedition-choice-" + choice.next} title={choice.hint} onClick={() => chooseNext(choice.next)}>{choice.label}</button>)}</div>
            {node.id === "epilogue" && <button className="btn btn-primary" data-testid="expedition-replay-chapter" onClick={() => { try { commitProfile(returnToEntry(profile)); } catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); } }}>再次探索静默舱段</button>}
            <details><summary>当前已留下足迹的节点</summary><p>{EXPEDITION_NODE_ORDER.filter((id) => profile.visitedNodes.includes(id)).map((id) => EXPEDITION_NODES[id].title).join(" → ")}</p><p>已胜利通关：{profile.completedNodes.length > 0 ? profile.completedNodes.map((id) => EXPEDITION_NODES[id].title).join("、") : "尚无"}；已了结战斗 {profile.completedBattles.length} 场。</p></details>
          </section>
        </div>
        <div className="side-column">
          <section className="panel elimination-setup" data-testid="expedition-roster">
            <h2>远征编成与动力甲</h2>
            <p className="panel-hint">甲型随官方职责固定：战术甲、潜行甲、重型甲不能任意互穿。晋升解锁职责，再选择该职责官方允许的装备组合。每次改动立即写入本机；战斗中不可更改。</p>
            {profile.roster.operatives.map((op, i) => {
              const ds = AOD_DATASHEETS[op.role as AngelOfDeathRole];
              const usedByOthers = profile.roster.operatives.filter((_, j) => j !== i).map((o) => o.role);
              const choices = ROLE_ORDER.filter((role) => { const d = AOD_DATASHEETS[role]; return roleUnlockedAt(role, rank.rank) && d.leader === (i === 0) && (!d.unique || role === op.role || !usedByOthers.includes(role)); });
              return <div key={op.id} data-testid={"expedition-op-" + i} style={{ borderTop: "1px solid #9a8a6a", paddingTop: 10, marginTop: 10 }}>
                <strong>位次 {i + 1} · {zhText(roleDisplay(op.role))}</strong> <span className="panel-hint">{ARMOR_NAMES[ROLE_ARMOR[op.role] as AstartesArmorClass]}</span>
                <div className="new-game-row"><label>合法职责<select value={op.role} onChange={(e) => changeSlot(i, e.target.value)}>{choices.map((role) => <option key={role} value={role}>{zhText(roleDisplay(role))}</option>)}</select></label></div>
                <div className="new-game-row"><label>配套装备<select value={Math.max(0, ds.allowedLoadouts.findIndex((l) => l.length === op.loadout.length && l.every((v) => op.loadout.includes(v))))} onChange={(e) => changeSlot(i, op.role, Number(e.target.value))}>{ds.allowedLoadouts.map((l, idx) => <option key={idx} value={idx}>{zhText(loadoutDisplay(l))}</option>)}</select></label></div>
              </div>;
            })}
            <div className="new-game-row"><label>涂装（仅外观）<select value={profile.paint} onChange={(e) => changePaint(e.target.value)}>{Object.entries(PAINT_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
            <p className="panel-hint">下一个可用职责：{ROLE_ORDER.filter((role) => roleUnlockedAt(role, rank.rank)).map((role) => zhText(roleDisplay(role))).join("、")}</p>
          </section>
        </div>
      </main>
    </div>
  );
}
