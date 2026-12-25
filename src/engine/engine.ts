import { baseGap, distancePointToSegment, pointInPolygon, visibilityRatio } from "../geometry";
import {
  eliminationCoverProfile,
  eliminationIsObscured,
  eliminationIsVisible,
} from "./eliminationArena";
import type { Obstacle } from "../geometry";
import { accessPointWalls } from "./access";
import {
  approvedOpsActivationGate,
  enterApprovedOpsTurningPoint,
  refreshApprovedOpsControllers,
  settleApprovedOpsTurnEnd,
} from "./approvedOps";
import {
  doctrineWarfareDoctrines,
  doctrineWarfareUsed,
  hasAodAbility,
  hasLegionaryAbility,
  heroicLeaderUsedThisTp,
  opticsActiveFor,
} from "./abilities";
import { stateHash } from "./canonical";
import {
  computeEliminationResult,
  eliminationResolutionPending,
  eliminationVerdict,
} from "./elimination";
import { tacticIgnoresAplChanges } from "./chapterTactics";
import { AUSPEX_RANGE_IN, equipmentUsedThisTp, teamHasEquipment, wrathOfVengeanceCpCost } from "./equipment";
import { MARK_OF_CHAOS_KEYWORDS, markOfChaos } from "./marks";
import type { RuleParams } from "./params";
import { adaptiveTacticsError, markMovedThisTp, revertAdaptiveTactics } from "./ploys";
import { teleportPadControlRangeLink } from "./teleport";
import type {
  Action,
  ActionCost,
  ActionKind,
  BattleResult,
  CombatDoctrineId,
  Context,
  CpReason,
  GameState,
  HeroicLeaderOption,
  ObjectiveState,
  Operative,
  Point,
  ReplayStep,
  TeamId,
  VpReason,
} from "./types";

/**
 * 引擎核心：纯函数状态机（v4 §3.1）。
 *
 * 三条不可越界的纪律都在这里，而不是散落在各个动作里：
 * 1. 合法性由引擎判定，AI 与人类走同一个入口；
 * 2. 成本只在 apply 成功之后才扣——动作中途废掉就整份丢弃新状态，AP/CP 自然没扣；
 * 3. apply 不改旧状态。克隆 + 返回新对象，回放与分支搜索才有意义。
 */

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function findOperative(state: GameState, id: string): Operative | undefined {
  return state.operatives.find((o) => o.id === id);
}

/** Hivestorm TP3 Shockwave token 状态名（[HG] p.2；存入 Operative.statuses）。 */
export const SHOCKWAVE_TOKEN = "shockwave_token";

/**
 * 带 Shockwave token 的友方能否行动：需等所有「不带 token 的友方」都 expended。
 * 只检查同队、已部署、存活、未 expended 且不带 token 的 operative（[HG] p.2）。
 */
export function shockwaveBlocks(state: GameState, op: Operative): boolean {
  if (!op.statuses.has(SHOCKWAVE_TOKEN)) return false;
  return state.operatives.some(
    (o) =>
      o.team === op.team &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      !o.statuses.has(SHOCKWAVE_TOKEN) &&
      o.activationState !== "expended",
  );
}

/** Injured：剩余伤口少于起始值的一半（[LR] p.2）。 */
export function isInjured(op: Operative): boolean {
  return op.woundsCurrent < op.woundsMax / 2;
}

/**
 * 生效 APL：Stun 期间 −1（[LR] p.3），并叠加临时 APL 减少（如 Breach，[TW] p.4）
 * 与 Mutability and Change 的本次激活 +1（[LG] p.7, p.11）。名字类规则可再叠加其他修正；下限 0。
 * Chapter Tactic RESOLUTE（[AOD] p.4）：忽略任何对 APL 属性的改动（Stun、aplPenalties 与 APL 加成都不计）。
 */
export function effectiveApl(op: Operative): number {
  if (tacticIgnoresAplChanges(op)) return Math.max(0, op.aplBase);
  const bonus = (op.aplBonusThisActivation ?? 0) + (op.aplBonusThisTp ?? 0);
  const penalty = op.aplPenalties.reduce((sum, p) => sum + p.amount, 0);
  return Math.max(0, op.aplBase + bonus - (op.statuses.has("stunned") ? 1 : 0) - penalty);
}

export function aplRemaining(op: Operative): number {
  return Math.max(0, effectiveApl(op) - op.aplSpent);
}

/**
 * 给目标挂上 Stun 状态。[LR] p.3「until the end of its next activation」；
 * [UL] p.8：若在它自己的激活中施加，则「本次与下次激活」都受影响（stunTurns = 2）。
 */
export function applyStun(state: GameState, targetId: string): boolean {
  const target = findOperative(state, targetId);
  if (!target || target.woundsCurrent <= 0) return false;
  const inOwnActivation =
    !state.counteracting &&
    state.activeOperativeId === target.id &&
    target.activationStarted &&
    target.activationState === "ready";
  target.statuses.add("stunned");
  target.stunTurns = Math.max(target.stunTurns, inOwnActivation ? 2 : 1);
  return true;
}

/** 一次激活结束时推进 Stun 持续时间；到点后移除状态。Counteraction 不算激活。 */
export function expireStunOnActivationEnd(op: Operative): void {
  if (op.stunTurns <= 0) return;
  op.stunTurns -= 1;
  if (op.stunTurns <= 0) {
    op.stunTurns = 0;
    op.statuses.delete("stunned");
  }
}

/**
 * 施加「APL −amount 直到其下次激活结束」（如 Breach，[TW] p.4；Sickening Captivation，[LG] p.8）。
 * 时长口径与 Stun 相同（[UL] p.8）：若在自身激活中被施加，则本次与下次激活都受影响。
 */
export function applyAplPenalty(state: GameState, targetId: string, amount = 1): boolean {
  const target = findOperative(state, targetId);
  if (!target || target.woundsCurrent <= 0) return false;
  const inOwnActivation =
    !state.counteracting &&
    state.activeOperativeId === target.id &&
    target.activationStarted &&
    target.activationState === "ready";
  target.aplPenalties = [...target.aplPenalties, { amount, activationsRemaining: inOwnActivation ? 2 : 1 }];
  return true;
}

/** 一次激活结束时推进临时 APL 减少的持续时间；到点后移除。Counteraction 不算激活。 */
export function expireAplPenaltiesOnActivationEnd(op: Operative): void {
  if (op.aplPenalties.length === 0) return;
  op.aplPenalties = op.aplPenalties
    .map((p) => ({ ...p, activationsRemaining: p.activationsRemaining - 1 }))
    .filter((p) => p.activationsRemaining > 0);
}

/** 基座互不重叠：任何两枚模型的圆心距必须不小于半径之和。 */
export function overlapsAt(state: GameState, selfId: string, position: { x: number; y: number }, radius: number): boolean {
  return state.operatives.some((o) => {
    if (o.id === selfId) return false;
    return Math.hypot(o.position.x - position.x, o.position.y - position.y) < o.baseRadius + radius;
  });
}

/**
 * 阻挡视线的线段：Blocking 地形的轮廓边。
 * 口径来自 [UL] p.2——Blocking 只有在「到达目标基座之前」被瞄准线穿过才算 intervening。
 * 这里用「射向目标基座圆周采样点的线段是否与轮廓边相交」近似，相交即该采样点不可见；
 * 边界贴基座的情形由 M2 用真实地形场景校准（见 rules-notes §10）。
 */
export function blockingWalls(state: GameState): Obstacle[] {
  const segs: Obstacle[] = [];
  for (const t of state.terrain) {
    if (t.kind !== "blocking") continue;
    for (let i = 0; i < t.outline.length; i++) {
      segs.push({ kind: "wall", a: t.outline[i]!, b: t.outline[(i + 1) % t.outline.length]! });
    }
  }
  // 关闭的 hatchway/breach point 是 Heavy + Wall（[TW] p.3–4）：access point 线段阻挡视线；
  // 打开后 access point 为 Accessible + Insignificant + Exposed，只有两侧墙仍是 Wall。
  for (const ap of state.accessPoints) {
    for (const seg of accessPointWalls(ap)) {
      segs.push({ kind: "wall", a: seg.a, b: seg.b });
    }
  }
  return segs;
}

/** Visible：从干员头部能画一条无遮挡直线到目标的任一部分，基座本身排除在外。[LR] p.2 */
export function isVisible(state: GameState, from: Operative, to: Operative): boolean {
  if (state.eliminationRules?.version === 1 && state.eliminationArena) {
    return eliminationIsVisible(state.eliminationArena, from, to);
  }
  return visibilityRatio(from.position, { position: to.position, baseRadius: to.baseRadius }, blockingWalls(state)) > 0;
}

/**
 * Control range：可见 且 该距离以内；**相互成立**——单侧满足即双方互在 control range 内。
 * [LR] p.2
 * Teleport pad 例外（[TW] p.5）：一名干员基座贴住 pad、另一名在该 pad 上时，
 * 双方视为互在 control range 内（不看距离与可见性，见 teleport.ts）。
 */
export function inControlRange(state: GameState, a: Operative, b: Operative, controlRangeIn: number): boolean {
  if (a.id === b.id) return false;
  if (teleportPadControlRangeLink(state, a, b)) return true;
  if (baseGap(a, b) > controlRangeIn) return false;
  return isVisible(state, a, b) || isVisible(state, b, a);
}

export function enemiesInControlRange(state: GameState, op: Operative, controlRangeIn: number): Operative[] {
  return state.operatives.filter((o) => o.team !== op.team && inControlRange(state, op, o, controlRangeIn));
}

/** DEVASTATING ONSLAUGHT（[LG] p.2，Stage 69 §77）：可选目标的 2″ 基座间距上限。 */
export const DEVASTATING_ONSLAUGHT_RANGE_IN = 2;

/**
 * DEVASTATING ONSLAUGHT 可选目标资格（[LG] p.2）：
 * 敌方、已部署且存活，且与本 BUTCHER 的基座间距 ≤ 2″（不要求可见）。
 */
export function isDevastatingOnslaughtTarget(
  butcher: Operative,
  target: Operative | undefined,
): target is Operative {
  return (
    target !== undefined &&
    target.id !== butcher.id &&
    target.team !== butcher.team &&
    target.deployed &&
    target.woundsCurrent > 0 &&
    baseGap(butcher, target) <= DEVASTATING_ONSLAUGHT_RANGE_IN
  );
}

// ---------------------------------------------------------------------------
// Objective marker 控制（Stage 32；[W-CR] 二手转录口径，待官方核心书页码核对）
// ---------------------------------------------------------------------------

/**
 * Objective marker 直径：官方核心规则 Markers「Objective markers are 40mm in diameter」
 * （Wahapedia 转录核对，[W-CR]，待官方 PDF 页码核对）。仅用于视线判定时模拟 marker 基座，
 * 不写进 RuleParams/GameState（避免改变旧状态哈希）。
 */
export const OBJECTIVE_MARKER_DIAMETER_IN = 40 / 25.4;
export const OBJECTIVE_MARKER_RADIUS_IN = OBJECTIVE_MARKER_DIAMETER_IN / 2;

