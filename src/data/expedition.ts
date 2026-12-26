import { AOD_DATASHEETS, AOD_WEAPON_OPTIONS, type AngelOfDeathRole } from "./angelsOfDeath";
import { defaultBetaRoster } from "./defaultRosters";
import { assertValidRoster, validateRoster, type Roster, type RosterOperative } from "./roster";
import { EXPEDITION_CHAPTER_ID, EXPEDITION_RANKS, EXPEDITION_RULES_VERSION, PAINT_NAMES, ROLE_ARMOR, ROLE_TIER, isArmorClass, rankAtXp, rankDef, roleUnlockedAt, type AstartesArmorClass } from "./expeditionRules";
import type { CampaignBattleContext } from "../engine/types";

export type ExpeditionNodeId = "entry" | "cryo" | "archive" | "junction" | "armory" | "medicae" | "bridge" | "epilogue";
export interface ExpeditionChoice { label: string; hint: string; next: ExpeditionNodeId }
export interface ExpeditionNode {
  id: ExpeditionNodeId; title: string; eyebrow: string; paragraphs: string[]; choices: ExpeditionChoice[];
  battle?: { enemyName: string; enemySign: string; order: string }; discoveryMerit?: number; victoryMerit?: number; winNext?: ExpeditionNodeId;
}
export const EXPEDITION_NODES: Record<ExpeditionNodeId, ExpeditionNode> = {
  entry: { id: "entry", title: "断开的登船舱", eyebrow: "静默舱段 · 第一章", discoveryMerit: 20, paragraphs: [
    "一艘失联的太空废船在冰冷的轨道上缓慢翻转。你们的小型登船艇贴住它的外壁，舱门后的照明一排排苏醒。",
    "没有舰队回应，没有星语回音。只有走廊深处偶尔传来的金属撞击——像是有东西在黑暗里移动。",
    "队长摊开从残存终端里恢复的甲板图。前方两条路：一处寒气外溢、随时可能冻结空气的低温舱；一间被无数祈愿带缠住的旧档案室。",
  ], choices: [
    { label: "走进低温舱", hint: "探查异常低温；可能遭遇敌对小队", next: "cryo" },
    { label: "进入旧档案室", hint: "调查失落记录；可能遭遇敌对小队", next: "archive" },
  ] },
  cryo: { id: "cryo", title: "低温舱", eyebrow: "寒霜覆盖的甲板", battle: { enemyName: "霜纹掠夺者", enemySign: "混沌星际战士", order: "他们早已在这里等候。" }, victoryMerit: 70, winNext: "junction", paragraphs: [
    "低温舱的门在气压声中滑开。霜花覆盖着沉睡的机械与破裂的容器，数名混沌星际战士从阴影中站起，动力甲上挂满冰凌。",
    "一名披着残破披风的战帮成员抬起爆弹枪。没有谈判，也没有退路——放倒他们全部，舱段才会安静下来。",
  ], choices: [] },
  archive: { id: "archive", title: "旧档案室", eyebrow: "祈愿带与断电的终端", battle: { enemyName: "灰烬守库者", enemySign: "混沌星际战士", order: "他们在守护不愿示人的记录。" }, victoryMerit: 70, winNext: "junction", paragraphs: [
    "服务器机柜之间垂满褪色的祈愿带，每一条都写着一个再也无人记得的名字。几台终端仍在闪动残缺的档案索引。",
    "脚步声从书架另一侧传来。一队混沌星际战士正在破坏剩下的记录，他们转身将枪口对准了你们。",
  ], choices: [] },
  junction: { id: "junction", title: "甲板十字枢纽", eyebrow: "通往上层甲板", discoveryMerit: 30, paragraphs: [
    "战斗的硝烟被循环风卷走。这里是一处废弃的十字枢纽，路标指向两条仍在供电的甲板：军械库与医务室。",
    "无论选择哪一处，最深处的桥楼都亮着不祥的红灯；震颤正沿着舰体结构传来。",
  ], choices: [
    { label: "前往军械库", hint: "整备武器与动力甲，继续深入", next: "armory" },
    { label: "前往医务室", hint: "处理伤势，倾听生还者的线索", next: "medicae" },
  ] },
  armory: { id: "armory", title: "废弃军械库", eyebrow: "封条上的旧战团印记", discoveryMerit: 30, paragraphs: [
    "军械库的防爆门只剩一半，架子上散落着属于阿斯塔特修会的部件。你们找到了还能使用的武器组件、备用电容和一套完整的甲型校准资料。",
    "在远征营火里，可以用这些记录调整合法岗位、动力甲型号与涂装。铭牌上的战团早已无名——但他们的装备仍能战斗。",
    "桥楼方向传来又一声撞击。通往最深处甲板的闸门已经开启。",
  ], choices: [{ label: "前往桥楼", hint: "直面章末守关者", next: "bridge" }] },
  medicae: { id: "medicae", title: "沉没的医务室", eyebrow: "药柜与未曾发出的求救", discoveryMerit: 30, paragraphs: [
    "医务室浸在齐踝深的冷却液中，手术灯还在旋转。你们从封存柜里找到了完好的应急义体、止血剂与一份战地医疗笔记。",
    "笔记的最后一页提醒读者：别相信自称已经清理过甲板的声音。你们把手册收起，将这次发现记入远征档案。",
    "桥楼方向传来又一声撞击。通往最深处甲板的闸门已经开启。",
  ], choices: [{ label: "前往桥楼", hint: "直面章末守关者", next: "bridge" }] },
  bridge: { id: "bridge", title: "舰桥", eyebrow: "章末守关战", battle: { enemyName: "赤潮战帮 · 执政冠军", enemySign: "混沌星际战士战帮首领", order: "舱段的沉默由他维持。" }, victoryMerit: 140, winNext: "epilogue", paragraphs: [
    "舰桥的舷窗外只有星光与缓慢漂过的残骸。控制台前，一名披甲的战帮首领转过身，他的随从已经封锁了所有退路。",
    "“你们惊醒了不该醒来的东西。”他的声音像砂纸刮过钢铁。此战不分任务，不分目标——只有一方能站着离开。",
  ], choices: [] },
  epilogue: { id: "epilogue", title: "暂告一段落", eyebrow: "第一章 · 终幕", paragraphs: [
    "最后一名敌人倒下，舰桥的警报终于沉寂。你们把幸存的战友与收集到的装备资料带回营火，伤痕与功勋一起被记入远征档案。",
    "废船深处仍有更多舱段等待探索。下一次出征，可以重走旧路，也可以选择先前没有走过的岔路。",
    "成长只来自首次通过的节点；已经到手的军阶、装备与涂装不会丢失。准备好后，回到登船舱再探一次。",
  ], choices: [] },
};
export const EXPEDITION_NODE_ORDER: ExpeditionNodeId[] = ["entry","cryo","archive","junction","armory","medicae","bridge","epilogue"];

