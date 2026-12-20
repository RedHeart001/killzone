import type { ActionKind, Operative, Weapon } from "./types";
import { accurateRetainCount } from "./weapons";

/**
 * Angels of Death 的 Chapter Tactics（[AOD] p.4–5）引擎侧标识与判定口径。
 *
 * - 取值与原文由数据层登记（`src/data/angelsOfDeath.ts` 的 `AOD_CHAPTER_TACTICS`）；
 *   这里只放引擎 id 与「对结算的影响」的纯函数，不复述数值。
 * - 选择结果落在 `Operative.chapterTactics`（可选数组；缺省不写 ⇒ 旧状态哈希不变）。
 * - 分阶段接入（rules-notes §48/§49）：
 *   已接入 AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST（前半 Saturate）/ HARDY；
 *   DUELLER / RESOLUTE / STEALTHY / MOBILE 与 SIEGE SPECIALIST 的「敌方不能 assist」半边尚未接入
 *   （id 已登记、可被快照校验接受，但不产生效果）。
 */
export const CHAPTER_TACTIC_IDS = [
  "aggressive",
  "dueller",
  "resolute",
  "stealthy",
  "mobile",
  "hardy",
  "sharpshooter",
  "siege_specialist",
] as const;
export type ChapterTacticId = (typeof CHAPTER_TACTIC_IDS)[number];

export function isChapterTacticId(value: unknown): value is ChapterTacticId {
  return typeof value === "string" && (CHAPTER_TACTIC_IDS as readonly string[]).includes(value);
}

/** 该干员是否选了某个 Chapter Tactic。 */
export function hasChapterTactic(op: Operative, id: ChapterTacticId): boolean {
  return op.chapterTactics?.includes(id) === true;
}

/**
 * [AOD] p.4 AGGRESSIVE：「This operative's melee weapons have the Rending weapon rule.」
 * 近战武器视为带 Rending（不改写武器数据）。
 */
export function tacticGrantsRending(op: Operative, weapon: Weapon): boolean {
  return weapon.kind === "melee" && hasChapterTactic(op, "aggressive");
}

/** bolt 武器 = 名字含 "bolt" 的远程武器（[AOD] p.4「bolt weapon」定义）。 */
const BOLT_WEAPON_NAME = /bolt/i;

/** 本次激活已做过会影响 SHARPSHOOTER 的移动动作。 */
const SHARPSHOOTER_BLOCKING_MOVES: readonly ActionKind[] = ["charge", "fall_back", "reposition"];

/**
 * [AOD] p.5 SHARPSHOOTER（p.10 勘误版）：「Whenever this operative is shooting during an activation
 * in which it hasn't performed the Charge, Fall Back or Reposition action, its bolt weapons have
 * the Accurate 1 and Severe weapon rules.」
 * 只看本次激活已执行的动作（`actionsUsed`；激活开始时由引擎清空）。
 */
export function tacticGrantsSharpshooter(op: Operative, weapon: Weapon): boolean {
  if (!hasChapterTactic(op, "sharpshooter")) return false;
  if (weapon.kind !== "ranged") return false;
  if (!BOLT_WEAPON_NAME.test(weapon.name)) return false;
  return !SHARPSHOOTER_BLOCKING_MOVES.some((kind) => op.actionsUsed.has(kind));
}

/**
 * SHARPSHOOTER 带来的额外 Accurate 1，与武器自带 Accurate 合并：
 * [LR] p.3「多个 Accurate x 可视为 Accurate 2」——无自带 Accurate 时保留 1 颗；
 * 已有 Accurate 时按 2 与自带取较好者（自带 Accurate 3 不因叠加变差）。
 */
export function effectiveAccurateRetain(op: Operative, weapon: Weapon): number {
  const base = accurateRetainCount(weapon);
  if (!tacticGrantsSharpshooter(op, weapon)) return base;
  return base === 0 ? 1 : Math.max(base, 2);
}

/**
 * [AOD] p.5 SIEGE SPECIALIST 前半：「This operative's ranged weapons have the Saturate weapon rule.」
 * （后半「Whenever this operative is fighting or retaliating, enemy operatives cannot assist」
 * 因引擎尚无 assist 机制未接入，见 rules-notes §48.5。）
 */
export function tacticGrantsSaturate(op: Operative, weapon: Weapon): boolean {
  return weapon.kind === "ranged" && hasChapterTactic(op, "siege_specialist");
}

/**
 * [AOD] p.5 HARDY：「Whenever an operative is shooting this operative, defence dice results of
 * 5+ are critical successes.」（p.9 勘误：Hardy 回退到本句，未被其它文本替换。）
 */
export function tacticHardyCritOnFive(op: Operative): boolean {
  return hasChapterTactic(op, "hardy");
}