/** objective 区多边形中心（顶点平均；用作 marker 位置与视线的近似）。 */
export function objectiveCenter(objective: Pick<ObjectiveState, "zone">): { x: number; y: number } {
  const n = Math.max(1, objective.zone.length);
  const sum = objective.zone.reduce(
    (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
    { x: 0, y: 0 },
  );
  return { x: sum.x / n, y: sum.y / n };
}

function baseOverlapsObjectiveZone(op: Operative, zone: readonly { x: number; y: number }[]): boolean {
  if (zone.length < 3) return false;
  if (pointInPolygon(op.position, zone as { x: number; y: number }[])) return true;
  for (let i = 0; i < zone.length; i++) {
    const a = zone[i]!;
    const b = zone[(i + 1) % zone.length]!;
    if (distancePointToSegment(op.position, a, b) <= op.baseRadius + 1e-9) return true;
  }
  return false;
}

/**
 * operative 是否 contest 该 objective。
 * [W-CR] 口径：控制范围（visible + 1″）内的 operative contest objective marker；
 * 工程近似（rules-notes §37）：`ObjectiveState.zone` 视为 marker 的 contest 区域，
 * 基座与 zone 相交且 marker 中心对 operative 可见即 contest。
 */
export function operativeContestsObjective(
  state: GameState,
  op: Operative,
  objective: ObjectiveState,
  _params: RuleParams,
): boolean {
  if (!op.deployed || op.woundsCurrent <= 0) return false;
  if (!baseOverlapsObjectiveZone(op, objective.zone)) return false;
  const center = objectiveCenter(objective);
  const markerBase = { position: center, baseRadius: OBJECTIVE_MARKER_RADIUS_IN };
  return visibilityRatio(op.position, markerBase, blockingWalls(state)) > 0;
}

/**
 * 重新判定所有 objective 的 controller：
 * 己方 contesting operatives 的总 APL 严格大于敌方时控制；平手时无人控制（[W-CR]）。
 * 只在动作之间/TP 结束时调用（「control cannot change during an action」）。
 * 仅在 mission 且带 `missionRules` 的对局生效，保证旧任务/开放对战状态哈希不变（§37）。
 */
export function refreshObjectiveControl(state: GameState, params: RuleParams): boolean {
  if (state.mode === "approved_ops" && state.approvedOps) return refreshApprovedOpsControllers(state, params);
  if (state.mode !== "mission" || !state.missionRules || state.objectives.length === 0) return false;
  let changed = false;
  for (const objective of state.objectives) {
    const totals = new Map<TeamId, number>();
    for (const team of state.teams) totals.set(team, 0);
    for (const op of state.operatives) {
      if (!state.teams.includes(op.team)) continue;
      if (!operativeContestsObjective(state, op, objective, params)) continue;
      totals.set(op.team, (totals.get(op.team) ?? 0) + effectiveApl(op));
    }
    let best = 0;
    let bestTeam: TeamId | null = null;
    let tied = false;
    for (const team of state.teams) {
      const total = totals.get(team) ?? 0;
      if (total > best) {
        best = total;
        bestTeam = team;
        tied = false;
      } else if (total === best && total > 0) {
        tied = true;
      }
    }
    const controller = best > 0 && !tied ? bestTeam : null;
    if (objective.controller !== controller) {
      objective.controller = controller;
      changed = true;
    }
  }
  return changed;
}

/** 两人对局里的另一方。 */
export function otherTeam(state: GameState, team: TeamId | null): TeamId | null {
  if (team === null) return null;
  return state.teams.find((t) => t !== team) ?? null;
}

/** 某方是否还有 ready 的干员（用于交替激活与 TP 结束判定）。 */
export function hasReadyOperative(state: GameState, team: TeamId): boolean {
  return state.operatives.some((o) => o.team === team && o.deployed && o.activationState === "ready");
}

/** 某方是否还有可执行 counteract 的干员（[LR] p.1；[LG] p.6 Astartes 无视 order）。 */
export function hasEligibleCounteract(state: GameState, team: TeamId): boolean {
  return state.operatives.some(
    (o) =>
      o.team === team &&
      o.deployed &&
      o.activationState === "expended" &&
      !o.counteractedThisTp &&
      !o.cannotCounteractThisTp &&
      (o.order === "engage" || o.counteractAnyOrder),
  );
}

/**
 * 当前是否处于 counteraction 窗口：火拼阶段轮到的一方没有任何 ready 干员，
 * 而对方仍有 ready 干员（[LR] p.1「If all your operatives are expended but your
 * opponent's aren't, when you would activate a ready friendly operative...」）。
 */
export function isCounteractWindow(state: GameState, team: TeamId): boolean {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
  if (state.counteracting || state.activeOperativeId !== null) return false;
  if (state.activeTeam !== team) return false;
  if (hasReadyOperative(state, team)) return false;
  const other = otherTeam(state, team);
  return other !== null && hasReadyOperative(state, other);
}

// ---------------------------------------------------------------------------
// 回合流程助手（actions.ts 与 commit 共用，避免循环依赖）
// ---------------------------------------------------------------------------

export function emptyTeamRecord<T>(teams: TeamId[], value: () => T): Record<string, T> {
  return Object.fromEntries(teams.map((t) => [t, value()]));
}

export function addCp(state: GameState, team: TeamId, delta: number, reason: CpReason): void {
  state.cp = { ...state.cp, [team]: (state.cp[team] ?? 0) + delta };
  state.cpLedger = [...state.cpLedger, { tp: state.tp, team, delta, reason }];
}

/**
 * VP 入账助手（v4 §4.3：VP 只增不减的台账 + 当前值）。
 * 任务计分规则未接入前引擎不会调用它；预留给任务包 VP 结算并供审计测试构造合法流水。
 */
export function addVp(
  state: GameState,
  team: TeamId,
  delta: number,
  reason: VpReason = "mission_objective",
): void {
  if (!state.teams.includes(team)) throw new Error(`未知阵营 ${team}，不能记 VP`);
  if (!Number.isInteger(delta) || delta <= 0) {
    throw new RangeError(`VP 只增不减，delta 必须为正整数（收到 ${delta}）`);
  }
  state.vp = { ...state.vp, [team]: (state.vp[team] ?? 0) + delta };
  state.vpLedger = [...state.vpLedger, { tp: state.tp, team, delta, reason }];
}

/** 进入某个 TP 的 Strategy phase（掷 initiative 步骤），重置本 TP 的策略记录。 */
export function enterTurningPoint(state: GameState, tp: number): void {
  state.phase = "turning_point";
  state.tp = tp;
  state.subPhase = "strategy";
  state.strategyStep = "roll";
  state.activeTeam = null;
  state.activeOperativeId = null;
  state.counteracting = false;
  state.pendingMove = null;
  state.guardWindow = null;
  state.guardInterruptUsed = false;
  state.initiativeDecider = null;
  state.result = null;
  state.gambitPassed = emptyTeamRecord(state.teams, () => false);
  state.gambitsUsed = emptyTeamRecord(state.teams, () => []);
  // Firefight ploy 每 TP 限次记录随新 TP 重置；仅在键存在时删除，保持旧状态哈希不变。
  if (state.firefightPloysUsed !== undefined) delete state.firefightPloysUsed;
  if (state.pendingUnendingBloodshed !== undefined) delete state.pendingUnendingBloodshed;
  if (state.pendingWrathOfVengeance !== undefined) delete state.pendingWrathOfVengeance;
  if (state.wrathExtraAction !== undefined) delete state.wrathExtraAction;
  if (state.pendingTiltingShields !== undefined) delete state.pendingTiltingShields;
  if (state.auspexEffect !== undefined) delete state.auspexEffect;
  // Stage 68 §75：LEGIONARIES 数据卡能力的 TP 级记录随新 TP 重置（仅键存在时删除）。
  if (state.eyesOfTheGodsUsed !== undefined) delete state.eyesOfTheGodsUsed;
  if (state.siphonLifeUsedThisTp !== undefined) delete state.siphonLifeUsedThisTp;
  // QUICKSILVER SPEED 的「本 TP 移动过」记录随新 TP 重置（仅键存在时删除）。
  if (state.movedThisTp !== undefined) delete state.movedThisTp;
  if (state.equipmentUsedThisTp !== undefined) delete state.equipmentUsedThisTp;
  if (state.heroicLeaderUsedThisTp !== undefined) delete state.heroicLeaderUsedThisTp;
  // ADAPTIVE TACTICS 的临时副战规在 TP 结束还原；COMBAT DOCTRINE 随本 TP 结束失效（Stage 64 §70）。
  revertAdaptiveTactics(state);
  if (state.combatDoctrine !== undefined) delete state.combatDoctrine;
  // on guard 持续到「下个 TP 开始」；on guard 打断后的 counteract 禁令按 TP 重置（[TW] p.7；[UL] p.8）
  for (const op of state.operatives) {
    op.onGuard = false;
    op.cannotCounteractThisTp = false;
    op.cannotRetaliate = false;
    // IN THE EYES OF THE GODS 的 +1 APL 持续到本 TP 结束（enterTurningPoint 清除）。
    if (op.aplBonusThisTp !== undefined) delete op.aplBonusThisTp;
    op.teleportedThisActivation = false;
    // Mutability and Change 只持续到本次激活结束；跨 TP 清理（仅字段存在时才删除）。
    if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
    if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
    // WARRIOR 的 Mark 锁持续到本 TP 结束（[LG] p.7, p.11）；新 TP 开始清理（仅键存在时删除）。
    if (op.marksLockedThisTp !== undefined) delete op.marksLockedThisTp;
  }
  // transmitting 只持续到下个 TP 开始（[HG] p.2 MISSION ACTION · INITIATE TRANSMISSION；§32）
  for (const objective of state.objectives) {
    if (objective.transmitting) objective.transmitting = false;
  }
  if (state.mode === "approved_ops" && state.approvedOps) enterApprovedOpsTurningPoint(state, tp);
}

/** 某方控制的 transmitting objective 数（Hivestorm VP 条件用；controller 由 refreshObjectiveControl 判定）。 */
function transmittingControlledBy(state: GameState, team: TeamId): number {
  return state.objectives.filter((o) => o.transmitting === true && o.controller === team).length;
}

/**
 * TP 结束时的 VP 结算（数据驱动，不内置具体任务规则）。
 * - 开放对战（mode === "open_play"）或不带 rules 的任务包：不结算任何 VP（保持旧口径）；
 * - 带 `missionRules` 的任务：从 `missionRules.vpFromTp` 起（Hivestorm = 2，
 *   "At the end of each turning point after the first"），按 `vpRules` 顺序逐条检查；
 *   满足即 `addVp` 入账（VP 只增不减，进 `vpLedger`）。
 * - 目前只结算 transmitting objective 的两条条件（[HG] p.2 VICTORY POINTS，§32）；
 *   controller 由 `refreshObjectiveControl` 写入，transmitting 由 `initiate_transmission` 动作写入（§37）。
 */
export function settleTurningPointVp(state: GameState): void {
  if (state.mode === "open_play" || state.objectives.length === 0) return;
  const rules = state.missionRules;
  if (!rules) return;
  if (state.tp < rules.vpFromTp) return;
  for (const team of state.teams) {
    const own = transmittingControlledBy(state, team);
    for (const rule of rules.vpRules) {
      let met = false;
      if (rule.condition === "controls_any_transmitting") {
        met = own >= 1;
      } else if (rule.condition === "controls_more_transmitting_than_enemy") {
        const enemyBest = state.teams
          .filter((other) => other !== team)
          .reduce((best, other) => Math.max(best, transmittingControlledBy(state, other)), 0);
        met = own > enemyBest;
      }
      if (met) addVp(state, team, rule.vp, "mission_objective");
    }
  }
}

/**
 * 终局胜负计算（纯函数，不改 state）。
 * 官方任务包的胜利条件/平局规则/计分数据不在本地免费 PDF 中（§12），
 * 这里只按当前 VP 做确定性比较并将 `basis` 标为 "vp_comparison"；
 * 开放对战 VP 恒为 0–0 ⇒ 平局。它不是对任务包官方胜负规则的宣称（§14）。
 */
export function computeBattleResult(state: GameState): BattleResult {
  // 全灭规则是显式可选的版本化规则；旧对局不写键，继续走下面的 VP 旧口径。
  if (state.eliminationRules !== undefined) return computeEliminationResult(state);
  const vp: Record<TeamId, number> = {};
  let best = -Infinity;
  let leader: TeamId | null = null;
  let tied = false;
  for (const team of state.teams) {
    const value = state.vp[team] ?? 0;
    vp[team] = value;
    if (value > best) {
      best = value;
      leader = team;
      tied = false;
    } else if (value === best) {
      tied = true;
    }
  }
  const draw = tied || leader === null;
  return {
    outcome: draw ? "draw" : "win",
    winner: draw ? null : leader,
    vp,
    tp: state.tp,
    basis: "vp_comparison",
  };
}


/**
 * 全灭终局封存。只在一次成功提交的完整收尾之后调用；尚有响应窗口或未完成动作时
 * 保持原阶段，绝不以步数上限或超时判胜。胜利后沿用旧终局的清理约定。
 */
export function settleElimination(state: GameState): boolean {
  if (
    state.eliminationRules === undefined ||
    state.phase !== "turning_point" ||
    eliminationResolutionPending(state)
  ) return false;
  if (eliminationVerdict(state) === null) return false;
  delete state.pendingUnendingBloodshed;
  delete state.pendingDevastatingOnslaught;
  delete state.pendingWrathOfVengeance;
  delete state.wrathExtraAction;
  delete state.pendingTiltingShields;
  delete state.auspexEffect;
  delete state.opticsEffects;
  delete state.heroicLeaderUsedThisTp;
  delete state.eyesOfTheGodsUsed;
  delete state.siphonLifeUsedThisTp;
  state.phase = "game_end";
  state.subPhase = null;
  state.strategyStep = null;
  state.activeTeam = null;
  state.activeOperativeId = null;
  state.counteracting = false;
  state.pendingMove = null;
  state.guardWindow = null;
  state.guardInterruptUsed = false;
  state.initiativeDecider = null;
  for (const op of state.operatives) {
    op.onGuard = false;
    op.cannotCounteractThisTp = false;
    op.cannotRetaliate = false;
    op.teleportedThisActivation = false;
    if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
    if (op.aplBonusThisTp !== undefined) delete op.aplBonusThisTp;
    if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
    if (op.marksLockedThisTp !== undefined) delete op.marksLockedThisTp;
  }
  state.result = computeBattleResult(state);
  return true;
}

/**
 * TP 结束：第 4 TP 结束进入 game_end，否则进入下一 TP 的 Strategy phase。
 * VP 结算走 settleTurningPointVp 钩子；开放对战恒为 0–0。
 */
export function endTurningPoint(state: GameState, params: RuleParams): void {
  // Objective 控制：TP 结束时重判 controller，并把本 TP 计入控制方的 controlledTps（§37）。
  // 仅 mission 且带 missionRules 的对局生效；旧任务/开放对战状态哈希不变。
  if (state.mode === "approved_ops" && state.approvedOps) {
    settleApprovedOpsTurnEnd(state, params);
  } else if (state.mode === "mission" && state.missionRules) {
    refreshObjectiveControl(state, params);
    for (const objective of state.objectives) {
      if (objective.controller === null) continue;
      objective.controlledTps = {
        ...objective.controlledTps,
        [objective.controller]: (objective.controlledTps[objective.controller] ?? 0) + 1,
      };
    }
  }
  settleTurningPointVp(state);
  // 全灭决斗没有 TP 数上限：标准 TP 正常结束、重置并进入下一 TP，直到唯一胜负条件成立。
  if (state.tp >= params.turningPoints && state.eliminationRules === undefined) {
    state.phase = "game_end";
    state.subPhase = null;
    state.strategyStep = null;
    state.activeTeam = null;
    state.activeOperativeId = null;
    state.counteracting = false;
    state.pendingMove = null;
    state.guardWindow = null;
    state.guardInterruptUsed = false;
    state.initiativeDecider = null;
    if (state.pendingUnendingBloodshed !== undefined) delete state.pendingUnendingBloodshed;
    if (state.pendingTiltingShields !== undefined) delete state.pendingTiltingShields;
    if (state.auspexEffect !== undefined) delete state.auspexEffect;
    if (state.opticsEffects !== undefined) delete state.opticsEffects;
    if (state.heroicLeaderUsedThisTp !== undefined) delete state.heroicLeaderUsedThisTp;
    if (state.eyesOfTheGodsUsed !== undefined) delete state.eyesOfTheGodsUsed;
    if (state.siphonLifeUsedThisTp !== undefined) delete state.siphonLifeUsedThisTp;
    for (const op of state.operatives) {
      op.onGuard = false;
      op.cannotCounteractThisTp = false;
      op.cannotRetaliate = false;
      op.teleportedThisActivation = false;
      if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
      if (op.aplBonusThisTp !== undefined) delete op.aplBonusThisTp;
      if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
      if (op.marksLockedThisTp !== undefined) delete op.marksLockedThisTp;
    }
    state.result = computeBattleResult(state);
    return;
  }
  enterTurningPoint(state, state.tp + 1);
}

/**
 * 一次激活或反制结束后的回合交接：
 * - 对方还有 ready → 轮到对方；
 * - 对方无 ready、己方还有 ready：对方有可反制干员则进入 counteract 窗口，否则己方继续激活；
 * - 双方都无 ready → 所有干员 expended，TP 结束（[LR] p.1）。
 */
/** 清掉本次激活/反制已结束的临时状态，仅在真正交接时调用。 */
function clearEndedActivationState(state: GameState): void {
  state.counteracting = false;
  state.activeOperativeId = null;
  state.pendingMove = null;
  state.guardWindow = null;
  state.guardInterruptUsed = false;
  if (state.pendingUnendingBloodshed !== undefined) delete state.pendingUnendingBloodshed;
  if (state.pendingDevastatingOnslaught !== undefined) delete state.pendingDevastatingOnslaught;
  if (state.pendingWrathOfVengeance !== undefined) delete state.pendingWrathOfVengeance;
  if (state.wrathExtraAction !== undefined) delete state.wrathExtraAction;
  if (state.pendingTiltingShields !== undefined) delete state.pendingTiltingShields;
  if (state.auspexEffect !== undefined) delete state.auspexEffect;
  // cannotRetaliate 只持续到被打断敌方激活结束（[TW] p.7）；反制结束时不存在进行中的敌方激活
  for (const op of state.operatives) op.cannotRetaliate = false;
}

/**
 * 敌方激活/反制结束时的 DEVASTATING ONSLAUGHT 响应检查（[LG] p.2，Stage 69 §77）。
 * 只读当前 state；满足条件时打开窗口并改 activeTeam 为响应方，交接暂停到窗口关闭。
 */
function tryOpenDevastatingOnslaughtWindow(
  state: GameState,
  _params: RuleParams,
  lastActorTeam: TeamId,
): boolean {
  if (state.legionaryAbilities !== true) return false;
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
  const responder = otherTeam(state, lastActorTeam);
  if (responder === null) return false;
  const butchers = state.operatives.filter(
    (op) =>
      op.team === responder &&
      op.deployed &&
      op.woundsCurrent > 0 &&
      op.keywords.includes("BUTCHER") &&
      hasLegionaryAbility(op, "devastating_onslaught"),
  );
  // 正常军表每队只有一个 BUTCHER；导入状态即使含重复关键词，也让其中真正有目标者响应。
  const butcher = butchers.find((candidate) =>
    state.operatives.some(
      (op) => op.team === lastActorTeam && isDevastatingOnslaughtTarget(candidate, op),
    ),
  );
  if (!butcher) return false;
  state.pendingDevastatingOnslaught = { team: responder, operativeId: butcher.id, lastActorTeam };
  state.activeTeam = responder;
  return true;
}

/** 真正交接：对方 ready / 己方 ready（含 counteract）/ 双方都无 ready 则 TP 结束。 */
function handOffTurn(state: GameState, params: RuleParams, lastActorTeam: TeamId): void {
  const other = otherTeam(state, lastActorTeam);
  if (other !== null && hasReadyOperative(state, other)) {
    state.activeTeam = other;
    return;
  }
  if (hasReadyOperative(state, lastActorTeam)) {
    state.activeTeam = other !== null && hasEligibleCounteract(state, other) ? other : lastActorTeam;
    return;
  }
  endTurningPoint(state, params);
}

/**
 * 一次激活或反制结束后的回合交接（含 DEVASTATING ONSLAUGHT 响应触发）。
 * 触发检查在清理之后、真正交接之前；窗口打开时暂停交接，由 finishDevastatingOnslaughtWindow 补做。
 */
export function advanceTurn(state: GameState, params: RuleParams, lastActorTeam: TeamId): void {
  clearEndedActivationState(state);
  if (tryOpenDevastatingOnslaughtWindow(state, params, lastActorTeam)) return;
  handOffTurn(state, params, lastActorTeam);
}

/**
 * skipCounteract 专用：取消尚未行动的反制或放弃机会，不算真正反制结束，
 * 因此不触发 DEVASTATING ONSLAUGHT 窗口。
 */
export function advanceTurnWithoutOnslaught(
  state: GameState,
  params: RuleParams,
  lastActorTeam: TeamId,
): void {
  clearEndedActivationState(state);
  handOffTurn(state, params, lastActorTeam);
}

/**
 * 关闭 DEVASTATING ONSLAUGHT 窗口并按保存的 lastActorTeam 继续原交接；
 * 不重复清理、不再次触发本窗口。Charge 关闭时刷新 objective control，放弃时不刷新。
 */
export function finishDevastatingOnslaughtWindow(
  state: GameState,
  params: RuleParams,
  options: { refreshObjectives: boolean },
): void {
  const window = state.pendingDevastatingOnslaught;
  if (!window) return;
  delete state.pendingDevastatingOnslaught;
  if (options.refreshObjectives) refreshObjectiveControl(state, params);
  handOffTurn(state, params, window.lastActorTeam);
}

/** 同一动作一次激活只能做一次，除非规则给了例外。[LR] p.1；例外如 [LG] p.6 的 Astartes */
export function canRepeat(op: Operative, kind: ActionKind): boolean {
  if (kind === "approved_ops") return true; // AO 每种 Mission Action 有独立次数限制
  if (!op.actionsUsed.has(kind)) return true;
  // Mutability and Change（[LG] p.7, p.11）：本次激活不能重复同一动作，优先于所有重复例外。
  if (op.repeatLockedThisActivation) return false;
  if (op.repeatExceptions.has(kind)) return true;
  // Astartes（[AOD] p.5 / [LG] p.6）：每次激活可做两次 Shoot 或两次 Fight（各至多 2 次，不能 2+2）。
  if (op.astartes?.repeat === "shoot_fight_max2") {
    if (kind === "shoot") return astartesKindCount(op, "shoot") < 2;
    if (kind === "fight") return astartesKindCount(op, "fight") < 2;
  }
  return false;
}

/** Astartes 已用的 Shoot / Fight 次数（`astartesRepeatUsed` 缺省视为 0）。 */
export function astartesKindCount(op: Operative, kind: "shoot" | "fight"): number {
  const used = op.astartesRepeatUsed;
  if (!used) return 0;
  return kind === "shoot" ? used.shoot : used.fight;
}

/**
 * Astartes 的「两次 Shoot 时至少一次必须用带 bolt 的武器」限制（[AOD] p.5）：
 * 已经在本次激活射过一次非 bolt 武器、且本次要射的也不是 bolt 武器 ⇒ 拒绝。
 * 返回 null 表示放行，返回字符串表示拒绝理由。
 */
export function astartesSecondShootRule(op: Operative, weaponName: string): string | null {
  if (op.astartes?.shootBoltRequired !== true) return null;
  if (astartesKindCount(op, "shoot") < 1) return null;
  const isBolt = (name: string): boolean => /bolt/i.test(name);
  if (isBolt(weaponName)) return null;
  const firstId = op.astartesRepeatUsed?.firstShootWeaponId;
  const first = firstId !== undefined ? op.weapons.find((w) => w.id === firstId) : undefined;
  if (first && isBolt(first.name)) return null;
  return `${op.id} 的 Astartes 第二次 Shoot 必须至少有一次用 bolt 武器（[AOD] p.5）`;
}

/**
 * Astartes 的「两次 Shoot 都用 bolt sniper rifle / heavy bolter 时，第二次多花 1AP」（[AOD] p.5）：
 * 返回第二次射击该武器应增加的 AP（0 或 1）。
 */
export function astartesExtraShootAp(op: Operative, weaponId: string): number {
  const extra = op.astartes?.bothShootExtraApWeapons;
  if (!extra || extra.length === 0) return 0;
  if (!extra.includes(weaponId)) return 0;
  if (astartesKindCount(op, "shoot") < 1) return 0;
  return op.astartesRepeatUsed?.firstShootWeaponId === weaponId ? 1 : 0;
}

/**
 * 一次敌方干员动作结算后，检查是否需要打开 on guard 打断窗口：
 * - 敌方阵营仍有 on guard 友方且本次激活尚未打断过 → 打开窗口（[TW] p.7）；
 * - 本次激活已打断过（无法再打断），或敌方没有 on guard 友方 →
 *   若敌方在该 on guard 干员 control range 内结束动作，则该干员的 on guard 结束（[TW] p.7）。
 * 只在正常激活（非反制）中调用，且调用方已确认 activeOperativeId 仍为该干员。
 */
export function openGuardWindowAfterAction(state: GameState, actingOperativeId: string, params: RuleParams): void {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") return;
  if (state.counteracting) return;
  const actor = findOperative(state, actingOperativeId);
  if (!actor || state.activeOperativeId !== actor.id) return;
  const guardTeam = otherTeam(state, actor.team);
  if (guardTeam === null) return;
  const guards = state.operatives.filter(
    (o) => o.team === guardTeam && o.deployed && o.woundsCurrent > 0 && o.onGuard,
  );
  if (guards.length === 0) return;
  if (!state.guardInterruptUsed) {
    state.guardWindow = guardTeam;
    return;
  }
  for (const g of guards) {
    if (inControlRange(state, g, actor, params.controlRangeIn)) g.onGuard = false;
  }
}

/** 掩体来源拆解（Stage 47，§52）：Seek / Seek Light 需要区分 Light 与 Heavy 来源。 */
export interface CoverProfile {
  /** 是否有任何来源的掩体（Light 或 Heavy）。 */
  inCover: boolean;
  /** 有来自 Light 地形的掩体。 */
  light: boolean;
  /** 有来自 Heavy / Blocking 地形或 access point 墙的掩体。 */
  heavy: boolean;
}

/**
 * 掩体判定（第一版口径，待 M2 用真实地形校准）。
 * [LR] p.2：目标与射击者相距 2" 以内不可能有掩体；否则看其 control range 内有无 intervening terrain。
 * 这里用「有部分圆周被挡」近似「存在 intervening terrain」，
 * 而 [UL] p.2 的「到达基座之前才算」与 [UL] p.4 的 Vantage 例外尚未建模——记入 rules-notes §10。
 *
 * Stage 47（§52）起按来源区分：Heavy 来源 = blocking / heavy 地形轮廓 + access point 墙；
 * Light 来源 = light 地形轮廓。`inCover` = 任一来源有掩体（此前漏掉了 light 地形，本阶段补上）。
 */
export function coverProfile(
  state: GameState,
  from: Operative,
  target: Operative,
  params: RuleParams,
): CoverProfile {
  if (state.eliminationRules?.version === 1 && state.eliminationArena) {
    return eliminationCoverProfile(state.eliminationArena, from, target, params);
  }
  if (baseGap(from, target) <= params.coverExemptIn) {
    return { inCover: false, light: false, heavy: false };
  }
  const heavyWalls: Obstacle[] = [];
  const lightWalls: Obstacle[] = [];
  for (const t of state.terrain) {
    const bucket =
      t.kind === "blocking" || t.kind === "heavy" ? heavyWalls : t.kind === "light" ? lightWalls : null;
    if (!bucket) continue;
    t.outline.forEach((p, i) => {
      bucket.push({ kind: "wall", a: p, b: t.outline[(i + 1) % t.outline.length]! });
    });
  }
  // 关闭的 access point 是 Heavy + Wall；打开时仅两侧墙参与 cover（Exposed，[TW] p.3–4）
  for (const ap of state.accessPoints) {
    for (const seg of accessPointWalls(ap)) {
      heavyWalls.push({ kind: "wall", a: seg.a, b: seg.b });
    }
  }
  const field = { position: target.position, baseRadius: target.baseRadius };
  const heavy = heavyWalls.length > 0 && visibilityRatio(from.position, field, heavyWalls) < 1;
  const light = lightWalls.length > 0 && visibilityRatio(from.position, field, lightWalls) < 1;
  return { inCover: heavy || light, light, heavy };
}

export function inCover(state: GameState, from: Operative, target: Operative, params: RuleParams): boolean {
  return coverProfile(state, from, target, params).inCover;
}

const OBSCURED_EPS = 1e-9;
/** 遮蔽判定将重地形轮廓切成不超过该长度的小段，按「部分地形」判断 1″ 例外与同地形掩体冲突。 */
const OBSCURED_PIECE_IN = 0.5;

interface HeavyTerrainPiece {
  feature: string;
  a: Point;
  b: Point;
}

/** Heavy / Blocking 地形与 access point 墙线（同 coverProfile 的重掩体来源），切成短段。 */
function heavyTerrainPieces(state: GameState): HeavyTerrainPiece[] {
  const pieces: HeavyTerrainPiece[] = [];
  const pushSegment = (feature: string, a: Point, b: Point): void => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= OBSCURED_EPS) return;
    const count = Math.max(1, Math.ceil(len / OBSCURED_PIECE_IN));
    for (let i = 0; i < count; i++) {
      const t0 = i / count;
      const t1 = (i + 1) / count;
      pieces.push({
        feature,
        a: { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 },
        b: { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 },
      });
    }
  };
  for (const t of state.terrain) {
    if (t.kind !== "heavy" && t.kind !== "blocking") continue;
    for (let i = 0; i < t.outline.length; i++) {
      pushSegment(`terrain:${t.id}`, t.outline[i]!, t.outline[(i + 1) % t.outline.length]!);
    }
  }
  for (const ap of state.accessPoints) {
    for (const seg of accessPointWalls(ap)) pushSegment(`access:${ap.id}`, seg.a, seg.b);
  }
  return pieces;
}

