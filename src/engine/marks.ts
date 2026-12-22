import { baseGap } from "../geometry";
import type { Operative, Weapon } from "./types";
import { hasRule } from "./weapons";

/**
 * Marks of Chaos（[LG] p.4–5）：
 * 只有 LEGIONARY 干员按自身 Mark 关键词获得对应被动；正常军表恰好带一个 Mark。
 * 所有函数都是纯读取；武器修正返回临时副本，不修改武器数据或状态。
 */
export const MARK_OF_CHAOS_KEYWORDS = [
  "KHORNE",
  "NURGLE",
  "SLAANESH",
  "TZEENTCH",
  "UNDIVIDED",
] as const;

export type MarkOfChaosKeyword = (typeof MARK_OF_CHAOS_KEYWORDS)[number];

/** 干员当前生效的 Mark；非 LEGIONARY 或没有 Mark 关键词时返回 null。 */
export function markOfChaos(op: Operative): MarkOfChaosKeyword | null {
  if (!op.keywords.includes("LEGIONARY")) return null;
  for (const keyword of op.keywords) {
    if ((MARK_OF_CHAOS_KEYWORDS as readonly string[]).includes(keyword)) {
      return keyword as MarkOfChaosKeyword;
    }
  }
  return null;
}

function addRuleIfMissing(weapon: Weapon, type: "severe" | "ceaseless"): Weapon {
  if (hasRule(weapon, type)) return weapon;
  return { ...weapon, rules: [...weapon.rules, { type }] };
}

/**
 * 结算攻击骰前给武器副本追加 Mark 被动：
 * - KHORNE Wrathful Onslaught（[LG] p.4）：近战武器 Severe；
 * - TZEENTCH Empyreal Guidance（[LG] p.5）：远程武器 Severe；
 * - UNDIVIDED Vicious Reavers（[LG] p.5）：对 6" 内敌方干员射击/战斗/反击时武器 Ceaseless。
 *   target 为该次攻击序列的对手（射击时为当前目标；Blast/Torrent 次要目标逐个判断）。
 *   距离按基座间距（最近点）≤ 6"。
 */
export function markAttackWeapon(
  op: Operative,
  weapon: Weapon,
  target: Operative,
): Weapon {
  const mark = markOfChaos(op);
  if (mark === null) return weapon;
  let current = weapon;
  if (mark === "KHORNE" && weapon.kind === "melee") {
    current = addRuleIfMissing(current, "severe");
  } else if (mark === "TZEENTCH" && weapon.kind === "ranged") {
    current = addRuleIfMissing(current, "severe");
  } else if (mark === "UNDIVIDED" && baseGap(op, target) <= 6) {
    current = addRuleIfMissing(current, "ceaseless");
  }
  return current;
}

/** SLAANESH Unnatural Agility（[LG] p.5）：Add 1" to this operative's Move stat. */
export function markMoveBonusIn(op: Operative): number {
  return markOfChaos(op) === "SLAANESH" ? 1 : 0;
}