export interface ActiveExpeditionBattle {
  battleId: string; nodeId: ExpeditionNodeId; seed: string; createdRank: number; enemyName: string; snapshot: string;
}
export interface ExpeditionProfile {
  version: 1; rulesVersion: 1; chapterId: string; name: string; merit: number; current: ExpeditionNodeId; roster: Roster<string>;
  paint: string; visitedNodes: ExpeditionNodeId[]; completedNodes: ExpeditionNodeId[]; rewardedNodes: ExpeditionNodeId[]; completedBattles: string[]; attempts: number; activeBattle?: ActiveExpeditionBattle;
}
export interface PlannedExpeditionBattle { profile: ExpeditionProfile; campaign: CampaignBattleContext; alphaRoster: Roster<string>; betaRoster: Roster<string>; seed: string; enemyName: string }
export function initialRoster(): Roster<string> {
  const make = (id: string, role: AngelOfDeathRole, loadout: string[]): RosterOperative<string> => ({ id, role, loadout: [...loadout] });
  return { team: "angels_of_death", name: "静默远征队", points: null, operatives: [
    make("a-exp-0", "intercessor_sergeant", ["auto_bolt_rifle", "chainsword"]),
    make("a-exp-1", "intercessor_warrior", ["auto_bolt_rifle", "fists"]),
    make("a-exp-2", "intercessor_warrior", ["bolt_rifle", "fists"]),
    make("a-exp-3", "intercessor_warrior", ["stalker_bolt_rifle", "fists"]),
    make("a-exp-4", "intercessor_warrior", ["auto_bolt_rifle", "fists"]),
    make("a-exp-5", "intercessor_warrior", ["bolt_rifle", "fists"]),
  ] };
}
export function createExpeditionProfile(): ExpeditionProfile {
  const profile: ExpeditionProfile = { version: 1, rulesVersion: EXPEDITION_RULES_VERSION, chapterId: EXPEDITION_CHAPTER_ID, name: "静默远征队 · 第一章", merit: 20, current: "entry", roster: initialRoster(), paint: "ultramarine", visitedNodes: ["entry"], completedNodes: [], rewardedNodes: [], completedBattles: [], attempts: 0 };
  assertProfile(profile); return profile;
}
export function expeditionRank(profile: ExpeditionProfile) { return rankAtXp(profile.merit); }
export function armorForRoster(roster: Roster<string>): Record<string, string> {
  const out: Record<string,string> = {}; for (const op of roster.operatives) { const armor = ROLE_ARMOR[op.role]; if (!armor) throw new Error("职责缺少合法甲型：" + op.role); out[op.id] = armor; } return out;
}
export function loadoutDisplay(loadout: readonly string[]): string { return loadout.map((id) => AOD_WEAPON_OPTIONS[id]?.name ?? id).join(" + "); }
export function roleDisplay(role: string): string { return AOD_DATASHEETS[role as AngelOfDeathRole]?.name ?? role; }
export function updateExpeditionRoster(profile: ExpeditionProfile, operatives: RosterOperative<string>[]): ExpeditionProfile {
  if (profile.activeBattle) throw new Error("进行中的战斗结束前不能调整编成");
  const rank = expeditionRank(profile).rank;
  if (!Array.isArray(operatives) || operatives.length !== 6) throw new Error("远征小队必须恰好六名干员");
  const normalized = operatives.map((op) => {
    const ds = AOD_DATASHEETS[op.role as AngelOfDeathRole]; if (!ds) throw new Error("未知职责：" + String(op.role));
    if (!roleUnlockedAt(op.role, rank)) throw new Error(`职责 ${roleDisplay(op.role)} 需要更高军阶`);
    const loadout = ds.allowedLoadouts.find((allowed) => allowed.length === op.loadout.length && allowed.every((v) => op.loadout.includes(v)));
    if (!loadout) throw new Error(`职责 ${roleDisplay(op.role)} 不允许该装备组合`);
    return { id: op.id, role: op.role, loadout: [...loadout] };
  });
  const roster: Roster<string> = { team: "angels_of_death", name: profile.roster.name, points: null, operatives: normalized };
  assertValidRoster(roster);
  return { ...profile, roster };
}
export function setExpeditionPaint(profile: ExpeditionProfile, paint: string): ExpeditionProfile { if (!Object.prototype.hasOwnProperty.call(PAINT_NAMES, paint)) throw new Error("未知涂装"); return { ...profile, paint }; }
export function visitExpeditionNode(profile: ExpeditionProfile, next: ExpeditionNodeId): ExpeditionProfile {
  const def = EXPEDITION_NODES[next]; if (!def || def.battle) throw new Error("只能步行进入非战斗房间");
  if (profile.activeBattle) throw new Error("进行中的战斗结束前不能移动");
  if (!EXPEDITION_NODES[profile.current]?.choices.some((choice) => choice.next === next)) throw new Error("当前房间没有通往该地点的路径");
  const first = !profile.visitedNodes.includes(next);
  const add = first ? (def.discoveryMerit ?? 0) : 0;
  return { ...profile, merit: profile.merit + add, current: next, visitedNodes: first ? [...profile.visitedNodes, next] : profile.visitedNodes };
}
export function returnToEntry(profile: ExpeditionProfile): ExpeditionProfile { if (profile.activeBattle) throw new Error("进行中的战斗结束前不能移动"); return { ...profile, current: "entry" }; }
export function expeditionEnemyRoster(nodeId: ExpeditionNodeId): Roster<string> {
  const node = EXPEDITION_NODES[nodeId];
  if (!node?.battle) throw new Error("该节点没有敌人");
  const betaRoster = defaultBetaRoster();
  betaRoster.name = node.battle.enemyName;
  betaRoster.operatives = betaRoster.operatives.map((op) => ({ ...op, id: "exp-" + op.id }));
  return betaRoster;
}
export function planExpeditionBattle(profile: ExpeditionProfile, nodeId: ExpeditionNodeId, seed: string): PlannedExpeditionBattle {
  const node = EXPEDITION_NODES[nodeId]; const trimmed = seed.trim();
  if (!node?.battle) throw new Error("该节点没有敌人");
  if (profile.activeBattle) throw new Error("已有进行中的战斗，请先继续或结算");
  if (trimmed === "") throw new Error("战斗种子不能为空");
  const rank = expeditionRank(profile).rank; const bonus = { ...rankDef(rank).bonus }; const b = profile.attempts + 1;
  const active: ActiveExpeditionBattle = { battleId: `silent-${b}-${trimmed}`, nodeId, seed: trimmed, createdRank: rank, enemyName: node.battle.enemyName, snapshot: "" };
  const roles = Object.fromEntries(profile.roster.operatives.map((op) => [op.id, op.role]));
  const campaign: CampaignBattleContext = { version: 1, chapterId: EXPEDITION_CHAPTER_ID, nodeId, battleId: active.battleId, rank, bonus, roles, armor: armorForRoster(profile.roster), paint: profile.paint };
  const betaRoster = expeditionEnemyRoster(nodeId);
  return { profile: { ...profile, current: nodeId, attempts: b, activeBattle: active }, campaign, alphaRoster: structuredClone(profile.roster), betaRoster, seed: trimmed, enemyName: node.battle.enemyName };
}
export type ExpeditionOutcome = "win" | "draw" | "loss";
export function settleExpeditionBattle(profile: ExpeditionProfile, outcome: ExpeditionOutcome): ExpeditionProfile {
  if (outcome !== "win" && outcome !== "draw" && outcome !== "loss") throw new Error("未知战斗结果");
  const active = profile.activeBattle; if (!active) return profile;
  const node = EXPEDITION_NODES[active.nodeId]; const next = { ...profile }; delete next.activeBattle;
  if (outcome === "win") {
    if (!next.completedBattles.includes(active.battleId)) next.completedBattles = [...next.completedBattles, active.battleId];
    if (!next.completedNodes.includes(active.nodeId)) next.completedNodes = [...next.completedNodes, active.nodeId];
    if (!next.rewardedNodes.includes(active.nodeId)) { next.rewardedNodes = [...next.rewardedNodes, active.nodeId]; next.merit += node.victoryMerit ?? 0; }
    const dest = node.winNext ?? active.nodeId;
    if (EXPEDITION_NODES[dest]?.battle) throw new Error("胜利目标不应直接进入另一场战斗");
    next.current = dest;
    if (!next.visitedNodes.includes(dest)) { next.visitedNodes = [...next.visitedNodes, dest]; next.merit += EXPEDITION_NODES[dest]?.discoveryMerit ?? 0; }
  } else { next.merit = Math.max(0, next.merit); next.current = "entry"; }
  return next;
}
export function assertProfile(profile: ExpeditionProfile): void {
  const allowedKeys = ["version","rulesVersion","chapterId","name","merit","current","roster","paint","visitedNodes","completedNodes","rewardedNodes","completedBattles","attempts","activeBattle"];
  if (!profile || typeof profile !== "object" || profile.version !== 1 || profile.rulesVersion !== EXPEDITION_RULES_VERSION || profile.chapterId !== EXPEDITION_CHAPTER_ID) throw new Error("远征档案版本或章节不受支持");
  if (Object.keys(profile).some((k) => !allowedKeys.includes(k))) throw new Error("远征档案含未知字段");
  if (typeof profile.name !== "string" || !profile.name.trim()) throw new Error("远征名称无效");
  if (!Number.isInteger(profile.merit) || profile.merit < 0 || profile.merit > 1000000) throw new Error("战功数值无效");
  if (!EXPEDITION_NODES[profile.current]) throw new Error("远征节点不存在");
  if (!PAINT_NAMES[profile.paint]) throw new Error("涂装不受支持");
  for (const field of ["visitedNodes","completedNodes","rewardedNodes"] as const) { if (!Array.isArray(profile[field]) || new Set(profile[field]).size !== profile[field].length || profile[field].some((id) => !EXPEDITION_NODES[id as ExpeditionNodeId])) throw new Error("远征节点记录无效"); }
  if (!Array.isArray(profile.completedBattles) || profile.completedBattles.some((id) => typeof id !== "string") || new Set(profile.completedBattles).size !== profile.completedBattles.length) throw new Error("远征战斗记录无效");
  if (!Number.isInteger(profile.attempts) || profile.attempts < 0 || profile.attempts > 1000000) throw new Error("远征尝试次数无效");
  const rosterError = validateRoster(profile.roster); if (rosterError.length) throw new Error("远征名册无效：" + rosterError[0]);
  if (profile.roster.team !== "angels_of_death") throw new Error("远征档案只接受 Angels of Death 我方小队");
  const rank = expeditionRank(profile).rank; for (const op of profile.roster.operatives) { if (!roleUnlockedAt(op.role, rank)) throw new Error("档案中存在当前军阶未解锁的职责"); const armor = ROLE_ARMOR[op.role]; if (!armor || !isArmorClass(armor)) throw new Error("职责缺少动力甲型号"); }
  if (profile.activeBattle) { const a = profile.activeBattle; if (!EXPEDITION_NODES[a.nodeId]?.battle || typeof a.seed !== "string" || !a.seed.trim() || typeof a.battleId !== "string" || !a.battleId.trim() || typeof a.snapshot !== "string" || typeof a.enemyName !== "string") throw new Error("进行中的远征战斗记录无效"); if (a.createdRank !== rank) throw new Error("进行中的战斗军阶与档案不一致"); }
  if (profile.visitedNodes.includes("entry") === false) throw new Error("远征档案缺少入口记录");
  const isBattle = (id: ExpeditionNodeId) => !!EXPEDITION_NODES[id].battle;
  if (profile.visitedNodes.some(isBattle)) throw new Error("远征足迹包含战斗节点");
  if (profile.completedNodes.some((id) => !isBattle(id as ExpeditionNodeId)) || profile.rewardedNodes.some((id) => !isBattle(id as ExpeditionNodeId))) throw new Error("远征通关记录包含非战斗节点");
  if (profile.completedNodes.some((id) => !profile.rewardedNodes.includes(id)) || profile.rewardedNodes.some((id) => !profile.visitedNodes.includes(id) && !profile.completedNodes.includes(id))) throw new Error("远征通关与奖励记录不一致");
  if (new Set(profile.completedNodes).size !== new Set(profile.rewardedNodes).size) throw new Error("远征通关与奖励记录不一致");
  const expectedMerit = [...profile.visitedNodes].reduce((sum, id) => sum + (EXPEDITION_NODES[id].discoveryMerit ?? 0), 0) + [...profile.rewardedNodes].reduce((sum, id) => sum + (EXPEDITION_NODES[id].victoryMerit ?? 0), 0);
  if (profile.merit !== expectedMerit) throw new Error("战功与已记录的探索和首次通关不一致");
  if (profile.completedBattles.length > profile.attempts) throw new Error("战斗记录多于尝试次数");
  if (profile.completedNodes.length > profile.completedBattles.length) throw new Error("胜利节点缺少战斗结算依据");
  if (profile.activeBattle) {
    const a = profile.activeBattle; const ahead = EXPEDITION_NODES[a.nodeId]?.battle;
    if (!ahead || profile.current !== a.nodeId || a.createdRank !== expeditionRank(profile).rank || a.enemyName !== ahead.enemyName || a.battleId !== `silent-${profile.attempts}-${a.seed}` || profile.completedBattles.includes(a.battleId)) throw new Error("进行中的远征战斗引用不一致");
  } else if (!profile.visitedNodes.includes(profile.current)) throw new Error("当前房间与远征足迹不一致");
}

export function parseExpeditionProfile(raw: string): { ok: true; profile: ExpeditionProfile } | { ok: false; error: string } {
  try { const value = JSON.parse(raw) as ExpeditionProfile; assertProfile(value); return { ok: true, profile: value }; } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
}
export function rankArmorSummary(profile: ExpeditionProfile): { id: string; role: string; armor: AstartesArmorClass }[] { return profile.roster.operatives.map((op) => ({ id: op.id, role: op.role, armor: ROLE_ARMOR[op.role]! })); }
export { EXPEDITION_RANKS, PAINT_NAMES, ROLE_TIER };