/**
 * Obscured（[LR] p.2；Stage 66 补齐）：
 * 目标与攻击方之间存在 intervening heavy terrain，且造成 intervening 的那部分重地形
 * 距攻击方与目标基座都超过 `obscuredExemptIn`（1″）时，目标被遮蔽。
 *
 * 口径（工程近似，记入 rules-notes）：
 * - heavy / blocking 地形与 access point 墙线均按重地形处理（与 coverProfile 的 heavy 来源一致）；
 * - 把轮廓切成 ≤0.5″ 短段，逐段用与 cover 相同的 32 点可视比例采样判断是否 intervening，
 *   并分别检查该段到双方基座边缘的距离；因此「同一地形一部分在 1″ 内、另一部分更远」
 *   只有更远的部分参与遮蔽；
 * - 同一地形特征同时给出掩体与遮蔽时，由于引擎没有交互选择步骤，按固定策略取「掩护」；
 * - AUSPEX 生效期间（`state.auspexEffect`），其 8″ 内敌方干员直接返回 false。
 */
export function isObscured(
  state: GameState,
  attacker: Operative,
  target: Operative,
  params: RuleParams,
): boolean {
  // OPTICS（[AOD] p.3，Stage 67）：该干员使用 OPTICS 后至其下次激活开始前，射击时敌方不能被遮蔽。
  if (opticsActiveFor(state, attacker.id)) return false;
  const effect = state.auspexEffect;
  if (effect) {
    const user = findOperative(state, effect.operativeId);
    if (
      user &&
      user.team === effect.team &&
      target.team !== effect.team &&
      baseGap(user, target) <= AUSPEX_RANGE_IN
    ) {
      return false;
    }
  }
  if (state.eliminationRules?.version === 1 && state.eliminationArena) {
    return eliminationIsObscured(state.eliminationArena, attacker, target, params);
  }
  const pieces = heavyTerrainPieces(state);
  if (pieces.length === 0) return false;
  const targetBase = { position: target.position, baseRadius: target.baseRadius };
  const byFeature = new Map<string, { cover: boolean; obscure: boolean }>();
  const coverPossible = baseGap(attacker, target) > params.coverExemptIn;
  for (const piece of pieces) {
    const gapA = Math.max(
      0,
      distancePointToSegment(attacker.position, piece.a, piece.b) - attacker.baseRadius,
    );
    const gapT = Math.max(
      0,
      distancePointToSegment(target.position, piece.a, piece.b) - target.baseRadius,
    );
    const nearTarget = gapT <= params.obscuredExemptIn + OBSCURED_EPS;
    const farFromBoth =
      gapA > params.obscuredExemptIn + OBSCURED_EPS &&
      gapT > params.obscuredExemptIn + OBSCURED_EPS;
    if (!(nearTarget && coverPossible) && !farFromBoth) continue;
    const intervening =
      visibilityRatio(attacker.position, targetBase, [
        { kind: "wall", a: piece.a, b: piece.b },
      ]) < 1;
    if (!intervening) continue;
    const entry = byFeature.get(piece.feature) ?? { cover: false, obscure: false };
    if (nearTarget && coverPossible) entry.cover = true;
    if (farFromBoth) entry.obscure = true;
    byFeature.set(piece.feature, entry);
  }
  for (const entry of byFeature.values()) {
    if (entry.obscure && !entry.cover) return true;
  }
  return false;
}

