import { camoCloakGrantsStealthy } from "./abilities";
import type { ActionKind, Weapon } from "./types";

/**
 * Angels of Death 的 Chapter Tactics（[AOD] p.4–5）引擎侧标识与判定口径。
 *
 * - 取值与原文由数据层登记（`src/data/angelsOfDeath.ts` 的 `AOD_CHAPTER_TACTICS`）；
 *   这里只放引擎 id 与「对结算的影响」的纯函数，不复述数值。
 * - 选择结果落在 `Operative.chapterTactics`（可选数组；缺省不写 ⇒ 旧状态哈希不变）。
 * - 分阶段接入（rules-notes §48/§49/§50/§54）：
 *   Stage 43 接入 AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST（前半 Saturate）/ HARDY；
 *   Stage 44 接入 DUELLER / RESOLUTE / MOBILE；
 *   Stage 45 接入 STEALTHY（8 项全部接入）；
 *   Stage 49 接入 SIEGE SPECIALIST 后半「敌方不能 assist」（assist.ts / combat.ts）。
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

/**
 * Chapter Tactic 判定只需要「选了哪些战规」与「本次激活做过哪些动作」。
 * 结构类型：引擎的 `Operative`（actionsUsed 是 Set）与 AI 观测的 `OperativeView`/`EnemyView`
 * （actionsUsed 是数组或缺省）都能直接传入，不用复制判定口径。
 */
export interface ChapterTacticSubject {
  chapterTactics?: readonly string[];
  actionsUsed?: ReadonlySet<ActionKind> | readonly ActionKind[];
  /** 数据卡关键词（Stage 67 §73：CAMO CLOAK 视为拥有 STEALTHY Chapter Tactic）。 */
  keywords?: readonly string[];
}

function hasUsedAction(actionsUsed: ChapterTacticSubject["actionsUsed"], kind: ActionKind): boolean {
  if (actionsUsed === undefined) return false;
  if (typeof (actionsUsed as { has?: unknown }).has === "function") {
    return (actionsUsed as ReadonlySet<ActionKind>).has(kind);
  }
  return (actionsUsed as readonly ActionKind[]).includes(kind);
}

/** 该干员是否选了某个 Chapter Tactic。 */
export function hasChapterTactic(op: ChapterTacticSubject, id: ChapterTacticId): boolean {
  return op.chapterTactics?.includes(id) === true;
}

/**
 * [AOD] p.4 AGGRESSIVE：「This operative's melee weapons have the Rending weapon rule.」
 * 近战武器视为带 Rending（不改写武器数据）。
 */
export function tacticGrantsRending(op: ChapterTacticSubject, weapon: Weapon): boolean {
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
 * 观测层敌方视图没有 actionsUsed（公开信息不含）时按「未做过这些移动」处理（轻度高估）。
 */
export function tacticGrantsSharpshooter(op: ChapterTacticSubject, weapon: Weapon): boolean {
  if (!hasChapterTactic(op, "sharpshooter")) return false;
  if (weapon.kind !== "ranged") return false;
  if (!BOLT_WEAPON_NAME.test(weapon.name)) return false;
  return !SHARPSHOOTER_BLOCKING_MOVES.some((kind) => hasUsedAction(op.actionsUsed, kind));
}

/**
 * [AOD] p.4 DUELLER（p.10 勘误版）：「Whenever this operative is fighting or retaliating, each of
 * your normal successes can block one unresolved critical success (unless the enemy operative's
 * weapon has the Brutal weapon rule).」近战/反击时 normal 可以 1 挡 1 挡掉 critical。
 */
export function tacticGrantsDueller(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "dueller");
}

/**
 * [AOD] p.4 RESOLUTE（p.10 勘误版）：「You can ignore any changes to this operative's APL stat and
 * it isn't affected by enemy operatives' Shock weapon rule.」
 */
export function tacticIgnoresAplChanges(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "resolute");
}

/**
 * [AOD] p.5 STEALTHY：「Whenever an operative is shooting this operative, if you can retain any cover
 * saves, you can retain one additional cover save, or you can retain one cover save as a critical
 * success instead. This isn't cumulative with improved cover saves from Vantage terrain.」
 * 引擎固定策略：保留 1 枚 cover save 作为 critical success（见 combat.ts rollDefenceDice）。
 *
 * Stage 67 §73：CAMO CLOAK（[AOD] p.3）视为「This operative has the Stealthy CHAPTER TACTIC」，
 * 因此即使未手动选择 STEALTHY 也按本判定生效（是否两项同时用见 camoCloakDoublesStealthyCoverSave）。
 */
export function tacticStealthyCoverSave(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "stealthy") || camoCloakGrantsStealthy(op);
}

/** [AOD] p.5 MOBILE 前半：Fall Back 少花 1AP。 */
export function tacticReducesFallBackAp(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "mobile");
}

/** [AOD] p.5 MOBILE 后半：可在敌方 control range 内 Charge，并可离开其 control range。 */
export function tacticAllowsChargeInControlRange(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "mobile");
}

/**
 * [AOD] p.5 SIEGE SPECIALIST 前半：「This operative's ranged weapons have the Saturate weapon rule.」
 */
export function tacticGrantsSaturate(op: ChapterTacticSubject, weapon: Weapon): boolean {
  return weapon.kind === "ranged" && hasChapterTactic(op, "siege_specialist");
}

/**
 * [AOD] p.5 SIEGE SPECIALIST 后半：「Whenever this operative is fighting or retaliating,
 * enemy operatives cannot assist.」（Stage 49 §54 接入 Fight assist 机制，判定见 assist.ts。）
 */
export function tacticBlocksEnemyAssist(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "siege_specialist");
}

/**
 * [AOD] p.5 HARDY：「Whenever an operative is shooting this operative, defence dice results of
 * 5+ are critical successes.」（p.9 勘误：Hardy 回退到本句，未被其它文本替换。）
 */
export function tacticHardyCritOnFive(op: ChapterTacticSubject): boolean {
  return hasChapterTactic(op, "hardy");
}
