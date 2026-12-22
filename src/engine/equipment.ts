import type { RuleParams } from "./params";
import type { GameState, Operative, RollWindowAttackPool, TeamId } from "./types";

/**
 * 装备规则引擎侧判定（Stage 66 §72；数据原文登记在 `src/data/equipment.ts`）。
 *
 * 引擎不 import 数据层：按装备 id 读取 `GameState.equipment` / `equipmentUsedThisTp`。
 * 三项「每 TP 一次」的装备（Purity Seals / Tilting Shields / Auspex）共用
 * `equipmentUsedThisTp` 记录；Chapter Reliquaries 为常驻被动，不写使用记录。
 */

/** AUSPEX（[AOD] p.8）生效半径：该 AOD 干员 8″ 内敌方干员不能被遮蔽。 */
export const AUSPEX_RANGE_IN = 8;

/** 该阵营是否装备了某装备选项。 */
export function teamHasEquipment(state: GameState, team: TeamId, equipmentId: string): boolean {
  return (state.equipment?.[team] ?? []).includes(equipmentId);
}

/** 该阵营本 TP 是否已经使用过该装备的「每 TP 一次」效果。 */
export function equipmentUsedThisTp(
  state: GameState,
  team: TeamId,
  equipmentId: string,
): boolean {
  return (state.equipmentUsedThisTp?.[team] ?? []).includes(equipmentId);
}

/** 记录该阵营本 TP 已使用某装备（首次使用时写全队键；旧状态不写）。 */
export function markEquipmentUsedThisTp(state: GameState, team: TeamId, equipmentId: string): void {
  const previous = state.equipmentUsedThisTp;
  const updated: Record<string, string[]> = {};
  for (const t of state.teams) updated[t] = [...(previous?.[t] ?? [])];
  if (!updated[team]!.includes(equipmentId)) updated[team] = [...(updated[team] ?? []), equipmentId];
  state.equipmentUsedThisTp = updated;
}

/**
 * PURITY SEALS（[AOD] p.7，Stage 66 §72）：
 * 「Once per turning point, when a friendly ANGEL OF DEATH operative is shooting, fighting or
 *  retaliating, if you roll two or more fails, you can discard one of them to retain another as
 *  a normal success instead.」
 *
 * 口径（与 Indomitus 等既有「can」自动结算一致）：攻击骰（Shoot 攻击骰 / Fight 攻击方 fighting
 * 或防守方 retaliating 的攻击骰）最终确定（CR 窗口关闭后）时，若骰池中 fail ≥ 2，则自动弃 1 fail、
 * 把另 1 fail 保留为 normal success（骰子标记 converted，2+ fail 条件按当前骰面实时判定）。
 * 每队每 TP 一次（写入 `equipmentUsedThisTp`）；不影响防御骰。
 */
export function applyPuritySealsToAttackPool(
  state: GameState,
  op: Operative,
  pool: RollWindowAttackPool,
): boolean {
  if (!op.keywords.includes("ANGEL OF DEATH")) return false;
  if (!teamHasEquipment(state, op.team, "purity_seals")) return false;
  if (equipmentUsedThisTp(state, op.team, "purity_seals")) return false;
  const fails = pool.dice.filter((d) => d.state === "fail" && d.converted !== true);
  if (fails.length < 2) return false;
  const retained = fails[0]!;
  retained.state = "normal";
  retained.converted = true;
  markEquipmentUsedThisTp(state, op.team, "purity_seals");
  return true;
}

/**
 * CHAPTER RELIQUARIES（[AOD] p.8，Stage 66 §72）：
 * 「You can use the Wrath of Vengeance firefight ploy for 0CP if the specified friendly operative
 *  has any Engage order.」
 * 在 Wrath of Vengeance 的响应窗口内，若反制的 ANGEL OF DEATH 干员为 Engage order 且该阵营已装备
 * 本项，则该次 firefight_ploy 的 CP 成本为 0（仍写 `firefightPloysUsed`、仍受每 TP 每方一次限制）。
 */
export function wrathOfVengeanceCpCost(state: GameState, params: RuleParams): number {
  const pending = state.pendingWrathOfVengeance;
  if (!pending) return params.ployCostCp;
  const op = state.operatives.find((o) => o.id === pending.operativeId);
  if (!op) return params.ployCostCp;
  if (!op.keywords.includes("ANGEL OF DEATH")) return params.ployCostCp;
  if (!teamHasEquipment(state, pending.team, "chapter_reliquaries")) return params.ployCostCp;
  return op.order === "engage" ? 0 : params.ployCostCp;
}