/**
 * 受「每次激活同一动作只能做一次」约束的动作集合（[LR] p.1）。
 * 部署、选 order、结束激活、花 CP 的 ploy 都不在其中——ploy 是玩家在用，不是干员在做动作。
 */
const OPERATIVE_ACTIONS: readonly ActionKind[] = [
  "reposition",
  "dash",
  "fall_back",
  "charge",
  "shoot",
  "fight",
  "guard",
  "operate_hatch",
  "hatchway_fight",
  "breach",
  "initiate_transmission",
  "unique",
  "optics",
  "approved_ops",
];

export function isOperativeAction(kind: ActionKind): boolean {
  return OPERATIVE_ACTIONS.includes(kind);
}

/**
 * 可能改变 objective 争夺局面的动作（部署/移动/造成失能或 APL 修正/改变视线）。
 * 只在这些动作完成后刷新 controller —— 满足 [W-CR]「control cannot change during an action」。
 */
const OBJECTIVE_CONTROL_ACTIONS: readonly ActionKind[] = [
  "deploy",
  "choose_initiative", // TP3 Ready step 伤害可能造成失能，改变 contest APL
  "reposition",
  "dash",
  "fall_back",
  "charge",
  "finish_move",
  "shoot",
  "fight",
  "hatchway_fight",
  "on_guard_interrupt",
  "breach",
  "operate_hatch",
  "firefight_ploy", // Mutability +1 APL / Sickening −1 APL 会改变 contest APL
  "skip_unending_bloodshed", // 关闭响应窗口后移除失能者，可能改变 contest APL
  "end_activation", // 激活结束可能移除 Stun / APL 惩罚，改变 contest APL
  "unique",
  "approved_ops",
];

/**
 * 动作的实际成本：动作提供 effectiveCost 时按其结果解析，否则用静态 cost。
 * 闸门、扣费与回放步必须共用这一入口（如 Breach 的减费，[TW] p.4）。
 */
export function actionCost(action: Action, state: GameState, params: RuleParams): ActionCost {
  return action.effectiveCost ? { ...action.cost, ...action.effectiveCost(state, params) } : action.cost;
}

/**
 * Legionaries Firefight ploy 的触发窗口/目标校验（[LG] p.7–8）。
 * - Mutability and Change / Sickening Captivation：触发窗口与（后者）目标校验；
 * - Malignant Aura（Stage 58 §63）：只能作为 LEGIONARY NURGLE 干员 Shoot 动作的变体使用，
 *   独立的 firefight_ploy 一律拒绝（由 malignantAuraTriggerError 校验 Shoot 变体）；
 * - 其余未接入效果的框架占位（如 Unending Bloodshed）维持任意 Firefight 时点可用。
 * 供 activationGate 与 actions.firefightPloy.canExecute 共用，保证闸门/动作/UI 同口径。
 */
