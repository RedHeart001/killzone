import { describe, expect, it, vi } from "vitest";
import { runAiGame } from "../src/ai/driver";
import { createOpenPlayGame } from "../src/data/openPlay";
import { parseExpeditionProfile, type ExpeditionNodeId, type ExpeditionProfile } from "../src/data/expedition";
import type { RosterOperative } from "../src/data/roster";
import { EXPEDITION_RANKS, ROLE_ARMOR, roleUnlockedAt, validRankBonus } from "../src/data/expeditionRules";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { auditState } from "../src/engine/audit";
import { exportSnapshot } from "../src/engine/snapshot";
import { restoreSessionSnapshot } from "../src/ui/engineBridge";
import { campaignContextError } from "../src/data/expeditionRules";
const M = await import("../src/data/expedition");
const B = await import("../src/ui/engineBridge");

function winBattle(p: ExpeditionProfile, nodeId: ExpeditionNodeId, seed: string) {
  const planned = M.planExpeditionBattle(p, nodeId, seed);
  expect(parseExpeditionProfile(JSON.stringify(planned.profile)).ok).toBe(true);
  return { planned, next: M.settleExpeditionBattle(planned.profile, "win") };
}
describe("远征长期档案与有限成长", () => {
  it("初始档案合法；计划战只固化当前军阶、合法编成与唯一战斗引用", () => {
    const p = M.createExpeditionProfile();
    expect(M.expeditionRank(p).rank).toBe(1);
    expect(p.merit).toBe(20);
    const planned = M.planExpeditionBattle(p, "cryo", "alpha-01");
    expect(planned.campaign).toMatchObject({ version: 1, chapterId: "silent-compartment", nodeId: "cryo", rank: 1, paint: "ultramarine", bonus: { wounds: 0, weaponAttack: 0, weaponHit: 0 } });
    expect(Object.keys(planned.campaign.armor)).toHaveLength(6);
    expect(planned.profile.activeBattle?.snapshot).toBe("");
    expect(planned.profile.attempts).toBe(1);
    expect(() => M.planExpeditionBattle(planned.profile, "archive", "again")).toThrow(/已有进行中的战斗/);
    expect(parseExpeditionProfile(JSON.stringify(planned.profile)).ok).toBe(true);
    const saved = JSON.parse(JSON.stringify(planned));
    expect(saved.campaign).not.toBe(planned.campaign);
    expect(() => M.planExpeditionBattle(p, "bridge", "jump")).not.toThrow(); // 结构上仅检查战斗节点；房间选择由舱图控制
    expect(() => M.planExpeditionBattle(p, "entry", "bad")).toThrow(/没有敌人/);
    expect(() => M.planExpeditionBattle(p, "cryo", "  ")).toThrow(/不能为空/);
  });
  it("首次通关才给功勋并晋升；重试、败/平不扣长期进度，完整路线可达最高军阶", () => {
    let p = M.createExpeditionProfile(); const roster = JSON.stringify(p.roster);
    const a = winBattle(p, "cryo", "run1"); p = a.next;
    expect(p.merit).toBe(120); expect(M.expeditionRank(p).rank).toBe(2);
    expect(p.current).toBe("junction"); expect(p.completedNodes).toEqual(["cryo"]);
    expect(JSON.stringify(p.roster)).toBe(roster);
    expect(parseExpeditionProfile(JSON.stringify(p)).ok).toBe(true);
    const beforeRetry = JSON.stringify(p);
    const retry = winBattle(M.returnToEntry(p), "cryo", "run2").next;
    expect(retry.merit).toBe(120); expect(retry.rewardedNodes).toEqual(["cryo"]);
    expect(retry.completedBattles).toHaveLength(2); expect(retry.attempts).toBe(2);
    expect(JSON.stringify(retry.roster)).toBe(JSON.stringify(p.roster));
    expect(() => M.returnToEntry(retry)).not.toThrow();
    const lost = winBattle(p, "bridge", "fail").planned; // 仅用于构造合法进行中档案
    const failed = M.settleExpeditionBattle(lost.profile, "loss");
    expect(failed.merit).toBe(p.merit); expect(failed.roster).toEqual(p.roster); expect(failed.activeBattle).toBeUndefined();
    expect(failed.current).toBe("entry"); expect(parseExpeditionProfile(JSON.stringify(failed)).ok).toBe(true);
    const drawn = M.settleExpeditionBattle({ ...lost.profile }, "draw"); expect(drawn.merit).toBe(p.merit);
    p = M.visitExpeditionNode(p, "armory"); expect(p.merit).toBe(150); expect(M.expeditionRank(p).rank).toBe(3);
    p = winBattle(p, "bridge", "run3").next; expect(p.merit).toBe(290); expect(M.expeditionRank(p).rank).toBe(4);
    p = winBattle(M.returnToEntry(p), "archive", "run4").next; expect(p.merit).toBe(360); expect(M.expeditionRank(p).rank).toBe(5);
    expect(parseExpeditionProfile(JSON.stringify(p)).ok).toBe(true);
    expect(M.EXPEDITION_RANKS.map((r) => r.bonus.wounds)).toEqual([0, 1, 1, 2, 2]);
    expect(M.EXPEDITION_RANKS.map((r) => r.bonus.weaponAttack)).toEqual([0, 0, 0, 0, 1]);
    expect(M.EXPEDITION_RANKS.map((r) => r.bonus.weaponHit)).toEqual([0, 0, 1, 1, 1]);
    for (const r of EXPEDITION_RANKS) expect(validRankBonus(r.rank, r.bonus)).toBe(true);
  });
  it("职责约束甲型与装备；未晋升不能编入高级职责，非法武器组合拒绝", () => {
    const p = M.createExpeditionProfile();
    const ops = p.roster.operatives.map((op) => ({ ...op, loadout: [...op.loadout] }));
    const sniper = (list: RosterOperative<string>[]) => list.map((op, i) => i === 5 ? { ...op, role: "eliminator_sniper", loadout: ["bolt_pistol", "bolt_sniper_rifle", "fists"] } : op);
    expect(roleUnlockedAt("eliminator_sniper", 1)).toBe(false);
    expect(ROLE_ARMOR.heavy_intercessor_gunner).toBe("gravis"); expect(ROLE_ARMOR.eliminator_sniper).toBe("phobos");
    expect(() => M.updateExpeditionRoster(p, sniper(ops))).toThrow(/需要更高军阶/);
    expect(() => M.updateExpeditionRoster(p, ops.map((op, i) => i === 0 ? { ...op, loadout: ["thunder_hammer", "plasma_pistol"] } : op))).toThrow(/不允许该装备组合/);
    expect(() => M.setExpeditionPaint(p, "chrome")).toThrow(/未知涂装/);
    expect(M.setExpeditionPaint(p, "raven").paint).toBe("raven");
    const norm = M.updateExpeditionRoster(p, ops.map((op, i) => i === 0 ? { ...op, loadout: ["chainsword", "auto_bolt_rifle"] } : op));
    expect(norm.roster.operatives[0].loadout).toEqual(["auto_bolt_rifle", "chainsword"]);
    expect(parseExpeditionProfile(JSON.stringify(norm)).ok).toBe(true);
    expect(() => M.visitExpeditionNode(p, "armory")).toThrow(/没有通往/);
    const active = M.planExpeditionBattle(p, "cryo", "x").profile;
    expect(() => M.updateExpeditionRoster(active, ops)).toThrow(/进行中的战斗结束前/);
    expect(() => M.visitExpeditionNode(active, "junction")).toThrow(/进行中的战斗结束前/);
  });
  it("未知版本、伪造战功、越阶职责、错配甲型或字段缺失均拒绝恢复", () => {
    const p = M.createExpeditionProfile();
    const bad = (mutate: (x: any) => void) => { const x = structuredClone(p); mutate(x); return M.parseExpeditionProfile(JSON.stringify(x)); };
    expect(bad((x) => { x.version = 2; }).ok).toBe(false);
    expect(bad((x) => { x.rulesVersion = 9; }).ok).toBe(false);
    expect(bad((x) => { x.merit = 60; }).ok).toBe(false);
    expect(bad((x) => { x.current = "nowhere"; }).ok).toBe(false);
    expect(bad((x) => { x.extra = true; }).ok).toBe(false);
    expect(bad((x) => { x.roster.operatives[0].role = "space_marine_captain"; }).ok).toBe(false);
    expect(bad((x) => { x.peace = 1; delete x.visitedNodes; }).ok).toBe(false);
    expect(M.parseExpeditionProfile("{broken").ok).toBe(false);
    const ctx = M.planExpeditionBattle(p, "cryo", "ctx").campaign;
    expect(campaignContextError(ctx)).toBeNull();
    expect(campaignContextError({ ...ctx, bonus: { wounds: 3, weaponAttack: 0, weaponHit: 0 } })).toMatch(/有限额度/);
    expect(campaignContextError({ ...ctx, version: 2 })).toMatch(/不受支持/);
    expect(campaignContextError({ ...ctx, rank: 2 })).toMatch(/有限额度/);
    const ids = p.roster.operatives.map((op) => ({ id: op.id, role: op.role }));
    expect(campaignContextError({ ...ctx, armor: { ...ctx.armor, "a-exp-0": "gravis" } }, ids)).toMatch(/动力甲型号/);
    expect(campaignContextError({ ...ctx, extra: 1 }, ids)).toMatch(/字段/);
    expect(campaignContextError({ ...ctx, armor: { ...ctx.armor, x: "tacticus" } }, ids)).toMatch(/一一对应/);
  });
});
describe("远征有效值绑定官方数据与零 LLM 对局", () => {
  it("成长只改变有界最大生命和主武器；其他数据与官方组队相同，自由决斗途径不写 campaign", () => {
    let p = M.createExpeditionProfile();
    p = M.visitExpeditionNode(M.settleExpeditionBattle(M.planExpeditionBattle(p, "cryo", "r1").profile, "win"), "armory");
    const planned = M.planExpeditionBattle(p, "bridge", "stats");
    const official = createOpenPlayGame({ seed: "stats", alpha: planned.alphaRoster, beta: planned.betaRoster, eliminationRules: { version: 1 } });
    const grown = createOpenPlayGame({ seed: "stats", alpha: planned.alphaRoster, beta: planned.betaRoster, eliminationRules: { version: 1 }, campaign: planned.campaign });
    expect(grown.campaign).toEqual(planned.campaign); expect("campaign" in official).toBe(false);
    expect(grown.operatives.filter((op) => op.team === "beta")).toEqual(official.operatives.filter((op) => op.team === "beta"));
    let changed = 0;
    for (const op of grown.operatives.filter((o) => o.team === "alpha")) {
      const base = official.operatives.find((o) => o.id === op.id)!;
      expect(op.woundsMax).toBe(base.woundsMax + 1); expect(op.woundsCurrent).toBe(op.woundsMax);
      expect(op.aplBase).toBe(base.aplBase); expect(op.moveIn).toBe(base.moveIn); expect(op.save).toBe(base.save);
      for (let i = 0; i < op.weapons.length; i++) {
        const w = op.weapons[i], b = base.weapons[i];
        if (w.hit !== b.hit) { changed++; expect(w.kind).toBe("ranged"); expect(w.rangeIn).toBeNull(); expect(w.hit).toBe(Math.max(2, b.hit - 1)); expect(w.atk).toBe(b.atk); }
        expect(w.dmgNormal).toBe(b.dmgNormal); expect(w.dmgCrit).toBe(b.dmgCrit); expect(w.rangeIn).toBe(b.rangeIn); expect(w.rules).toEqual(b.rules);
      }
    }
    expect(changed).toBeGreaterThanOrEqual(6);
    expect(auditState(grown, KT3_PARAMS).errors).toEqual([]);
  });
  it("固定种子本地 AI 整局运行真实远征档；不调用网络且快照可带自定义名册完整还原重放", () => {
    const planned = M.planExpeditionBattle(M.createExpeditionProfile(), "cryo", "exp-ai-probe-1");
    const fetchSpy = vi.fn(); const originalFetch = globalThis.fetch; globalThis.fetch = fetchSpy;
    let result;
    try { result = runAiGame({ seed: planned.seed, alpha: planned.alphaRoster, beta: planned.betaRoster, eliminationRules: { version: 1 }, campaign: planned.campaign }, { maxSteps: 16000 }); } finally { globalThis.fetch = originalFetch; }
    expect(fetchSpy).not.toHaveBeenCalled(); expect(result.state.phase).toBe("game_end"); expect(result.state.result?.basis).toBe("elimination"); expect(result.llmLog).toEqual([]);
    expect(result.state.operatives.some((op) => op.team === "alpha" && op.woundsMax > 15)).toBe(false);
    const session = B.createUiGame({ seed: planned.seed, alphaTeam: "angels_of_death", betaTeam: "legionaries", alphaRoster: planned.alphaRoster, betaRoster: planned.betaRoster, eliminationRules: { version: 1 }, campaign: planned.campaign });
    expect(session.state.campaign).toEqual(planned.campaign);
    expect(session.replay.steps.length).toBe(0);
    expect(B.restoreSessionSnapshot(B.exportSessionSnapshot(session), KT3_PARAMS, { alpha: planned.alphaRoster, beta: planned.betaRoster }).initial).toBeDefined();
    expect(session.state.rng.seed).toBe(planned.seed);
    // 整局快照：带定制名册/营地来源重建初始状态，再完整重放得到同一终局和哈希。
    const raw = exportSnapshot(result.state, result.replay, KT3_PARAMS);
    const restored = B.restoreSessionSnapshot(raw, KT3_PARAMS, { alpha: planned.alphaRoster, beta: planned.betaRoster });
    expect(restored.initial?.campaign).toEqual(planned.campaign);
    expect(stateHash(restored.state)).toBe(stateHash(result.state));
    expect(restored.replay.steps.length).toBe(result.replay.steps.length);
    // 没有原始两套名册时仍有可靠的终局只读恢复，但不能冒称完整重放已重建。
    const readonly = B.restoreSessionSnapshot(raw, KT3_PARAMS);
    expect(readonly.initial).toBeUndefined();
    expect(stateHash(readonly.state)).toBe(stateHash(result.state));
    // 快照确实进入远征终局并可正确记账；胜负只来自 elimination 的唯一依据。
    expect(result.state.eliminationRules).toEqual({ version: 1 });
    const outcome = result.state.result?.winner === "alpha" ? "win" : result.state.result?.winner === "beta" ? "loss" : "draw";
    const activeProfile = { ...planned.profile, activeBattle: { ...planned.profile.activeBattle!, snapshot: raw } };
    const settled = M.settleExpeditionBattle(activeProfile, outcome);
    expect(parseExpeditionProfile(JSON.stringify(settled)).ok).toBe(true);
    expect(settled.merit).toBe(outcome === "win" ? 120 : 20);
  }, 120000);
});
