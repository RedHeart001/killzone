import type { BattleResult, GameState, TeamId } from "./types";

/** 首版全灭决斗规则版本。只允许显式匹配此版本，未知版本拒绝。 */
export const ELIMINATION_RULE_VERSION = 1 as const;

export interface EliminationRules {
  version: typeof ELIMINATION_RULE_VERSION;
}

/** 仍可行动的己方干员：已经部署且伤口 > 0。失能者会从 operatives 移入 casualties。 */
export function eliminationSurvivors(state: GameState, team: TeamId): number {
  return state.operatives.filter(
    (op) => op.team === team && op.deployed && op.woundsCurrent > 0,
  ).length;
}

/** 名册中尚未失能的人数；供界面显示，部署前也有意义，不参与终局判定。 */
export function eliminationRosterSurvivors(state: GameState, team: TeamId): number {
  return state.operatives.filter((op) => op.team === team && op.woundsCurrent > 0).length;
}

export type EliminationVerdict = { outcome: "win" | "draw"; winner: TeamId | null } | null;

/** null 表示尚未决出；一方无人为胜，双方同时无人为平局。 */
export function eliminationVerdict(state: GameState): EliminationVerdict {
  const alive = state.teams.filter((team) => eliminationSurvivors(state, team) > 0);
  if (alive.length === state.teams.length) return null;
  if (alive.length === 0) return { outcome: "draw", winner: null };
  // 双人模式恰有一方仍可行动；若导入状态多队，未全灭不算胜。
  if (state.teams.length === 2 && alive.length === 1) return { outcome: "win", winner: alive[0]! };
  return null;
}

/** 终局结果；vp 字段为兼容旧报告保留且不使用。 */
export function computeEliminationResult(state: GameState): BattleResult {
  const verdict = eliminationVerdict(state);
  if (!verdict) throw new Error("全灭决斗尚未达到终局：仍有可行动干员或不是双人局");
  const vp: Record<TeamId, number> = {};
  for (const team of state.teams) vp[team] = state.vp[team] ?? 0;
  return {
    ...verdict,
    vp,
    tp: state.tp,
    basis: "elimination",
    eliminationRuleVersion: ELIMINATION_RULE_VERSION,
  };
}

/** 还有其他响应窗口 / 待完成动作时不能封存终局。 */
export function eliminationResolutionPending(state: GameState): boolean {
  return (
    state.pendingDevastatingOnslaught !== undefined ||
    state.pendingRollWindow !== undefined ||
    state.pendingUnendingBloodshed !== undefined ||
    state.pendingTiltingShields !== undefined ||
    state.pendingWrathOfVengeance !== undefined ||
    state.wrathExtraAction !== undefined ||
    state.pendingMove !== null ||
    state.guardWindow !== null
  );
}