export function firefightPloyTriggerError(
  state: GameState,
  teamId: TeamId,
  ployId: string,
  targetId?: string,
  success?: "normal" | "critical",
  doctrine?: string,
): string | null {
  if (ployId === "wrath_of_vengeance") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "Wrath of Vengeance 只在 Firefight 子阶段合法";
    }
    const pending = state.pendingWrathOfVengeance;
    if (!pending) {
      return "Wrath of Vengeance 只能在友方 ANGEL OF DEATH 干员反制首个 1AP 动作后使用";
    }
    if (pending.team !== teamId) return `当前 Wrath of Vengeance 响应窗口属于 ${pending.team}`;
    if ((state.firefightPloysUsed?.[teamId] ?? []).includes(ployId)) {
      return `${teamId} 本 TP 已经使用过 Wrath of Vengeance`;
    }
    const op = findOperative(state, pending.operativeId);
    if (!op || !op.keywords.includes("ANGEL OF DEATH")) {
      return "Wrath of Vengeance 只能用于友方 ANGEL OF DEATH 干员";
    }
    if (!state.counteracting) return "Wrath of Vengeance 只在反制期间可用";
    return null;
  }
  if (ployId === "adjust_doctrine") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "Adjust Doctrine 只在 Firefight 子阶段合法";
    }
    if (!state.teams.includes(teamId)) return `未知阵营 ${teamId}`;
    if (state.guardWindow !== null) return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
    if (state.pendingMove !== null) {
      return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
    }
    if (state.counteracting) return "反制不是激活，不能使用 Adjust Doctrine";
    if (!(state.gambitsUsed[teamId] ?? []).includes("combat_doctrine")) {
      return "Adjust Doctrine 需要本 TP 已使用 Combat Doctrine";
    }
    const current = state.combatDoctrine?.[teamId];
    if (current === undefined) return "Adjust Doctrine 需要本 TP 已选择 COMBAT DOCTRINE";
    if ((state.firefightPloysUsed?.[teamId] ?? []).includes(ployId)) {
      return `${teamId} 本 TP 已经使用过 Adjust Doctrine`;
    }
    if (state.activeOperativeId === null) return "Adjust Doctrine 需要在友方 ANGEL OF DEATH 干员激活中使用";
    const active = findOperative(state, state.activeOperativeId);
    if (!active) return `找不到当前激活干员 ${state.activeOperativeId}`;
    if (active.team !== teamId) {
      return `当前激活的是 ${active.team} 的干员，${teamId} 不能使用 Adjust Doctrine`;
    }
    if (!active.keywords.includes("ANGEL OF DEATH")) {
      return "Adjust Doctrine 只能用于友方 ANGEL OF DEATH 干员的激活";
    }
    if (!active.activationStarted || active.activationState !== "ready" || active.order === null) {
      return `${active.id} 不在激活中`;
    }
    if (doctrine === undefined) return "Adjust Doctrine 需要指定要改选的 COMBAT DOCTRINE";
    if (!(["devastator", "tactical", "assault"] as const).includes(doctrine as never)) {
      return `未知 COMBAT DOCTRINE：${doctrine}`;
    }
    if (doctrine === current) return `Adjust Doctrine 需要改选为不同的 COMBAT DOCTRINE（当前 ${current}）`;
    return null;
  }
  if (ployId === "malignant_aura") {
    return "Malignant Aura 只能作为友方 LEGIONARY NURGLE 干员 Shoot 动作的变体使用";
  }
  if (ployId === "shock_assault") {
    return "Shock Assault 只能作为友方 ANGEL OF DEATH 干员在 Charge 后的 Fight 动作变体使用";
  }
  if (ployId === "transhuman_physiology") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "Transhuman Physiology 只在 Firefight 子阶段合法";
    }
    const window = state.pendingRollWindow;
    if (!window || window.kind !== "shoot_defence") {
      return "Transhuman Physiology 只能在友方 ANGEL OF DEATH 干员被射击的防御骰响应窗口中使用";
    }
    if (window.defenderTeam !== teamId) return `当前掷骰响应窗口属于 ${window.turn}`;
    const target = findOperative(state, window.targetId);
    if (!target || !target.keywords.includes("ANGEL OF DEATH")) {
      return "Transhuman Physiology 只能用于友方 ANGEL OF DEATH 干员";
    }
    if ((state.firefightPloysUsed?.[teamId] ?? []).includes(ployId)) {
      return `${teamId} 本 TP 已经使用过 Transhuman Physiology`;
    }
    const pool = window.defencePool;
    const hasNormal =
      pool.coverNormals > 0 ||
      pool.dice.some((d) => d.state === "normal" && d.converted !== true);
    if (!hasNormal) return "Transhuman Physiology 需要至少 1 枚 normal success";
    return null;
  }
  if (ployId === "unending_bloodshed") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "Unending Bloodshed 只在 Firefight 子阶段合法";
    }
    const pending = state.pendingUnendingBloodshed;
    if (!pending) return "Unending Bloodshed 只能在友方 LEGIONARY KHORNE 干员于 Fight 中失能时使用";
    if (pending.team !== teamId) return `当前响应窗口属于 ${pending.team}`;
    if (success === undefined) return "Unending Bloodshed 必须选择一枚未结算的 normal 或 critical success";
    const count =
      pending.operativeId === pending.attackerId
        ? success === "normal"
          ? pending.attackerNormals
          : pending.attackerCriticals
        : success === "normal"
          ? pending.defenderNormals
          : pending.defenderCriticals;
    if (count <= 0) return `${pending.operativeId} 没有未结算的 ${success} success`;
    if ((state.firefightPloysUsed?.[teamId] ?? []).includes(ployId)) {
      return `${teamId} 本 TP 已经使用过 Unending Bloodshed`;
    }
    return null;
  }
  if (ployId !== "mutability_and_change" && ployId !== "sickening_captivation") return null;
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
    return `${ployId} 只在 Firefight 子阶段合法`;
  }
  if (!state.teams.includes(teamId)) return `未知阵营 ${teamId}`;
  if (state.guardWindow !== null) return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
  if (state.pendingMove !== null) {
    return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
  }
  if (state.counteracting) return "反制不是激活，不能使用该 firefight ploy";
  if (state.activeOperativeId === null) return `${ployId} 需要在友方干员激活中使用`;
  const active = findOperative(state, state.activeOperativeId);
  if (!active) return `找不到当前激活干员 ${state.activeOperativeId}`;
  if (active.team !== teamId) {
    return `当前激活的是 ${active.team} 的干员，${teamId} 不能使用 ${ployId}`;
  }
  if (!active.activationStarted || active.activationState !== "ready" || active.order === null) {
    return `${active.id} 不在激活中`;
  }
  if (ployId === "mutability_and_change") {
    if (!active.keywords.includes("LEGIONARY") || !active.keywords.includes("TZEENTCH")) {
      return "Mutability and Change 只能用于友方 LEGIONARY TZEENTCH 干员";
    }
    // 原文「when ... is activated」：在选定 order 开始激活之后、第一个动作之前使用。
    if (active.actionsUsed.size > 0 || active.aplSpent > 0 || active.weaponsUsed.length > 0) {
      return "Mutability and Change 必须在干员执行任何动作之前使用";
    }
    return null;
  }
  // Sickening Captivation（[LG] p.8）
  if (!active.keywords.includes("LEGIONARY") || !active.keywords.includes("SLAANESH")) {
    return "Sickening Captivation 只能用于友方 LEGIONARY SLAANESH 干员";
  }
  if (targetId === undefined || targetId.trim() === "") {
    return "Sickening Captivation 需要选择一个敌方目标";
  }
  const target = findOperative(state, targetId);
  if (!target) return `找不到目标干员 ${targetId}`;
  if (target.team === active.team) return "Sickening Captivation 的目标必须是敌方干员";
  if (!target.deployed) return `目标 ${target.id} 尚未部署`;
  if (target.woundsCurrent <= 0) return `目标 ${target.id} 已失能`;
  if (!isVisible(state, active, target)) return `目标 ${target.id} 对 ${active.id} 不可见`;
  if (baseGap(active, target) > 4) return `目标 ${target.id} 不在 ${active.id} 的 4″ 内`;
  return null;
}

/**
 * MALIGNANT AURA（[LG] p.8，Stage 58 §63）Shoot 变体的触发校验：
 * 原文「when a friendly LEGIONARY NURGLE operative is performing the Shoot action,
 * when you select a valid target」。口径：
 * - 仅 Firefight 子阶段，且当前 `activeOperativeId` 为该干员（正常激活或反制中的 Shoot 均可）；
 * - 无 guardWindow / pendingMove（on guard 打断窗口与剩余移动期间不可用）；
 * - 当前干员关键词须同时含 LEGIONARY 与 NURGLE；
 * - 该阵营本 TP 尚未使用过 Malignant Aura（`firefightPloysUsed` 记录）。
 * 每目标 3″ 内 Piercing 1 由 combat.ts 逐序列判定；CP 由动作 canExecute 校验。
 */
export function malignantAuraTriggerError(state: GameState, attackerId: string): string | null {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
    return "Malignant Aura 只在 Firefight 子阶段合法";
  }
  if (state.guardWindow !== null) return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
  if (state.pendingMove !== null) {
    return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
  }
  if (state.activeOperativeId === null || state.activeOperativeId !== attackerId) {
    return "Malignant Aura 需要由当前激活或反制中的干员使用";
  }
  const active = findOperative(state, attackerId);
  if (!active) return `找不到当前激活干员 ${attackerId}`;
  if (!active.keywords.includes("LEGIONARY") || !active.keywords.includes("NURGLE")) {
    return "Malignant Aura 只能用于友方 LEGIONARY NURGLE 干员";
  }
  if ((state.firefightPloysUsed?.[active.team] ?? []).includes("malignant_aura")) {
    return `${active.team} 本 TP 已经使用过 Malignant Aura`;
  }
  return null;
}

/**
 * SHOCK ASSAULT（[AOD] p.7，Stage 60 §65）Fight 变体的触发校验：
 * 原文「when a friendly ANGEL OF DEATH operative is performing the Fight action during an
 * activation in which it performed the Charge action, at the start of the Resolve Attack Dice step」。
 * 口径：
 * - 仅 Firefight 子阶段、非反制，当前激活者就是该 ANGEL OF DEATH 干员；
 * - 无 guardWindow / pendingMove / 失能响应窗口；
 * - 本次激活已执行过 Charge（`actionsUsed` 含 "charge"）；
 * - 该阵营本 TP 尚未使用过 shock_assault（`firefightPloysUsed`）。
 * 费用（Fight AP + 额外 1CP）与 Shock 武器规则/首次 strike 加伤分别在动作与 combat.ts 处理。
 */
/**
 * AUSPEX（[AOD] p.8，Stage 66 补齐）Shoot 变体触发校验：
 * 原文「when a friendly ANGEL OF DEATH operative performs the Shoot action and you're selecting
 * a valid target, you can use this rule. If you do, until the end of the activation/counteraction,
 * enemy operatives within 8" of that friendly operative cannot be obscured.」
 * 口径：Firefight 子阶段、无 guardWindow / pendingMove、当前激活/反制中的 ANGEL OF DEATH 干员、
 * 阵营已装备 AUSPEX 且本 TP 未使用（使用后写入 `equipmentUsedThisTp` 与 `auspexEffect`）。
 */
export function auspexTriggerError(state: GameState, attackerId: string): string | null {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
    return "AUSPEX 只在 Firefight 子阶段合法";
  }
  if (state.guardWindow !== null) return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
  if (state.pendingMove !== null) {
    return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
  }
  if (state.activeOperativeId === null || state.activeOperativeId !== attackerId) {
    return "AUSPEX 需要由当前激活或反制中的干员在 Shoot 时使用";
  }
  const active = findOperative(state, attackerId);
  if (!active) return `找不到当前激活干员 ${attackerId}`;
  if (!active.keywords.includes("ANGEL OF DEATH")) {
    return "AUSPEX 只能用于友方 ANGEL OF DEATH 干员";
  }
  if (!teamHasEquipment(state, active.team, "auspex")) {
    return `${active.team} 没有装备 AUSPEX`;
  }
  if (equipmentUsedThisTp(state, active.team, "auspex")) {
    return `${active.team} 本 TP 已经使用过 AUSPEX`;
  }
  return null;
}

/**
 * Heroic Leader（[AOD] p.1, p.10，Stage 67）：某阵营在战场上（已部署且未失能）的
 * SPACE MARINE CAPTAIN。其能力由关键词推导（`abilities.ts`）。
 */
export function aodCaptainInKillzone(state: GameState, team: TeamId): Operative | undefined {
  return state.operatives.find(
    (o) => o.team === team && o.deployed && o.woundsCurrent > 0 && hasAodAbility(o, "heroic_leader"),
  );
}

/**
 * Combat Doctrine strategy ploy 的 CP 成本（[AOD] p.1–2, p.6, p.10，Stage 67）：
 * - Doctrine Warfare：该阵营在场军士可用某 Doctrine 时该 Doctrine 首次 0CP（每项每场一次）；
 * - 否则正常 `params.ployCostCp`。
 * `doctrineWarfare: true` 表示本次 0CP 来自 Doctrine Warfare，apply 时须登记已用。
 */
export function combatDoctrineCpCost(
  state: GameState,
  team: TeamId,
  doctrine: CombatDoctrineId,
  params: RuleParams,
): { cp: number; doctrineWarfare: boolean } {
  const soldier = state.operatives.find(
    (o) =>
      o.team === team &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      hasAodAbility(o, "doctrine_warfare") &&
      doctrineWarfareDoctrines(o).includes(doctrine) &&
      !doctrineWarfareUsed(state, team, doctrine),
  );
  if (soldier) return { cp: 0, doctrineWarfare: true };
  return { cp: params.ployCostCp, doctrineWarfare: false };
}

/**
 * Heroic Leader（[AOD] p.1, p.10）选项 1 / 3：某 firefight ploy 能否由 Captain 免费使用。
 * 返回需登记的选项名；不适用返回 null（不消耗 Heroic Leader）。
 * - 选项 1「specified ANGEL OF DEATH operative 即 Captain」：Wrath of Vengeance 的反制者 /
 *   Transhuman Physiology 的被射击者 / Adjust Doctrine 或 Shock Assault 的当前激活者；
 * - 选项 3「Adjust Doctrine」：Captain 在战场且不在敌方 control range 内（由任意友方 AOD 激活中使用）。
 */
export function heroicLeaderFirefightDiscount(
  state: GameState,
  team: TeamId,
  ployId: string,
  params: RuleParams,
): HeroicLeaderOption | null {
  if (heroicLeaderUsedThisTp(state, team) !== undefined) return null;
  const captain = aodCaptainInKillzone(state, team);
  if (!captain) return null;
  if (ployId === "adjust_doctrine") {
    if (state.activeOperativeId === captain.id) return "firefight_ploy";
    const active = state.activeOperativeId ? findOperative(state, state.activeOperativeId) : undefined;
    if (!active || active.team !== team || !active.keywords.includes("ANGEL OF DEATH")) return null;
    return enemiesInControlRange(state, captain, params.controlRangeIn).length === 0
      ? "adjust_doctrine"
      : null;
  }
  if (ployId === "wrath_of_vengeance") {
    return state.pendingWrathOfVengeance?.operativeId === captain.id ? "firefight_ploy" : null;
  }
  if (ployId === "transhuman_physiology") {
    const window = state.pendingRollWindow;
    return window && window.kind === "shoot_defence" && window.targetId === captain.id
      ? "firefight_ploy"
      : null;
  }
  return null;
}

/**
 * firefight ploy 的 CP 成本（Stage 67）：先看既有装备折扣（CHAPTER RELIQUARIES 使 Wrath 0CP，
 * 不消耗 Heroic Leader），再看 HEROIC LEADER 选项 1 / 3。
 */
