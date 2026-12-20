import { tacticBlocksEnemyAssist } from "./chapterTactics";

/**
 * Fight assist 判定（Stage 49，rules-notes §54）。
 *
 * 规则原文（Wahapedia KT3 Core Rules › Fight › 3. Roll Attack Dice，`[W-CR]` 二手转录，
 * 待官方核心书 PDF 页码核对）：
 * 「While a friendly operative is assisted by other friendly operatives, improve the Hit stat of
 * its melee weapons by 1 for each doing so. For a friendly operative to assist them, it must be
 * within control range of the enemy operative in that fight and not within control range of
 * another enemy operative.」
 *
 * 引擎与 AI 共用这里的计数口径；「在 control range 内」的几何判定由调用方注入
 * （引擎用 `inControlRange`，AI 用 `inControlRangeAt`）。
 */
export interface AssistSubject {
  id: string;
  team: string;
  /** 未部署的干员不能 assist（缺省视为已部署，便于结构类型复用）。 */
  deployed?: boolean;
  woundsCurrent: number;
  chapterTactics?: readonly string[];
  keywords?: readonly string[];
}

function hasButcherKeyword(op: AssistSubject): boolean {
  return op.keywords?.some((k) => k.toUpperCase() === "BUTCHER") === true;
}

/**
 * 该干员在 Fight 中是否禁止敌方 assist：
 * - [AOD] p.5 SIEGE SPECIALIST 后半（Chapter Tactics `siege_specialist`，已有状态字段）；
 * - [LG] p.2 Legionary Butcher · Devastating Onslaught 第一条「Whenever this operative is
 *   fighting or retaliating, enemy operatives cannot assist.」
 *
 * Butcher 从既有 `keywords`（数据卡关键词 `BUTCHER`）派生而不新增 Operative 字段：
 * 冻结旧回放（Stage 11–15）的军表含 `a-butcher`，新增字段会改变其状态哈希（§54）。
 */
export function blocksEnemyAssist(op: AssistSubject): boolean {
  return tacticBlocksEnemyAssist(op) || hasButcherKeyword(op);
}

/**
 * 统计能 assist `assisted` 的友方干员数（`assisted` 为本次 Fight 的攻击方或防守方，
 * `opponent` 为本次 Fight 的另一方）。
 *
 * 口径（§54）：
 * - 助手必须与 `assisted` 同队、已部署、未失能（`woundsCurrent > 0`）；
 * - 助手必须在 `opponent` 的 control range 内；
 * - 助手不得在「除 `opponent` 外任何其他敌方干员」的 control range 内；
 * - 若 `opponent` 具有「敌方不能 assist」规则，则返回 0（自身一方的助手不受影响）；
 * - 不看 order / activationState / 是否 expended（规则原文没有此类限制）。
 */
export function countAssistingOperatives<O extends AssistSubject>(
  all: readonly O[],
  assisted: O,
  opponent: O,
  inControlRange: (a: O, b: O) => boolean,
): number {
  if (blocksEnemyAssist(opponent)) return 0;
  let count = 0;
  for (const candidate of all) {
    if (candidate.id === assisted.id || candidate.id === opponent.id) continue;
    if (candidate.team !== assisted.team) continue;
    if (candidate.deployed === false || candidate.woundsCurrent <= 0) continue;
    if (!inControlRange(candidate, opponent)) continue;
    const inOtherEnemyControlRange = all.some(
      (other) =>
        other.id !== candidate.id &&
        other.id !== opponent.id &&
        other.team !== candidate.team &&
        other.deployed !== false &&
        other.woundsCurrent > 0 &&
        inControlRange(candidate, other),
    );
    if (inOtherEnemyControlRange) continue;
    count++;
  }
  return count;
}
