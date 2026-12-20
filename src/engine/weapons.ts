import { isInjured } from "./engine";
import { implacableIgnoresInjured } from "./ploys";
import type { RuleParams } from "./params";
import type { GameState, MoveActionKind, Operative, Weapon, WeaponRule } from "./types";

/**
 * 武器规则的纯函数助手（不依赖 GameState）。
 * 每条规则的口径都来自 [LR] p.2–3 与 [UL] p.3 的修订，见 rules-notes §7。
 */

export const MOVE_ACTION_KINDS: readonly MoveActionKind[] = ["reposition", "dash", "fall_back", "charge"];

export function isMoveActionKind(kind: string): kind is MoveActionKind {
  return (MOVE_ACTION_KINDS as readonly string[]).includes(kind);
}

export function rulesOfType<T extends WeaponRule["type"]>(
  weapon: Weapon,
  type: T,
): Extract<WeaponRule, { type: T }>[] {
  return weapon.rules.filter((r): r is Extract<WeaponRule, { type: T }> => r.type === type);
}

export function hasRule(weapon: Weapon, type: WeaponRule["type"]): boolean {
  return weapon.rules.some((r) => r.type === type);
}

/** 汇总某种带 x 数值的规则（Piercing / Piercing Crits / Limited / Devastating）。 */
export function ruleSum(weapon: Weapon, type: "piercing" | "piercing_crits" | "limited" | "devastating"): number {
  let sum = 0;
  for (const r of weapon.rules) {
    if (r.type === type) sum += r.x;
  }
  return sum;
}

/**
 * Accurate x 的合并口径：[LR] p.3「If a weapon has more than one instance of
 * Accurate x, you can treat it as one instance of Accurate 2 instead」。
 */
export function accurateRetainCount(weapon: Weapon): number {
  const list = rulesOfType(weapon, "accurate");
  if (list.length === 0) return 0;
  if (list.length >= 2) return 2;
  return list[0]!.x;
}

/** Lethal x+ 的阈值；多个取最低（最容易触发）。无则 null。 */
export function lethalThreshold(weapon: Weapon): number | null {
  const list = rulesOfType(weapon, "lethal");
  if (list.length === 0) return null;
  return Math.min(...list.map((r) => r.x));
}

/**
 * Condensed Environment（[TW] p.7）的触发条件：
 * 带 Blast、Torrent 和/或 x" Devastating（必须有距离要求的 Devastating）。
 * 注意不带距离的 Devastating（如 Meltagun 的 Devastating 4）不触发。
 */
export function hasCondensedTrigger(weapon: Weapon): boolean {
  return (
    hasRule(weapon, "blast") ||
    hasRule(weapon, "torrent") ||
    weapon.rules.some((r) => r.type === "devastating" && r.distanceIn !== undefined && r.distanceIn !== null)
  );
}

/** 生效的 Lethal 阈值：合并武器自带 Lethal 与 Condensed Environment 赋予的 Lethal 5+（取最低）。 */
export function effectiveLethalThreshold(weapon: Weapon, params: RuleParams): number | null {
  const own = lethalThreshold(weapon);
  if (!params.condensedEnvironment || !hasCondensedTrigger(weapon)) return own;
  return own === null ? 5 : Math.min(own, 5);
}

/**
 * Breach 减费用的数据卡词（[TW] p.4）：
 * 「has the word(s) 'breach marker', 'grenadier' or 'mine' on its datacard」。
 * `keywords` 按词/短语归一化后整词匹配；'mine' 不会命中 'minefield'。
 */
export function hasBreachDiscountKeyword(op: Operative): boolean {
  const text = op.keywords
    .join(" ")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
  return /\bBREACH MARKER\b/.test(text) || /\bGRENADIER\b/.test(text) || /\bMINE\b/.test(text);
}

/**
 * 武器是否赋予 Breach 减费（[TW] p.4）：
 * 带 Piercing 2 或 Piercing Crits 2，且该武器不带 Blast / Torrent（任一即排除）。
 * 只看数据卡上是否拥有该规则，不因 Limited 耗尽而失效。
 */