export function firefightPloyCpCost(
  state: GameState,
  team: TeamId,
  ployId: string,
  params: RuleParams,
): { cp: number; heroicLeaderOption?: HeroicLeaderOption } {
  if (ployId === "wrath_of_vengeance" && wrathOfVengeanceCpCost(state, params) === 0) {
    return { cp: 0 };
  }
  const option = heroicLeaderFirefightDiscount(state, team, ployId, params);
  if (option !== null) return { cp: 0, heroicLeaderOption: option };
  return { cp: params.ployCostCp };
}

export function shockAssaultTriggerError(state: GameState, attackerId: string): string | null {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
    return "Shock Assault 只在 Firefight 子阶段合法";
  }
  if (state.guardWindow !== null) return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
  if (state.pendingMove !== null) {
    return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
  }
  if (state.counteracting) return "Shock Assault 只能在执行过 Charge 的激活中使用，反制不是激活";
  if (state.activeOperativeId === null || state.activeOperativeId !== attackerId) {
    return "Shock Assault 需要由当前激活中的干员使用";
  }
  const active = findOperative(state, attackerId);
  if (!active) return `找不到当前激活干员 ${attackerId}`;
  if (!active.keywords.includes("ANGEL OF DEATH")) {
    return "Shock Assault 只能用于友方 ANGEL OF DEATH 干员";
  }
  if (!active.actionsUsed.has("charge")) {
    return "Shock Assault 需要本次激活先执行过 Charge";
  }
  if ((state.firefightPloysUsed?.[active.team] ?? []).includes("shock_assault")) {
    return `${active.team} 本 TP 已经使用过 Shock Assault`;
  }
  return null;
}

/**
 * 引擎级闸门。v4 §1.2 的「引擎管能不能做」必须集中在这一处，而不是散落到每个动作里——
 * 否则一个 canExecute 恒真的动作就能绕过 APL 上限（本轮实测踩过）。
 * 返回 null 表示放行，返回字符串表示拒绝理由。
 *
 * 依据：阶段流与交替激活 [LR] p.1；APL 是本次激活的 AP 上限 [UL] p.8；
 * 同一动作每次激活限一次 [LR] p.1，例外见 Operative.repeatExceptions；
 * 每次激活必须先选 order，且同一时刻只有一枚干员处于激活中。
 */
export function activationGate(state: GameState, action: Action, params: RuleParams): string | null {
  // ---- DEVASTATING ONSLAUGHT 响应窗口：只能由 BUTCHER 免费 Charge 或响应方放弃 ----
  if (state.pendingDevastatingOnslaught !== undefined) {
    const window = state.pendingDevastatingOnslaught;
    if (action.kind === "onslaught_charge") {
      if (action.actorId !== window.operativeId) {
        return `当前 Devastating Onslaught 响应窗口只能由 ${window.operativeId}（${window.team}）执行免费 Charge`;
      }
      const op = findOperative(state, action.actorId);
      if (!op || op.team !== window.team) {
        return `Devastating Onslaught 行动者必须属于响应方 ${window.team}`;
      }
      const spec = action.spec;
      if (!spec || spec.kind !== "onslaught_charge") {
        return "Devastating Onslaught Charge 缺少动作参数";
      }
      const raw = spec as unknown as Record<string, unknown>;
      const allowed = new Set(["id", "kind", "actorId", "targetId", "to", "teleport"]);
      if (Object.keys(raw).some((key) => !allowed.has(key))) {
        return "Devastating Onslaught Charge 含多余字段";
      }
      if (
        spec.id !== action.id ||
        spec.actorId !== action.actorId ||
        typeof spec.targetId !== "string" ||
        spec.targetId.trim() === ""
      ) {
        return "Devastating Onslaught Charge 缺少合法目标参数";
      }
      if (
        !spec.to ||
        typeof spec.to !== "object" ||
        typeof spec.to.x !== "number" ||
        typeof spec.to.y !== "number" ||
        !Number.isFinite(spec.to.x) ||
        !Number.isFinite(spec.to.y)
      ) {
        return "Devastating Onslaught Charge 缺少合法落点参数";
      }
      if (raw.teleport !== undefined && raw.teleport !== true) {
        return "Devastating Onslaught Charge 的 teleport 只能缺省或为 true";
      }
      return null;
    }
    if (action.kind === "skip_devastating_onslaught") {
      if (action.actorId !== window.team) {
        return `当前 Devastating Onslaught 响应窗口属于 ${window.team}`;
      }
      const spec = action.spec;
      if (!spec || spec.kind !== "skip_devastating_onslaught") {
        return "skip_devastating_onslaught 缺少动作参数";
      }
      const raw = spec as unknown as Record<string, unknown>;
      if (
        Object.keys(raw).some((key) => key !== "id" && key !== "kind" && key !== "actorId") ||
        spec.id !== action.id ||
        spec.actorId !== action.actorId
      ) {
        return "skip_devastating_onslaught 只允许带 { id, kind, actorId }";
      }
      return null;
    }
    return `等待 ${window.team} 处理 Devastating Onslaught 响应窗口（免费 Charge 或放弃）`;
  }
  if (action.kind === "onslaught_charge" || action.kind === "skip_devastating_onslaught") {
    return "当前没有 Devastating Onslaught 响应窗口";
  }

  // ---- TILTING SHIELDS 响应窗口（对手掷初始攻击骰后、重掷前）：只能由轮到的阵营使用或放弃 ----
  if (state.pendingTiltingShields !== undefined) {
    const window = state.pendingTiltingShields;
    if (action.kind === "use_tilting_shields" || action.kind === "decline_tilting_shields") {
      return action.actorId === window.turn
        ? null
        : `当前 TILTING SHIELDS 响应窗口等待 ${window.turn} 响应`;
    }
    return `等待 ${window.turn} 处理 TILTING SHIELDS 响应窗口（使用或放弃）`;
  }
  if (action.kind === "use_tilting_shields" || action.kind === "decline_tilting_shields") {
    return "当前没有 TILTING SHIELDS 响应窗口";
  }
  // ---- 掷骰响应窗口（Command Re-roll）：只能由轮到的阵营重掷自己的骰子或放弃 ----
  if (state.pendingRollWindow !== undefined) {
    const window = state.pendingRollWindow;
    if (action.kind === "pass_command_reroll") {
      return action.actorId === window.turn ? null : `当前掷骰窗口等待 ${window.turn} 响应`;
    }
    if (action.kind === "command_re_roll") {
      if (action.actorId !== window.turn) return `当前掷骰窗口等待 ${window.turn} 响应`;
      const spec = action.spec?.kind === "command_re_roll" ? action.spec : null;
      if (!spec) return "Command Re-roll 缺少动作参数";
      if (spec.pool === "defence" && window.kind !== "shoot_defence") {
        return "当前窗口不能重掷防御骰";
      }
      if (spec.pool === "attack" && window.kind === "shoot_defence") {
        return "防御骰窗口不能重掷攻击骰";
      }
      return null;
    }
    const windowPloy =
      action.kind === "firefight_ploy" && action.spec?.kind === "firefight_ploy"
        ? action.spec.ployId
        : null;
    if (windowPloy === "transhuman_physiology") {
      if (action.actorId !== window.turn) return `当前掷骰窗口等待 ${window.turn} 响应`;
      if (window.kind !== "shoot_defence") {
        return "Transhuman Physiology 只在防御骰响应窗口中使用";
      }
      // 继续走下方通用 firefight_ploy 闸门（阶段 / 触发条件 / 每 TP 一次校验）
    } else {
      return `等待 ${window.turn} 处理掷骰响应窗口（Command Re-roll 或放弃）`;
    }
  }
  if (action.kind === "command_re_roll" || action.kind === "pass_command_reroll") {
    return "当前没有掷骰响应窗口";
  }
  // ---- WRATH OF VENGEANCE 反制响应窗口：只能由对应阵营使用 ploy 或放弃 ----
  if (state.pendingWrathOfVengeance !== undefined) {
    const pending = state.pendingWrathOfVengeance;
    if (action.kind === "skip_wrath_of_vengeance") {
      return action.actorId === pending.team ? null : `当前 Wrath of Vengeance 响应窗口属于 ${pending.team}`;
    }
    if (action.kind === "firefight_ploy") {
      if (action.actorId !== pending.team) return `当前 Wrath of Vengeance 响应窗口属于 ${pending.team}`;
      const spec = action.spec?.kind === "firefight_ploy" ? action.spec : null;
      return firefightPloyTriggerError(
        state,
        action.actorId,
        spec?.ployId ?? "",
        spec?.targetId,
        spec?.success,
        spec?.doctrine,
      );
    }
    return `等待 ${pending.team} 处理 Wrath of Vengeance 响应窗口（或放弃）`;
  }
  if (action.kind === "skip_wrath_of_vengeance") {
    return "当前没有 Wrath of Vengeance 响应窗口";
  }
  // ---- Unending Bloodshed 失能前响应窗口：只能由对应阵营响应或放弃 ----
  if (state.pendingUnendingBloodshed !== undefined) {
    const pending = state.pendingUnendingBloodshed;
    if (action.kind === "skip_unending_bloodshed") {
      return action.actorId === pending.team ? null : `当前响应窗口属于 ${pending.team}`;
    }
    if (action.kind === "firefight_ploy") {
      if (action.actorId !== pending.team) return `当前响应窗口属于 ${pending.team}`;
      const spec = action.spec?.kind === "firefight_ploy" ? action.spec : null;
      return firefightPloyTriggerError(
        state,
        action.actorId,
        spec?.ployId ?? "",
        spec?.targetId,
        spec?.success,
      );
    }
    return `等待 ${pending.team} 处理 Unending Bloodshed 响应窗口（或放弃）`;
  }
  if (action.kind === "skip_unending_bloodshed") {
    return "当前没有 Unending Bloodshed 响应窗口";
  }
  // ---- on guard 打断窗口：只有该阵营可打断或放弃 ----
  if (state.guardWindow !== null) {
    if (action.kind === "skip_guard") {
      return action.actorId === state.guardWindow ? null : `现在轮到 ${state.guardWindow} 处理 on guard 窗口`;
    }
    if (action.kind === "on_guard_interrupt") {
      const op = findOperative(state, action.actorId);
      if (!op || op.team !== state.guardWindow) return `只有 ${state.guardWindow} 的 on guard 干员可以打断`;
      return null;
    }
    return `等待 ${state.guardWindow} 处理 on guard 打断窗口`;
  }
  if (action.kind === "skip_guard" || action.kind === "on_guard_interrupt") {
    return `${action.kind} 只在 on guard 打断窗口合法`;
  }

  // ---- 嵌入 Operate Hatch 的 Dash/Reposition：未走完剩余移动前只能 finish_move ----
  if (state.pendingMove !== null && action.kind !== "finish_move") {
    return `必须先完成 ${state.pendingMove.actorId} 的剩余移动（finish_move）`;
  }

  // ---- Approved Ops：独立规则内核；旧的 mission gambit / initiative 流程不可调用 ----
  if (state.mode === "approved_ops" && state.approvedOps) {
    if (action.kind === "approved_ops") {
      if (!action.spec || action.spec.kind !== "approved_ops") return "Approved Ops 动作缺少参数";
      const err = approvedOpsActivationGate(state, action.spec, params);
      if (err) return err;
      if (!findOperative(state, action.actorId)) return null;
    } else if (
      action.kind === "start_deployment" || action.kind === "choose_drop_zone" ||
      action.kind === "roll_initiative" || action.kind === "choose_initiative" ||
      action.kind === "pass_gambit" || action.kind === "strategic_gambit"
    ) {
      return "Approved Ops 对局必须使用 approved_ops 流程动作，不能调用旧任务/开放对战流程";
    }
  }

  // ---- 流程动作（不属于某枚干员） ----
  if (action.kind === "start_deployment") {
    return state.phase === "setup" ? null : "start_deployment 只在 setup 阶段合法";
  }
  if (action.kind === "choose_drop_zone") {
    if (state.mode !== "open_play") {
      return "choose_drop_zone 只在无任务开放对战合法（任务对局部署区由任务包给定）";
    }
    if (state.phase !== "deploy") return "choose_drop_zone 只在 deploy 阶段合法";
    if (state.operatives.some((o) => o.deployed)) return "已有干员部署，不能再选部署区";
    if (Object.keys(state.dropZones).length > 0) return "部署区已经选定";
    if (action.actorId !== state.initiative) {
      return `只有部署 initiative 方（${state.initiative ?? "无"}）可以选择部署区`;
    }
    return null;
  }
  if (action.kind === "roll_initiative") {
    if (state.phase !== "turning_point" || state.subPhase !== "strategy") {
      return "roll_initiative 只在 Strategy phase 合法";
    }
    return state.strategyStep === "roll" ? null : "本 TP 的 initiative 已经掷过";
  }
  if (action.kind === "choose_initiative") {
    if (state.phase !== "turning_point" || state.subPhase !== "strategy" || state.strategyStep !== "decide") {
      return "choose_initiative 只在 initiative 待决定的 Strategy phase 合法";
    }
    if (action.actorId !== state.initiativeDecider) {
      return `只有 ${state.initiativeDecider} 有权决定 initiative`;
    }
    return null;
  }
  if (action.kind === "pass_gambit" || action.kind === "strategic_gambit") {
    if (state.phase !== "turning_point" || state.subPhase !== "strategy" || state.strategyStep !== "gambits") {
      return `${action.kind} 只在 Strategy phase 的 gambit 轮次合法`;
    }
    if (action.actorId !== state.activeTeam) return `现在轮到 ${state.activeTeam} 行动`;
    const spec = action.spec?.kind === "strategic_gambit" ? action.spec : null;
    if (spec?.ployId === "combat_doctrine") {
      if (spec.doctrine === undefined) return "Combat Doctrine 需要选择一种 COMBAT DOCTRINE";
      if (!(["devastator", "tactical", "assault"] as const).includes(spec.doctrine)) {
        return `未知 COMBAT DOCTRINE：${String(spec.doctrine)}`;
      }
    }
    if (spec?.ployId === "adaptive_tactics") {
      const err = adaptiveTacticsError(state, action.actorId, spec.tacticFrom, spec.tacticTo);
      if (err !== null) return err;
    }
    return null;
  }
  if (action.kind === "firefight_ploy") {
    if (state.phase !== "turning_point") return "firefight_ploy 只在 turning_point 阶段合法";
    if (state.subPhase !== "firefight") return "firefight_ploy 只在 Firefight 子阶段合法";
    if (!state.teams.includes(action.actorId)) return `未知阵营 ${action.actorId}`;
    const spec = action.spec?.kind === "firefight_ploy" ? action.spec : null;
    return firefightPloyTriggerError(
      state,
      action.actorId,
      spec?.ployId ?? "",
      spec?.targetId,
      spec?.success,
      spec?.doctrine,
    );
  }
  if (action.kind === "unleash_daemon") {
    // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：当前激活中的 ANOINTED 干员的 0AP 规则；
    // 细节合法性（每场一次、关键词、门控）由动作 canExecute 判定。
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "UNLEASH DAEMON 只在 Firefight 子阶段合法";
    }
    if (state.counteracting) return "反制中不能使用 UNLEASH DAEMON";
    if (state.activeOperativeId !== action.actorId) {
      return "UNLEASH DAEMON 只能由当前激活中的干员使用";
    }
    return null;
  }
  if (action.kind === "heroic_leader_combat_doctrine") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "Heroic Leader 使用 Combat Doctrine 只在 Firefight 子阶段合法";
    }
    if (!state.teams.includes(action.actorId)) return `未知阵营 ${action.actorId}`;
    return null;
  }
  if (action.kind === "counteract") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "counteract 只在 Firefight 子阶段合法";
    }
    const op = findOperative(state, action.actorId);
    if (!op) return `找不到干员 ${action.actorId}`;
    if (!op.deployed) return `${op.id} 尚未部署`;
    if (!isCounteractWindow(state, op.team)) return "当前不是该方的 counteract 窗口";
    if (op.activationState !== "expended") return `${op.id} 尚未 expended，不能 counteract`;
    if (op.counteractedThisTp) return `${op.id} 本 TP 已 counteract 过`;
    if (op.cannotCounteractThisTp) {
      return `${op.id} 本 TP 已作为 on guard 打断过，不能再 counteract（[UL] p.8）`;
    }
    if (op.order !== "engage" && !op.counteractAnyOrder) {
      return `${op.id} 不是 Engage order，不能 counteract（[LR] p.1）`;
    }
    if (op.statuses.has(SHOCKWAVE_TOKEN)) {
      return `${op.id} 带 Shockwave token，不能执行行动（[HG] p.2）`;
    }
    return null;
  }
  if (action.kind === "skip_counteract") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "skip_counteract 只在 Firefight 子阶段合法";
    }
    if (state.counteracting) {
      return state.activeTeam === action.actorId ? null : `现在轮到 ${state.activeTeam} 反制`;
    }
    return isCounteractWindow(state, action.actorId) ? null : "当前不是该方的 counteract 窗口";
  }

  // ---- 以下动作 actorId 都是干员 id ----
  const op = findOperative(state, action.actorId);
  if (!op) return `找不到干员 ${action.actorId}`;

  if (action.kind === "finish_move") {
    if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
      return "finish_move 只在 turning_point 的 Firefight 子阶段合法";
    }
    if (state.counteracting) return "反制中不能完成剩余移动";
    if (!op.deployed) return `${op.id} 尚未部署`;
    if (shockwaveBlocks(state, op)) {
      return `${op.id} 带 Shockwave token，须等所有不带 Shockwave token 的友方 expended 后才能行动（[HG] p.2）`;
    }
    if (state.activeOperativeId !== op.id || !op.activationStarted) {
      return `${op.id} 不是当前激活中的干员`;
    }
    if (op.activationState !== "ready") return `${op.id} 已 expended`;
    if (!state.pendingMove || state.pendingMove.actorId !== op.id) {
      return `${op.id} 没有待完成的剩余移动`;
    }
    return null;
  }

  if (action.kind === "deploy") {
    if (state.phase !== "deploy") return "部署动作只在 deploy 阶段合法";
    if (op.deployed) return `${op.id} 已经部署`;
    if (op.team !== state.activeTeam) return `现在轮到 ${state.activeTeam} 部署`;
    return null;
  }
  if (state.phase !== "turning_point") return `${action.kind} 只在 turning_point 阶段合法`;

  // Ploy 是玩家在火拼/策略阶段付 CP 使用的东西，不占某个干员的激活窗口
  if (action.kind === "spend_cp") return null;

  if (state.subPhase !== "firefight") return `${action.kind} 只在 Firefight 子阶段合法`;

  if (action.kind === "activate") {
    if (!op.deployed) return `${op.id} 尚未部署`;
    if (state.counteracting) return "反制进行中，不能开始新的激活";
    if (op.team !== state.activeTeam) return `现在轮到 ${state.activeTeam} 激活`;
    if (op.activationState !== "ready") return `${op.id} 已 expended`;
    if (state.activeOperativeId !== null) return `当前已有激活中的干员 ${state.activeOperativeId}`;
    if (op.activationStarted) return `${op.id} 本次激活已经开始，order 要先于任何动作选定`;
    if (shockwaveBlocks(state, op)) {
      return `${op.id} 带 Shockwave token，须等所有不带 Shockwave token 的友方 expended 后才能激活（[HG] p.2）`;
    }
    return null;
  }
  if (action.kind === "end_activation") {
    if (state.counteracting) return `${op.id} 正在反制，做完 1AP 动作后会自动结束`;
    if (state.activeOperativeId !== op.id || !op.activationStarted) {
      return `${op.id} 不是当前激活中的干员`;
    }
    return null;
  }
  if (action.kind === "infernal_pact") {
    if (state.counteracting) return "反制不是激活，不能使用 Infernal Pact";
    if (!op.deployed) return `${op.id} 尚未部署`;
    if (state.activeOperativeId !== op.id) return `${op.id} 不是当前激活中的干员`;
    if (!op.activationStarted || op.activationState !== "ready" || op.order === null) {
      return `${op.id} 不在激活中`;
    }
    if (!op.keywords.includes("LEGIONARY") || !op.keywords.includes("WARRIOR")) {
      return "Infernal Pact 只能用于友方 LEGIONARY WARRIOR 干员";
    }
    // 原文「when ... is activated」：在选定 order 开始激活之后、第一个动作之前使用。
    if (op.actionsUsed.size > 0 || op.aplSpent > 0 || op.weaponsUsed.length > 0) {
      return "Infernal Pact 必须在干员执行任何动作之前使用";
    }
    if (op.marksLockedThisTp === true) {
      return `${op.id} 本 TP 的 Marks of Chaos 已被 Mutability and Change 锁定`;
    }
    if (state.infernalPactUsed?.[op.team] === true) {
      return `${op.team} 本场战斗已经使用过 Infernal Pact`;
    }
    const spec = action.spec?.kind === "infernal_pact" ? action.spec : null;
    if (!spec) return "Infernal Pact 缺少动作参数";
    if (!(MARK_OF_CHAOS_KEYWORDS as readonly string[]).includes(spec.mark)) {
      return `Infernal Pact 的目标 Mark 非法：${spec.mark}`;
    }
    if (markOfChaos(op) === spec.mark) {
      return `${op.id} 已经是 ${spec.mark}，Infernal Pact 必须改成另一个 Mark`;
    }
    return null;
  }
  if (!isOperativeAction(action.kind)) return `未知或当前不可用的动作 ${action.kind}`;

  if (!op.deployed) return `${op.id} 尚未部署`;
  if (shockwaveBlocks(state, op)) {
    return `${op.id} 带 Shockwave token，须等所有不带 Shockwave token 的友方 expended 后才能行动（[HG] p.2）`;
  }
  const cost = actionCost(action, state, params);
  const variantError =
    action.kind === "shoot" && action.spec?.kind === "shoot" && action.spec.malignantAura === true
      ? malignantAuraTriggerError(state, op.id)
      : action.kind === "shoot" && action.spec?.kind === "shoot" && action.spec.auspex === true
        ? auspexTriggerError(state, op.id)
        : action.kind === "fight" &&
          action.spec?.kind === "fight" &&
          action.spec.shockAssault === true
        ? shockAssaultTriggerError(state, op.id)
        : null;
  if (state.counteracting) {
    if (state.activeOperativeId !== op.id) return `${op.id} 不是当前反制中的干员`;
    if (action.kind === "guard") return `${op.id} 反制时不能做 Guard（[UL] p.3）`;
    if (
      state.wrathExtraAction !== undefined &&
      action.kind === state.wrathExtraAction.firstActionKind
    ) {
      return `Wrath of Vengeance 的第二个动作不能与第一个动作相同（${action.kind}）`;
    }
    if (cost.ap !== 1) {
      return `${op.id} 反制只能做 1AP 动作（${action.kind} 需 ${cost.ap}AP，[UL] p.3）`;
    }
    if (variantError) return variantError;
    return null;
  }
  if (state.activeOperativeId !== op.id) return `${op.id} 不是当前激活中的干员`;
  if (!op.activationStarted) return `${op.id} 尚未开始激活（先选定 order）`;
  if (op.activationState !== "ready") return `${op.id} 已 expended`;
  if (op.order === null) return `${op.id} 尚未选定 order`;
  if (cost.ap > 0 && aplRemaining(op) < cost.ap) {
    return `${op.id} 的 APL 已用尽（剩 ${aplRemaining(op)}，需 ${cost.ap}）`;
  }
  if (!canRepeat(op, action.kind)) {
    return `${op.id} 本次激活已做过 ${action.kind}`;
  }
  // 一个动作同时包含的其他动作（如嵌入 Operate Hatch 的 Dash/Reposition）同样受每次激活限一次约束
  for (const extra of action.includesActions ?? []) {
    if (!canRepeat(op, extra)) return `${op.id} 本次激活已做过 ${extra}`;
  }
  if (action.kind === "guard" && !canRepeat(op, "shoot")) {
    return `${op.id} 本次激活已做过 Shoot（Guard 视为 Shoot 动作，[TW] p.7）`;
  }
  if (action.kind === "hatchway_fight" && !canRepeat(op, "fight")) {
    return `${op.id} 本次激活已做过 Fight（Hatchway Fight 视为 Fight 动作，[TW] p.7）`;
  }
  if (variantError) return variantError;
  return null;
}

/** 枚举合法动作。AI 只能从这个清单里挑，这是「AI 造不出非法状态」的唯一保证。 */
export function legalActions(candidates: Action[], state: GameState, ctx: Context): Action[] {
  return candidates.filter((a) => activationGate(state, a, ctx.params) === null && a.canExecute(state, ctx));
}

export interface Committed {
  ok: true;
  state: GameState;
  step: ReplayStep;
  hash: string;
}

export interface Rejected {
  ok: false;
  /** illegal = canExecute 就为假；aborted = 动作中途做不完。两者都不改状态、不扣成本。 */
  reason: "illegal" | "aborted";
  detail: string;
  hash: string;
}

/**
 * 反制动作完成后的收尾（[AOD] p.7，Stage 65 §71）：
 * - 若本动作是 Wrath of Vengeance 授予的第二个动作：清除授予并结束反制；
 * - 否则若反制者为友方 ANGEL OF DEATH、本 TP 未用 Wrath、CP 足够：打开 Wrath 响应窗口
 *   （不结束反制，等待使用或放弃）；否则按原规则结束反制。
 */