export function weaponGrantsBreachDiscount(weapon: Weapon): boolean {
  if (hasRule(weapon, "blast") || hasRule(weapon, "torrent")) return false;
  return (
    weapon.rules.some((r) => r.type === "piercing" && r.x === 2) ||
    weapon.rules.some((r) => r.type === "piercing_crits" && r.x === 2)
  );
}

/** 干员能否以减费 AP 执行 Breach（数据卡词或任一武器满足条件）。[TW] p.4 */
export function grantsBreachDiscount(op: Operative): boolean {
  return hasBreachDiscountKeyword(op) || op.weapons.some(weaponGrantsBreachDiscount);
}

/**
 * 生效的 Hit 值：Injured（剩余伤口 < 起始一半）时 Hit 变差 1（[LR] p.2）。
 * extraWorsen 留给阵营/ploy 修正；extraImprove 为 Fight assist 数（Stage 49 §54；
 * 每名助手 Hit 改善 1，按规则原文线性叠加）。
 */
export function effectiveHitStat(
  op: Operative,
  weapon: Weapon,
  params: RuleParams,
  extraWorsen = 0,
  extraImprove = 0,
  state?: GameState,
): number {
  const injuredPenalty =
    isInjured(op) && !implacableIgnoresInjured(state, op) ? params.injured.hitPenalty : 0;
  return weapon.hit + injuredPenalty + extraWorsen - extraImprove;
}

/** 带 x 数值的范围型规则 BLAST / TORRENT 的最大值；无该规则返回 null。 */
export function rangeRuleOf(weapon: Weapon, type: "blast" | "torrent"): number | null {
  const list = rulesOfType(weapon, type);
  if (list.length === 0) return null;
  return Math.max(...list.map((r) => r.x));
}

/** Limited x 的总次数（0 = 无 Limited）。 */
export function limitedUsesOf(weapon: Weapon): number {
  return ruleSum(weapon, "limited");
}

/** 该干员是否还有这件武器的使用次数（Limited x 用完则不再拥有它）。 */
export function weaponAvailable(op: Operative, weapon: Weapon): boolean {
  const limit = limitedUsesOf(weapon);
  if (limit <= 0) return true;
  return (op.weaponUses[weapon.id] ?? 0) < limit;
}

/**
 * 选武器：显式 weaponId 必须存在、类型正确且未耗尽 Limited；
 * 未指定时取该类型第一件可用武器。
 */
export function pickWeapon(op: Operative, kind: Weapon["kind"], weaponId?: string): Weapon | null {
  if (weaponId !== undefined) {
    const w = op.weapons.find((x) => x.id === weaponId && x.kind === kind);
    return w && weaponAvailable(op, w) ? w : null;
  }
  return op.weapons.find((w) => w.kind === kind && weaponAvailable(op, w)) ?? null;
}

/** Heavy 规则本体（没有则 undefined）。 */
export function heavyRuleOf(weapon: Weapon): Extract<WeaponRule, { type: "heavy" }> | undefined {
  return rulesOfType(weapon, "heavy")[0];
}

/**
 * Heavy 的「移动后不能用」部分：
 * [UL] p.3「cannot use this weapon in an activation or counteraction in which it moved」；
 * Heavy (x only) 时，只有该 move action 被允许（[LR] p.3）。
 * 反制只有单个动作，选中时还没移动，故直接放行。
 */
export function heavyAllowsUse(counteracting: boolean, op: Operative, weapon: Weapon): boolean {
  const heavy = heavyRuleOf(weapon);
  if (!heavy) return true;
  if (counteracting) return true;
  const moved = [...op.actionsUsed].filter(isMoveActionKind);
  if (moved.length === 0) return true;
  if (!heavy.only || heavy.only.length === 0) return false;
  return moved.every((m) => heavy.only!.includes(m));
}

/**
 * Heavy 的「用过不能移动」部分：
 * 本次激活/反制中用过带 Heavy 的武器后，除 Heavy (x only) 允许的动作外不能再移动。
 */
export function heavyBlocksMove(op: Operative, moveKind: MoveActionKind): boolean {
  return op.weaponsUsed.some((id) => {
    const w = op.weapons.find((x) => x.id === id);
    if (!w) return false;
    const heavy = heavyRuleOf(w);
    if (!heavy) return false;
    return !(heavy.only?.includes(moveKind));
  });
}