function finishCounteractionAction(
  next: GameState,
  actorId: string,
  team: TeamId,
  actionKind: ActionKind,
  params: RuleParams,
): void {
  const op = findOperative(next, actorId);
  if (next.wrathExtraAction !== undefined) {
    delete next.wrathExtraAction;
    if (op) op.counteractedThisTp = true;
    advanceTurn(next, params, team);
    return;
  }
  if (
    state_isWrathEligible(next, op, team, params)
  ) {
    next.pendingWrathOfVengeance = { team, operativeId: actorId, firstActionKind: actionKind };
    return;
  }
  if (op) op.counteractedThisTp = true;
  advanceTurn(next, params, team);
}

function state_isWrathEligible(
  state: GameState,
  op: Operative | undefined,
  team: TeamId,
  params: RuleParams,
): boolean {
  return (
    state.counteracting &&
    op !== undefined &&
    op.keywords.includes("ANGEL OF DEATH") &&
    !(state.firefightPloysUsed?.[team] ?? []).includes("wrath_of_vengeance") &&
    (state.cp[team] ?? 0) >= params.ployCostCp
  );
}

/** 响应窗口关闭后，继续原 Fight 动作被暂停的回合交接 / on guard 收尾。 */
function finishUnendingBloodshedResponse(
  next: GameState,
  pending: NonNullable<GameState["pendingUnendingBloodshed"]>,
  params: RuleParams,
): void {
  if (pending.actionKind === "on_guard_interrupt") {
    if (
      pending.interruptedOperativeId !== undefined &&
      pending.interruptedTeam !== undefined &&
      !findOperative(next, pending.interruptedOperativeId)
    ) {
      advanceTurn(next, params, pending.interruptedTeam);
    }
    return;
  }
  const actorAfter = findOperative(next, pending.actorId);
  if (next.counteracting) {
    finishCounteractionAction(next, pending.actorId, pending.actorTeam, pending.actionKind, params);
  } else if (!actorAfter) {
    advanceTurn(next, params, pending.actorTeam);
  } else {
    openGuardWindowAfterAction(next, pending.actorId, params);
  }
}

/** 干员动作完成后的统一收尾（被掷骰窗口/失能响应窗口延后时由窗口关闭步骤补做）。 */
function completeOperativeActionTail(
  next: GameState,
  meta: { kind: ActionKind; actorId: string; actorTeam: TeamId; counteracting: boolean },
  params: RuleParams,
): void {
  if (OBJECTIVE_CONTROL_ACTIONS.includes(meta.kind)) {
    refreshObjectiveControl(next, params);
  }
  if (!isOperativeAction(meta.kind)) return;
  const actorAfter = findOperative(next, meta.actorId);
  if (actorAfter && meta.kind !== "guard") actorAfter.onGuard = false;
  if (meta.counteracting) {
    finishCounteractionAction(next, meta.actorId, meta.actorTeam, meta.kind, params);
  } else if (!actorAfter) {
    advanceTurn(next, params, meta.actorTeam);
  } else {
    openGuardWindowAfterAction(next, meta.actorId, params);
  }
}

/** 关闭最后一道掷骰窗口后，补做原动作被延后的收尾。 */
function finishRollWindowAction(
  next: GameState,
  window: NonNullable<GameState["pendingRollWindow"]>,
  params: RuleParams,
): void {
  if (window.actionKind === "on_guard_interrupt") {
    refreshObjectiveControl(next, params);
    if (
      window.interruptedOperativeId !== undefined &&
      window.interruptedTeam !== undefined &&
      !findOperative(next, window.interruptedOperativeId)
    ) {
      advanceTurn(next, params, window.interruptedTeam);
    }
    return;
  }
  completeOperativeActionTail(
    next,
    {
      kind: window.actionKind,
      actorId: window.actorId,
      actorTeam: window.actorTeam,
      counteracting: window.counteracting,
    },
    params,
  );
}

/** TILTING SHIELDS 窗口全部关闭后，补做原 Fight 动作被延后的收尾。 */
function finishTiltingShieldsAction(
  next: GameState,
  window: NonNullable<GameState["pendingTiltingShields"]>,
  params: RuleParams,
): void {
  if (window.actionKind === "on_guard_interrupt") {
    refreshObjectiveControl(next, params);
    if (
      window.interruptedOperativeId !== undefined &&
      window.interruptedTeam !== undefined &&
      !findOperative(next, window.interruptedOperativeId)
    ) {
      advanceTurn(next, params, window.interruptedTeam);
    }
    return;
  }
  completeOperativeActionTail(
    next,
    {
      kind: window.actionKind,
      actorId: window.actorId,
      actorTeam: window.actorTeam,
      counteracting: window.counteracting,
    },
    params,
  );
}

export function commit(state: GameState, action: Action, ctx: Context): Committed | Rejected {
  const before = stateHash(state);
  const actorBefore = findOperative(state, action.actorId);
  const responseBefore = state.pendingUnendingBloodshed;
  const onslaughtBefore = state.pendingDevastatingOnslaught;
  const rollBefore = state.pendingRollWindow;
  const tiltingBefore = state.pendingTiltingShields;

  const gate = activationGate(state, action, ctx.params);
  if (gate) {
    return { ok: false, reason: "illegal", detail: `动作 ${action.id} 被引擎闸门拦下：${gate}`, hash: before };
  }
  if (!action.canExecute(state, ctx)) {
    return { ok: false, reason: "illegal", detail: `动作 ${action.id} 在当前状态下不合法`, hash: before };
  }

  const cost = actionCost(action, state, ctx.params);
  const result = action.apply(state, ctx);
  if ("aborted" in result) {
    // 关键：这里返回的是原 state，不是 result。回滚就是「什么都不做」。
    return { ok: false, reason: "aborted", detail: result.reason, hash: before };
  }

  const next = payCost(result, action, state, cost);
  // QUICKSILVER SPEED（[LG] p.7, p.11）：本 TP 已使用该 ploy 的阵营，
  // 其干员执行移动动作（Reposition / Dash / Fall Back / Charge）后记入 movedThisTp。
  if (
    actorBefore &&
    (action.kind === "reposition" ||
      action.kind === "dash" ||
      action.kind === "fall_back" ||
      action.kind === "charge" ||
      action.kind === "onslaught_charge")
  ) {
    markMovedThisTp(next, actorBefore);
  }
  // 响应窗口尚在（含刚打开/切换），或本步刚关闭响应窗口：动作收尾（目标控制权、激活结束/交接、
  // Guard 窗口）必须等掷骰窗口、失能者响应与 DEVASTATING ONSLAUGHT 响应全部结束后才执行。
  if (
    next.pendingDevastatingOnslaught !== undefined ||
    next.pendingRollWindow !== undefined ||
    next.pendingUnendingBloodshed !== undefined ||
    next.pendingTiltingShields !== undefined
  ) {
    // 延后收尾：等窗口关闭步骤补做。
  } else if (onslaughtBefore !== undefined) {
    // 本步关闭了 DEVASTATING ONSLAUGHT 响应窗口（apply 已完成交接与按需控制权刷新）。
  } else if (rollBefore !== undefined) {
    // 本步关闭了最后一道掷骰窗口（且未随即打开失能窗口）：补做原动作收尾。
    finishRollWindowAction(next, rollBefore, ctx.params);
  } else if (tiltingBefore !== undefined) {
    // 本步关闭了最后一道 TILTING SHIELDS 窗口（且未随即打开其它窗口）：补做原动作收尾。
    finishTiltingShieldsAction(next, tiltingBefore, ctx.params);
  } else if (next.mode === "approved_ops" && next.approvedOps && action.kind === "approved_ops") {
    // AO 的流程/任务动作只更新状态，绝不进入旧版 operative 回合交接。
    refreshObjectiveControl(next, ctx.params);
  } else if (responseBefore !== undefined) {
    refreshObjectiveControl(next, ctx.params);
    finishUnendingBloodshedResponse(next, responseBefore, ctx.params);
  } else {
    if (OBJECTIVE_CONTROL_ACTIONS.includes(action.kind)) {
      refreshObjectiveControl(next, ctx.params);
    }
    if (isOperativeAction(action.kind) && actorBefore) {
      const actorAfter = findOperative(next, action.actorId);
      // 执行任何动作即离开 on guard（[TW] p.7；[UL] p.4 增补「moves or is set up」；
      // counteracting 做的事也在此列，FAQ [UL] p.8）；Guard 动作本身重新进入 on guard。
      if (actorAfter && action.kind !== "guard") actorAfter.onGuard = false;
      if (state.counteracting) {
        // 反制默认只做一次 1AP 动作；Stage 65 起 AOD 反制者首个动作后可开 Wrath of Vengeance 窗口。
        finishCounteractionAction(next, action.actorId, actorBefore.team, action.kind, ctx.params);
      } else if (!actorAfter) {
        // 当前激活干员在动作中失能：激活立即结束并交接回合（[UL] p.3）。
        advanceTurn(next, ctx.params, actorBefore.team);
      } else {
        // 敌方刚做完一个动作：可能打开对方 on guard 打断窗口（[TW] p.7）
        openGuardWindowAfterAction(next, action.actorId, ctx.params);
      }
    }
  }
  // 所有响应窗口、后续动作与回合收尾完成之后才检查全灭。
  if (next.eliminationRules !== undefined) settleElimination(next);
  const rngDraws = next.rng.drawn - state.rng.drawn;

  const step: ReplayStep = {
    seq: 0, // 由 replay.ts 追加时填写
    phase: state.phase,
    actorId: action.actorId,
    actionId: action.id,
    actionKind: action.kind,
    cost: { ...cost },
    rngDraws,
    ...(action.spec ? { action: structuredClone(action.spec) } : {}),
  };

  return { ok: true, state: next, step, hash: stateHash(next) };
}

/**
 * 成本在 apply 之后才扣，且扣在 apply 的结果上。
 * 顺序反了就会出现「移动失败但 AP 已扣」——那是 v4 §3.1 明确禁止的写法。
 */
function payCost(next: GameState, action: Action, before: GameState, cost: ActionCost): GameState {
  const out = next;
  const actor = findOperative(out, action.actorId);

  // 只有正常激活中的干员动作进入 AP/动作限次台账；流程图动作、ploy、反制（免费）都不算
  if (actor && isOperativeAction(action.kind)) {
    if (!before.counteracting) {
      actor.aplSpent += cost.ap;
      actor.actionsUsed.add(action.kind);
      // Guard 视为 Shoot、Hatchway Fight 视为 Fight（[TW] p.7）：计入「同一动作每次激活一次」
      if (action.kind === "guard") actor.actionsUsed.add("shoot");
      if (action.kind === "hatchway_fight") actor.actionsUsed.add("fight");
      // 复合动作包含的其他动作（如移动中嵌入的 Operate Hatch，[TW] p.3）
      for (const extra of action.includesActions ?? []) actor.actionsUsed.add(extra);
      // Astartes（[AOD] p.5 / [LG] p.6）：每次激活可做两次 Shoot 或两次 Fight 的计数。
      // 只在带 Astartes 的干员第一次行动后写入（`astartesRepeatUsed` 缺省不写 ⇒ 旧状态哈希不变）。
      if (actor.astartes?.repeat === "shoot_fight_max2") {
        const used = actor.astartesRepeatUsed ?? { shoot: 0, fight: 0 };
        if (action.kind === "shoot") {
          const specWeaponId =
            action.spec?.kind === "shoot" ? action.spec.weaponId : undefined;
          // apply 已把实际选中的武器写入 weaponsUsed（末位就是本次动作的武器），作为未显式指定 weaponId 时的回退。
          const usedWeaponId = specWeaponId ?? actor.weaponsUsed[actor.weaponsUsed.length - 1];
          const firstShootWeaponId =
            used.shoot === 0 ? (usedWeaponId ?? used.firstShootWeaponId) : used.firstShootWeaponId;
          actor.astartesRepeatUsed = {
            ...used,
            shoot: used.shoot + 1,
            ...(firstShootWeaponId !== undefined ? { firstShootWeaponId } : {}),
          };
        } else if (action.kind === "fight" || action.kind === "hatchway_fight") {
          actor.astartesRepeatUsed = { ...used, fight: used.fight + 1 };
        }
      }
    }
    // 是否以减费 AP 做过 Breach（[TW] p.4「or vice versa」互斥用）
    if (action.kind === "breach" && cost.ap < action.cost.ap) {
      actor.breachAtReducedCost = true;
    }
  }

  if (cost.cp && cost.cp > 0) {
    const team = actor?.team ?? (out.teams.includes(action.actorId) ? action.actorId : undefined);
    if (!team) throw new Error(`动作 ${action.id} 要扣 CP，但找不到行动者 ${action.actorId} 的阵营`);
    const have = before.cp[team] ?? 0;
    out.cp = { ...out.cp, [team]: have - cost.cp };
    out.cpLedger = [
      ...out.cpLedger,
      { tp: before.tp, team, delta: -cost.cp, reason: action.cpReason ?? "mission_action" },
    ];
  }

  return out;
}
