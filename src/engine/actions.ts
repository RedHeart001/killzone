import { circleFitsInZone, distance } from "../geometry";
import { circleFitsOnBoard } from "./board";
import { eliminationPathClear, eliminationPlacementValid } from "./eliminationArena";
import { tacticAllowsChargeInControlRange, tacticReducesFallBackAp } from "./chapterTactics";
import {
  baseTouchesAccessPoint,
  findAccessPoint,
  isAccessPointInControlRange,
  isOnOtherSideOfAccessPoint,
  isWithinDistanceOfAccessPoint,
} from "./access";
import {
  applyDamage,
  applyRollWindowReroll,
  applyTranshumanDefenceConversion,
  eligibleRollWindowTeams,
  isValidShootTarget,
  isValidTorrentSecondary,
  removeIncapacitated,
  resolveFightWithRollWindows,
  resolveShootWithRollWindows,
  resumeFightAfterTiltingShields,
  resumeRollWindow,
  rollWindowAfterPass,
  rollWindowAfterReroll,
  rollWindowDiceFor,
  settleUnendingBloodshed,
  stateDiceRoller,
} from "./combat";
import {
  dropZonePolygon,
  isBoardEdge,
  oppositeEdge,
  type BoardEdge,
} from "./dropZone";
import {
  addCp,
  advanceTurn,
  advanceTurnWithoutOnslaught,
  aodCaptainInKillzone,
  applyAplPenalty,
  astartesExtraShootAp,
  astartesSecondShootRule,
  cloneState,
  combatDoctrineCpCost,
  auspexTriggerError,
  emptyTeamRecord,
  enemiesInControlRange,
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  enterTurningPoint,
  expireAplPenaltiesOnActivationEnd,
  expireStunOnActivationEnd,
  finishDevastatingOnslaughtWindow,
  findOperative,
  firefightPloyCpCost,
  firefightPloyTriggerError,
  isDevastatingOnslaughtTarget,
  malignantAuraTriggerError,
  shockAssaultTriggerError,
  inControlRange,
  isInjured,
  openGuardWindowAfterAction,
  otherTeam,
  overlapsAt,
  SHOCKWAVE_TOKEN,
} from "./engine";
import {
  hasInterveningHeavyTerrainToEdge,
  hasInterveningLightOrHeavyTerrainToEdge,
  neutralKillzoneEdges,
} from "./missionGeometry";
import {
  equipmentUsedThisTp,
  markEquipmentUsedThisTp,
  teamHasEquipment,
  wrathOfVengeanceCpCost,
} from "./equipment";
import { adaptiveTacticsError, applyAdaptiveTacticsSwap, ignoresInjuredStats } from "./ploys";
import { MARK_OF_CHAOS_KEYWORDS, markMoveBonusIn } from "./marks";
import {
  OPTICS_AP_COST,
  addOpticsEffect,
  hasLegionaryAbility,
  clearOpticsEffectForOperative,
  hasAodAbility,
  heroicLeaderUsedThisTp,
  markDoctrineWarfareUsed,
  markHeroicLeaderUsedThisTp,
  markIronHaloUsed,
  opticsActiveFor,
} from "./abilities";
import { KT3_PARAMS, type RuleParams } from "./params";
import { preRoll, resolve } from "./rng";
import {
  planTeleport,
  teleportPadSpaceAvailable,
  withTeleportApplied,
  type TeleportPlanSuccess,
} from "./teleport";
import type {
  Action,
  CombatDoctrineId,
  ActionSpec,
  AccessPointFeature,
  DamageObserver,
  GameState,
  MissionDashStumbleModifier,
  Operative,
  Point,
  SpendCpReason,
  Weapon,
} from "./types";
import { COMBAT_DOCTRINE_IDS } from "./types";
import {
  grantsBreachDiscount,
  hasRule,
  heavyAllowsUse,
  heavyBlocksMove,
  pickWeapon,
  rangeRuleOf,
  weaponAvailable,
} from "./weapons";

/**
 * 第 3 版的动作集合。AP 费用与约束全部来自 rules-notes.md，出处标在各函数上。
 *
 * 引擎只负责「扣成本、判合法」；**具体限制写在各动作的 canExecute 里**，
 * 阶段差异与规则差异都收敛到这一处，AI 与人类走完全相同的入口。
 */

/**
 * 当前 TP 的任务 Move 属性修正（来自任务规则数据，如 Hivestorm [HG] p.2：
 * TP1 +1"、TP4 −2"；仅 mission 且带 missionRules 时生效；同一 TP 多条相加）。
 */
export function missionMoveDeltaIn(state: GameState | null | undefined): number {
  if (!state || state.mode !== "mission" || !state.missionRules) return 0;
  const modifiers = state.missionRules.moveStatModifiers;
  if (!modifiers || modifiers.length === 0) return 0;
  return modifiers
    .filter((modifier) => modifier.tp === state.tp)
    .reduce((sum, modifier) => sum + modifier.deltaIn, 0);
}

/**
 * 生效的 Move：Injured 时减 2"（[LR] p.2），叠加任务每 TP 的 Move 属性修正，
 * 以及 SLAANESH Unnatural Agility（[LG] p.5）的 Move +1"。
 */
export function effectiveMoveIn(op: Operative, params: RuleParams, state?: GameState): number {
  const injured =
    isInjured(op) && !ignoresInjuredStats(state, op) ? params.injured.movePenaltyIn : 0;
  const base = op.moveIn + missionMoveDeltaIn(state) + markMoveBonusIn(op) - injured;
  return Math.max(0, base);
}

/** 当前 TP 的 Dash 掷骰失误规则（Hivestorm [HG] p.2 TP4；仅 mission 且带规则时生效）。 */
function dashStumbleFor(state: GameState): MissionDashStumbleModifier | null {
  if (state.mode !== "mission" || !state.missionRules?.dashStumble) return null;
  return state.missionRules.dashStumble.find((rule) => rule.tp === state.tp) ?? null;
}

/** 当前对局的 INITIATE TRANSMISSION 任务动作规则（仅 mission 且带对应 missionRules 时存在）。 */
function transmissionRuleFor(state: GameState) {
  if (state.mode !== "mission") return undefined;
  return state.missionRules?.missionActions?.find(
    (rule) =>
      rule.id === "initiate_transmission" && rule.effect === "objective_transmitting_until_next_tp",
  );
}

/** 掷 1D6 并推进 next.rng（规则掷骰统一走 preRoll/resolve，保证 N2 可复现）。 */
function rollD6(next: GameState): number {
  const { roll, next: rngNext } = preRoll(next.rng, 1);
  next.rng = rngNext;
  return resolve(next.rng.seed, roll)[0]!;
}

/** 沿 from→to 直线取距 from 为 distanceIn 的点（不足则到 to）。 */
function pointAlong(from: Point, to: Point, distanceIn: number): Point {
  const total = distance(from, to);
  if (total <= 0 || total <= distanceIn) return { x: to.x, y: to.y };
  const ratio = distanceIn / total;
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
}

/**
 * 阶段、ready、order、APL 上限、同一动作限次——全部由 engine.activationGate 集中判定。
 * 这里只取干员本身；动作的 canExecute 只写**该动作特有的规则条件**。
 */
function activeOp(state: GameState, actorId: string): Operative | null {
  return findOperative(state, actorId) ?? null;
}

/** 落点合法：基座完全位于棋盘内，且不与任何基座重叠（§18.6 引擎与界面统一口径）。 */
function placeable(state: GameState, op: Operative, to: Point, params: RuleParams): boolean {
  if (!circleFitsOnBoard(to, op.baseRadius, params)) return false;
  const arena = state.eliminationRules?.version === 1 ? state.eliminationArena : undefined;
  if (arena && !eliminationPlacementValid(arena, to, op.baseRadius)) return false;
  return !overlapsAt(state, op.id, to, op.baseRadius);
}

/** 全灭决斗的整段基座扫掠；旧 open_play/任务模式直接放行，保持既有规则和哈希。 */
function eliminationMovePathClear(state: GameState, op: Operative, to: Point): boolean {
  const arena = state.eliminationRules?.version === 1 ? state.eliminationArena : undefined;
  return !arena || eliminationPathClear(arena, op.position, to, op.baseRadius);
}

function usesEliminationArena(state: GameState): boolean {
  return state.eliminationRules?.version === 1 && state.eliminationArena !== undefined;
}

/** 反制时移动/重摆距离最多 2"（[LR] p.1；[UL] p.3）。 */
function moveCap(state: GameState, params: RuleParams, allowanceIn: number): number {
  return state.counteracting ? Math.min(allowanceIn, params.counteract.moveCapIn) : allowanceIn;
}

/** Charge / Fall Back 的可选变体。[TW] p.5 */
export interface MoveActionOptions {
  /**
   * teleport = true：执行 Teleport pad 传送而非普通移动。
   * 此时忽略落点 to、不按移动距离判定；须在第 fromTp 个 TP 起、干员 on pad、
   * 本次激活/反制未传送过、恰好两个 pad，并仍满足该动作除移动距离外的全部条件。
   * 若条件不满足则整个动作非法（不会退化成普通移动）。详见 rules-notes §10.6。
   */
  teleport?: boolean;
}

/** 在 Dash / Reposition 动作途中执行 Operate Hatch（[TW] p.3）。 */
export interface HatchMoveOperation {
  accessPointId: string;
  /** 暂停并执行 Operate Hatch 的位置；此后用 finishMove 消耗剩余移动距离。 */
  waypoint: Point;
}

/** Reposition / Dash 的可选变体：Teleport pad 传送（[TW] p.5）或途中 Operate Hatch（[TW] p.3）。 */
export interface RepositionActionOptions extends MoveActionOptions {
  /**
   * hatch：移动到 waypoint 并执行 Operate Hatch（1AP，与移动动作合计 2AP）；
   * 成功后状态留下 pendingMove，须先解决 on guard 窗口，再用 finishMove 用剩余移动距离。
   * 与 teleport 互斥。
   */
  hatch?: HatchMoveOperation;
}

/** 嵌入 Operate Hatch 的 Dash/Reposition 的总移动额度（与普通移动一致；开始时锁定）。 */
function moveAllowanceFor(
  state: GameState,
  op: Operative,
  kind: "dash" | "reposition",
  params: RuleParams,
): number {
  const base =
    kind === "dash"
      ? Math.min(effectiveMoveIn(op, params, state), params.dashCapIn)
      : effectiveMoveIn(op, params, state);
  return moveCap(state, params, base);
}

/** 预览「站在 to」时是否处于任一敌方的 control range 内（Dash/Reposition 全程限制）。 */
function inAnyEnemyControlRangeAt(
  state: GameState,
  op: Operative,
  to: Point,
  controlRangeIn: number,
): boolean {
  const moved = { ...op, position: to };
  return state.operatives.some(
    (o) => o.team !== op.team && inControlRange({ ...state, operatives: [moved, o] }, moved, o, controlRangeIn),
  );
}

/** 移动/剩余移动的落点是否合法：不重叠基座、不侵占已占用的 teleport pad、不在敌方 control range 内。 */
function canStopAt(state: GameState, op: Operative, to: Point, params: RuleParams): boolean {
  if (!placeable(state, op, to, params)) return false;
  if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
  return !inAnyEnemyControlRangeAt(state, op, to, params.controlRangeIn);
}

/** 该处（position）是否可对 ap 执行 Operate Hatch（不含反制/次数/AP 闸门，[TW] p.3）。 */
function canOperateHatchAt(
  state: GameState,
  op: Operative,
  position: Point,
  ap: AccessPointFeature | undefined,
  params: RuleParams,
): boolean {
  if (!ap || ap.kind !== "hatchway") return false;
  const at = { ...op, position };
  if (enemiesInControlRange(state, at, params.controlRangeIn).length > 0) return false;
  if (!isAccessPointInControlRange(at, ap, params.controlRangeIn)) return false;
  if (ap.status === "open" && enemyInAccessPointControlRange(state, op.team, ap, params)) return false;
  return true;
}

/** 第一段（移动到 waypoint 并 Operate Hatch）是否合法。 */
function canStartHatchMove(
  state: GameState,
  op: Operative,
  kind: "dash" | "reposition",
  hatch: HatchMoveOperation,
  params: RuleParams,
): boolean {
  if (state.pendingMove !== null) return false;
  const waypoint = hatch.waypoint;
  if (distance(op.position, waypoint) > moveAllowanceFor(state, op, kind, params)) return false;
  if (!canStopAt(state, op, waypoint, params)) return false;
  const ap = findAccessPoint(state, hatch.accessPointId);
  return canOperateHatchAt(state, op, waypoint, ap, params);
}

/** 传送计划 + 传送后的预览状态；不合法时返回 null。 */
function teleportResult(
  state: GameState,
  actorId: string,
  params: RuleParams,
): { plan: TeleportPlanSuccess; finalState: GameState; finalActor: Operative } | null {
  const plan = planTeleport(state, actorId, params);
  if (!plan.ok) return null;
  const finalState = withTeleportApplied(state, actorId, plan);
  const finalActor = findOperative(finalState, actorId);
  if (!finalActor) return null;
  return { plan, finalState, finalActor };
}

/** Reposition，1AP。[LR] p.1；可带 { teleport: true } 传送（[TW] p.5）。 */
export function reposition(
  actorId: string,
  to: Point,
  params: RuleParams,
  id = `reposition:${actorId}`,
  opts: RepositionActionOptions = {},
): Action {
  const hatch = opts.hatch;
  const ap = params.apCost.reposition + (hatch ? params.apCost.operateHatch : 0);
  const spec: ActionSpec = {
    id,
    kind: "reposition",
    actorId,
    to: { ...to },
    ...(opts.teleport ? { teleport: true as const } : {}),
    ...(hatch ? { hatch: { accessPointId: hatch.accessPointId, waypoint: { ...hatch.waypoint } } } : {}),
  };
  return {
    id,
    kind: "reposition",
    actorId,
    cost: { ap },
    spec,
    ...(hatch ? { includesActions: ["operate_hatch"] as const } : {}),
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (heavyBlocksMove(op, "reposition")) return false;
      if (!state.counteracting && (op.actionsUsed.has("charge") || op.actionsUsed.has("fall_back"))) return false;
      // 不能从敌方 control range 内开始，也不能停进去
      const here = enemiesInControlRange(state, op, params.controlRangeIn);
      if (here.length > 0) return false;
      if (usesEliminationArena(state) && (hatch || opts.teleport)) return false;
      if (hatch) {
        if (opts.teleport) return false;
        if (state.counteracting) return false; // 2AP 复合动作不满足反制 1AP 上限
        return canStartHatchMove(state, op, "reposition", hatch, params);
      }
      if (opts.teleport) {
        const t = teleportResult(state, actorId, params);
        if (!t) return false;
        // 传送后最终站位仍不能处于敌方 control range 内（[TW] p.5「still fulfil all other requirements」）
        return enemiesInControlRange(t.finalState, t.finalActor, params.controlRangeIn).length === 0;
      }
      if (distance(op.position, to) > moveCap(state, params, effectiveMoveIn(op, params, state))) return false;
      if (!placeable(state, op, to, params)) return false;
      if (!eliminationMovePathClear(state, op, to)) return false;
      if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      if (hatch) {
        if (opts.teleport) return { aborted: true, reason: "teleport 与 hatch 不能同时使用" };
        const next = cloneState(state);
        const actor = findOperative(next, actorId);
        const ap = findAccessPoint(next, hatch.accessPointId);
        if (!actor || !ap || ap.kind !== "hatchway") return { aborted: true, reason: "找不到 hatchway" };
        // 额度在移动动作开始时锁定；剩余移动由 finishMove 用 pendingMove 结算（[UL] p.6）
        const allowanceIn = moveAllowanceFor(state, actor, "reposition", params);
        const movedIn = distance(actor.position, hatch.waypoint);
        actor.position = { ...hatch.waypoint };
        ap.status = ap.status === "open" ? "closed" : "open";
        next.pendingMove = { actorId, kind: "reposition", allowanceIn, movedIn };
        return next;
      }
      if (opts.teleport) {
        const next = cloneState(state);
        const plan = planTeleport(next, actorId, params);
        if (!plan.ok) return { aborted: true, reason: plan.reason };
        return withTeleportApplied(next, actorId, plan);
      }
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/** Dash，1AP，最多 3"。[LR] p.1 */
export function dash(
  actorId: string,
  to: Point,
  params: RuleParams,
  id = `dash:${actorId}`,
  opts: RepositionActionOptions = {},
): Action {
  const hatch = opts.hatch;
  const ap = params.apCost.dash + (hatch ? params.apCost.operateHatch : 0);
  const spec: ActionSpec = {
    id,
    kind: "dash",
    actorId,
    to: { ...to },
    ...(opts.teleport ? { teleport: true as const } : {}),
    ...(hatch ? { hatch: { accessPointId: hatch.accessPointId, waypoint: { ...hatch.waypoint } } } : {}),
  };
  return {
    id,
    kind: "dash",
    actorId,
    cost: { ap },
    spec,
    ...(hatch ? { includesActions: ["operate_hatch"] as const } : {}),
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (heavyBlocksMove(op, "dash")) return false;
      if (!state.counteracting && op.actionsUsed.has("charge")) return false;
      if (usesEliminationArena(state) && (hatch || opts.teleport)) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      if (hatch) {
        if (opts.teleport) return false;
        if (state.counteracting) return false;
        return canStartHatchMove(state, op, "dash", hatch, params);
      }
      if (
        distance(op.position, to) >
        moveCap(state, params, Math.min(effectiveMoveIn(op, params, state), params.dashCapIn))
      ) {
        return false;
      }
      if (!placeable(state, op, to, params)) return false;
      if (!eliminationMovePathClear(state, op, to)) return false;
      if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      const next = cloneState(state);
      const actor = findOperative(next, actorId);
      if (!actor) return { aborted: true, reason: `找不到干员 ${actorId}` };

      // TP4 Aftershock（[HG] p.2）：每次 Dash 动作掷 1D6，出 1 则本次最多移动 1"。
      // 掷骰在动作开始即消耗（回放记入 rngDraws）；动作中止时按引擎纪律整份丢弃（含本次 rng）。
      const stumble = dashStumbleFor(next);
      let stumbleTriggered = false;
      if (stumble) {
        const value = rollD6(next);
        stumbleTriggered = value === stumble.onRoll;
      }

      if (hatch) {
        if (opts.teleport) return { aborted: true, reason: "teleport 与 hatch 不能同时使用" };
        const ap = findAccessPoint(next, hatch.accessPointId);
        if (!ap || ap.kind !== "hatchway") return { aborted: true, reason: "找不到 hatchway" };
        const waypointDistance = distance(actor.position, hatch.waypoint);
        if (stumble && stumbleTriggered && waypointDistance > stumble.maxMoveIn) {
          return {
            aborted: true,
            reason: `Dash 失误（掷出 ${stumble.onRoll}）：本次最多移动 ${stumble.maxMoveIn}"，无法到达 hatchway waypoint`,
          };
        }
        let allowanceIn = moveAllowanceFor(state, actor, "dash", params);
        if (stumble && stumbleTriggered) allowanceIn = Math.min(allowanceIn, stumble.maxMoveIn);
        const movedIn = waypointDistance;
        actor.position = { ...hatch.waypoint };
        ap.status = ap.status === "open" ? "closed" : "open";
        next.pendingMove = { actorId, kind: "dash", allowanceIn, movedIn };
        return next;
      }

      if (opts.teleport) {
        const plan = planTeleport(next, actorId, params);
        if (!plan.ok) return { aborted: true, reason: plan.reason };
        return withTeleportApplied(next, actorId, plan);
      }

      let landing: Point = { ...to };
      if (stumble && stumbleTriggered) {
        const total = distance(actor.position, to);
        if (total > stumble.maxMoveIn) {
          landing = pointAlong(actor.position, to, stumble.maxMoveIn);
          if (!canStopAt(next, actor, landing, params)) {
            return {
              aborted: true,
              reason: `Dash 失误（掷出 ${stumble.onRoll}）：只能移动最多 ${stumble.maxMoveIn}"，但截断落点不合法`,
            };
          }
        }
      }
      actor.position = landing;
      return next;
    },
  };
}

/** Fall Back，2AP：可以进敌方 control range，但不能停在那里。[LR] p.1；可带 { teleport: true } 传送（[TW] p.5）。 */
export function fallBack(
  actorId: string,
  to: Point,
  params: RuleParams,
  id = `fallBack:${actorId}`,
  opts: MoveActionOptions = {},
): Action {
  const ap = params.apCost.fallBack;
  const spec: ActionSpec = {
    id,
    kind: "fall_back",
    actorId,
    to: { ...to },
    ...(opts.teleport ? { teleport: true as const } : {}),
  };
  return {
    id,
    kind: "fall_back",
    actorId,
    cost: { ap },
    spec,
    // Chapter Tactic MOBILE（[AOD] p.5）：Fall Back 少花 1AP。
    effectiveCost(state, prm) {
      const op = findOperative(state, actorId);
      const base = prm.apCost.fallBack;
      if (!op || !tacticReducesFallBackAp(op)) return { ap: base };
      return { ap: Math.max(0, base - 1) };
    },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (heavyBlocksMove(op, "fall_back")) return false;
      if (!state.counteracting && (op.actionsUsed.has("reposition") || op.actionsUsed.has("charge"))) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length === 0) return false;
      if (usesEliminationArena(state) && opts.teleport) return false;
      if (opts.teleport) {
        const t = teleportResult(state, actorId, params);
        if (!t) return false;
        // 传送后仍不能停在敌方 control range 内（[TW] p.5）
        return enemiesInControlRange(t.finalState, t.finalActor, params.controlRangeIn).length === 0;
      }
      if (distance(op.position, to) > moveCap(state, params, effectiveMoveIn(op, params, state))) return false;
      if (!placeable(state, op, to, params)) return false;
      if (!eliminationMovePathClear(state, op, to)) return false;
      if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      // DAEMONIC AURA（[LG] 数据卡，Stage 68 §75）：敌方 CHOSEN 在场且 Fall Back 者在其
      // control range 内时掷 1D6，3+ 则该动作无法执行（AP 不消耗）。
      // 固定策略：总是使用该规则（对 CHOSEN 一方严格有利、无成本）。
      // 口径：abort 回滚意味着「本次尝试不落任何状态」，掷骰消耗随克隆状态一并丢弃；
      // 确定性引擎下同一局面重试会得到同一掷点（见 rules-notes §75）。
      // Stage 68 §75 门控：旧状态/冻结回放不含 `legionaryAbilities` 键 ⇒ 不触发（哈希不变）。
      if (state.legionaryAbilities === true) {
        const runner = findOperative(state, actorId)!;
        const auraBlocker = state.operatives.find(
          (o) =>
            o.team !== runner.team &&
            o.deployed &&
            o.woundsCurrent > 0 &&
            hasLegionaryAbility(o, "daemonic_aura") &&
            inControlRange(state, o, runner, params.controlRangeIn),
        );
        if (auraBlocker) {
          const next0 = cloneState(state);
          const [auraRoll] = stateDiceRoller(next0)(1);
          if (auraRoll! >= 3) {
            return {
              aborted: true,
              reason: `DAEMONIC AURA：${auraBlocker.id}（Chosen）掷出 ${auraRoll}（3+），Fall Back 无法执行（AP 不消耗）`,
            };
          }
        }
      }
      if (opts.teleport) {
        const next = cloneState(state);
        const plan = planTeleport(next, actorId, params);
        if (!plan.ok) return { aborted: true, reason: plan.reason };
        return withTeleportApplied(next, actorId, plan);
      }
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/** Charge，1AP：Move + 2"，且必须停进敌方 control range。Conceal 时不能做。[LR] p.1；可带 { teleport: true } 传送（[TW] p.5）。 */
export function charge(
  actorId: string,
  to: Point,
  params: RuleParams,
  id = `charge:${actorId}`,
  opts: MoveActionOptions = {},
): Action {
  const ap = params.apCost.charge;
  const spec: ActionSpec = {
    id,
    kind: "charge",
    actorId,
    to: { ...to },
    ...(opts.teleport ? { teleport: true as const } : {}),
  };
  return {
    id,
    kind: "charge",
    actorId,
    cost: { ap },
    spec,
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op || op.order === "conceal") return false;
      if (usesEliminationArena(state) && opts.teleport) return false;
      if (op.breachAtReducedCost) return false; // 减费 Breach 后不能 Charge（[TW] p.4「or vice versa」）
      if (heavyBlocksMove(op, "charge")) return false;
      if (
        !state.counteracting &&
        (op.actionsUsed.has("reposition") || op.actionsUsed.has("dash") || op.actionsUsed.has("fall_back"))
      ) {
        return false;
      }
      // Chapter Tactic MOBILE（[AOD] p.5）：可在敌方 control range 内开始 Charge（可离开其 control range，
      // 但落点仍须满足 Charge 的通常要求：停在至少一名敌方 control range 内）。
      if (
        enemiesInControlRange(state, op, params.controlRangeIn).length > 0 &&
        !tacticAllowsChargeInControlRange(op)
      ) {
        return false;
      }
      if (opts.teleport) {
        const t = teleportResult(state, actorId, params);
        if (!t) return false;
        // Charge 必须结束在敌方 control range 内（[TW] p.5 明文例子）；在传送后的最终站位判定
        return enemiesInControlRange(t.finalState, t.finalActor, params.controlRangeIn).length > 0;
      }
      if (
        distance(op.position, to) >
        moveCap(state, params, effectiveMoveIn(op, params, state) + params.chargeBonusIn)
      ) {
        return false;
      }
      if (!placeable(state, op, to, params)) return false;
      if (!eliminationMovePathClear(state, op, to)) return false;
      if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
      const moved = { ...op, position: to };
      // 必须停进至少一枚敌方的 control range 内
      return state.operatives.some(
        (o) => o.team !== op.team && inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn),
      );
    },
    apply(state) {
      if (opts.teleport) {
        const next = cloneState(state);
        const plan = planTeleport(next, actorId, params);
        if (!plan.ok) return { aborted: true, reason: plan.reason };
        return withTeleportApplied(next, actorId, plan);
      }
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/**
 * DEVASTATING ONSLAUGHT 免费 Charge（[LG] p.2，Stage 69 §77）的规则校验（不含窗口 spec 形状）。
 * 按独立免费动作口径：只保留 Charge 本体约束（起点、落点、2″ 硬上限、所选目标 control range、
 * 传送），不继承 BUTCHER 自己上次激活/反制的移动/Heavy/减费 Breach 限制；Conceal 可改为 Engage。
 */
function onslaughtChargeError(
  state: GameState,
  actorId: string,
  targetId: string,
  to: Point,
  params: RuleParams,
  teleport: boolean,
): string | null {
  if (state.legionaryAbilities !== true) return "DEVASTATING ONSLAUGHT 未启用";
  if (usesEliminationArena(state) && teleport) return "全灭决斗首版不支持传送";
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") {
    return "DEVASTATING ONSLAUGHT 只在 Firefight 子阶段合法";
  }
  const window = state.pendingDevastatingOnslaught;
  if (!window) return "当前没有 Devastating Onslaught 响应窗口";
  if (window.operativeId !== actorId) {
    return `当前 Devastating Onslaught 响应窗口属于 ${window.operativeId}（${window.team}）`;
  }
  const op = findOperative(state, actorId);
  if (!op) return `找不到干员 ${actorId}`;
  if (op.team !== window.team) return `${actorId} 不属于响应方 ${window.team}`;
  if (!op.deployed) return `${op.id} 尚未部署`;
  if (op.woundsCurrent <= 0) return `${op.id} 已失能`;
  if (!op.keywords.includes("BUTCHER") || !hasLegionaryAbility(op, "devastating_onslaught")) {
    return "DEVASTATING ONSLAUGHT 只能由 BUTCHER 干员使用";
  }
  const target = findOperative(state, targetId);
  if (!isDevastatingOnslaughtTarget(op, target)) {
    return `目标 ${targetId} 必须是 2″ 内已部署且存活的敌方干员`;
  }
  if (
    enemiesInControlRange(state, op, params.controlRangeIn).length > 0 &&
    !tacticAllowsChargeInControlRange(op)
  ) {
    return `${op.id} 不能在敌方 control range 内开始 Charge`;
  }
  if (teleport) {
    const t = teleportResult(state, actorId, params);
    if (!t) return `${op.id} 无法执行传送`;
    const targetAfter = findOperative(t.finalState, targetId);
    if (
      !targetAfter ||
      targetAfter.team === op.team ||
      !targetAfter.deployed ||
      targetAfter.woundsCurrent <= 0
    ) {
      return `传送后目标 ${targetId} 不再合格`;
    }
    if (!inControlRange(t.finalState, t.finalActor, targetAfter, params.controlRangeIn)) {
      return `传送后必须停在所选目标 ${targetId} 的 control range 内`;
    }
    return null;
  }
  if (distance(op.position, to) > DEVASTATING_ONSLAUGHT_RANGE_IN + 1e-9) {
    return `Devastating Onslaught 移动不能超过 ${DEVASTATING_ONSLAUGHT_RANGE_IN}″`;
  }
  if (!placeable(state, op, to, params)) return "落点不可放置";
  if (!eliminationMovePathClear(state, op, to)) return "移动路线被实心障碍阻挡";
  if (!teleportPadSpaceAvailable(state, op.id, to)) return "落点所在的 teleport pad 已被占用";
  const moved = { ...op, position: to };
  if (
    !inControlRange(
      { ...state, operatives: [moved, target] },
      moved,
      target,
      params.controlRangeIn,
    )
  ) {
    return `必须停在所选目标 ${targetId} 的 control range 内`;
  }
  return null;
}

/**
 * DEVASTATING ONSLAUGHT 免费 Charge（[LG] p.2，Stage 69 §77）：0AP、不写激活/反制台账。
 * 成功后若原 order 为 Conceal 则持久改为 Engage，清除 onGuard，关闭窗口并继续原回合交接。
 */
export function onslaughtCharge(
  actorId: string,
  targetId: string,
  to: Point,
  params: RuleParams,
  id = `onslaught_charge:${actorId}:${targetId}`,
  opts: MoveActionOptions = {},
): Action {
  const teleport = opts.teleport === true;
  const spec: ActionSpec = {
    id,
    kind: "onslaught_charge",
    actorId,
    targetId,
    to: { ...to },
    ...(teleport ? { teleport: true as const } : {}),
  };
  return {
    id,
    kind: "onslaught_charge",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return onslaughtChargeError(state, actorId, targetId, to, params, teleport) === null;
    },
    apply(state, ctx2) {
      let next = cloneState(state);
      const error = onslaughtChargeError(next, actorId, targetId, to, ctx2.params, teleport);
      if (error !== null) return { aborted: true, reason: error };
      if (teleport) {
        const plan = planTeleport(next, actorId, ctx2.params);
        if (!plan.ok) return { aborted: true, reason: plan.reason };
        next = withTeleportApplied(next, actorId, plan);
      } else {
        findOperative(next, actorId)!.position = { ...to };
      }
      const actor = findOperative(next, actorId)!;
      if (actor.order === "conceal") actor.order = "engage";
      actor.onGuard = false;
      finishDevastatingOnslaughtWindow(next, ctx2.params, { refreshObjectives: true });
      return next;
    },
  };
}

/** 放弃 DEVASTATING ONSLAUGHT 响应窗口（0AP/0CP）：不改位置/order/移动记录，按原交接继续。 */
export function skipDevastatingOnslaught(
  teamId: string,
  id = `flow:skipDevastatingOnslaught:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "skip_devastating_onslaught", actorId: teamId };
  return {
    id,
    kind: "skip_devastating_onslaught",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return state.teams.includes(teamId) && state.pendingDevastatingOnslaught?.team === teamId;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const window = next.pendingDevastatingOnslaught;
      if (!window || window.team !== teamId) {
        return { aborted: true, reason: "当前 Devastating Onslaught 响应窗口不属于该阵营" };
      }
      finishDevastatingOnslaughtWindow(next, ctx2.params, { refreshObjectives: false });
      return next;
    },
  };
}

export interface ShootActionOptions {
  /** 显式指定武器；不指定时取第一件可用 ranged 武器（Conceal 时取第一件 Silent 远程武器）。 */
  weaponId?: string;
  /** Torrent x 的次要目标（攻击方选择，顺序即结算顺序）；Blast 次要目标自动产生。 */
  secondaryTargetIds?: string[];
  /**
   * MALIGNANT AURA（[LG] p.8，Stage 58 §63）：Shoot 变体，额外 +1CP（`cpReason: firefight_ploy`），
   * 本动作内对每个距攻击方 `baseGap <= 3"` 的敌方目标（含次要目标）远程武器获得 Piercing 1。
   */
  malignantAura?: boolean;
  /**
   * AUSPEX（[AOD] p.8，Stage 66 补齐）：Shoot 选目标时使用装备（每 TP 一次、不额外耗 AP/CP），
   * 至本次激活/反制结束，该 AOD 干员 8″ 内敌方干员不能被遮蔽。
   */
  auspex?: boolean;
}

/**
 * 射击武器选择：Conceal 时只能选带 Silent 的远程武器（[LR] p.3 Silent）；
 * 可用性包含 Limited 次数与 Heavy 的本激活限制。未指定 weaponId 时取第一件可用武器，
 * 指定了则必须就是它。
 */
function chooseShootWeapon(
  op: Operative,
  opts: ShootActionOptions,
  counteracting: boolean,
  ignoreHeavy = false,
): Weapon | null {
  const usable = (w: Weapon): boolean =>
    w.kind === "ranged" &&
    weaponAvailable(op, w) &&
    (ignoreHeavy || heavyAllowsUse(counteracting, op, w)) &&
    (op.order !== "conceal" || hasRule(w, "silent"));
  if (opts.weaponId !== undefined) {
    const w = op.weapons.find((x) => x.id === opts.weaponId);
    return w && usable(w) ? w : null;
  }
  return op.weapons.find(usable) ?? null;
}

/**
 * 近战武器选择：同样跳过 Limited 耗尽与 Heavy 被本激活移动限制的武器。
 * ignoreHeavy 用于 on guard 免费动作：它不属于该干员的激活或反制，Heavy 的「移动/使用」限制不适用（[UL] p.3）。
 */
function chooseMeleeWeapon(
  op: Operative,
  weaponId: string | undefined,
  counteracting: boolean,
  ignoreHeavy = false,
): Weapon | null {
  const usable = (w: Weapon): boolean =>
    w.kind === "melee" && weaponAvailable(op, w) && (ignoreHeavy || heavyAllowsUse(counteracting, op, w));
  if (weaponId !== undefined) {
    const w = op.weapons.find((x) => x.id === weaponId);
    return w && usable(w) ? w : null;
  }
  return op.weapons.find(usable) ?? null;
}

export interface FightApplyMeta {
  actionKind: "fight" | "hatchway_fight" | "on_guard_interrupt";
  actorId: string;
  actorTeam: string;
  counteracting: boolean;
  interruptedOperativeId?: string;
  interruptedTeam?: string;
}

/**
 * Fight 结算共用：记录武器使用次数并调用 resolveFightWithRollWindows
 * （Stage 61 §66/§67：可在掷骰后暂停打开 Command Re-roll 窗口，窗口关闭后继续）。
 * recordAttackerWeaponUsed=false 用于 on guard 免费动作（不写入其 weaponsUsed / Heavy 台账）。
 * 防守方不能 retaliate 时不掷骰，也不计 weaponUses（[TW] p.7，口径见 rules-notes §10.3）。
 */
function applyFightWeapons(
  next: GameState,
  attacker: Operative,
  defender: Operative,
  attackerWeapon: Weapon,
  defenderWeapon: Weapon,
  params: RuleParams,
  recordAttackerWeaponUsed: boolean,
  shockAssault: boolean,
  observer: DamageObserver | undefined,
  meta: FightApplyMeta,
): void {
  if (recordAttackerWeaponUsed) attacker.weaponsUsed = [...attacker.weaponsUsed, attackerWeapon.id];
  attacker.weaponUses = {
    ...attacker.weaponUses,
    [attackerWeapon.id]: (attacker.weaponUses[attackerWeapon.id] ?? 0) + 1,
  };
  if (!defender.cannotRetaliate) {
    defender.weaponUses = {
      ...defender.weaponUses,
      [defenderWeapon.id]: (defender.weaponUses[defenderWeapon.id] ?? 0) + 1,
    };
  }
  resolveFightWithRollWindows(
    next,
    attacker.id,
    defender.id,
    attackerWeapon,
    defenderWeapon,
    params,
    stateDiceRoller(next),
    {
      defenderCannotRetaliate: defender.cannotRetaliate,
      ...(shockAssault ? { shockAssault: true } : {}),
      pauseForUnendingBloodshed: true,
      actionKind: meta.actionKind,
      actorId: meta.actorId,
      actorTeam: meta.actorTeam,
      counteracting: meta.counteracting,
      ...(meta.interruptedOperativeId !== undefined
        ? { interruptedOperativeId: meta.interruptedOperativeId }
        : {}),
      ...(meta.interruptedTeam !== undefined ? { interruptedTeam: meta.interruptedTeam } : {}),
    },
    observer,
  );
}

/** 是否有敌方干员处于该 access point 的 control range 内（Operate Hatch 关门条件，[TW] p.3）。 */
function enemyInAccessPointControlRange(
  state: GameState,
  team: string,
  ap: AccessPointFeature,
  params: RuleParams,
): boolean {
  return state.operatives.some(
    (o) =>
      o.team !== team &&
      o.deployed &&
      o.woundsCurrent > 0 &&
      isAccessPointInControlRange(o, ap, params.controlRangeIn),
  );
}

/** Hatchway Fight 选敌条件（[TW] p.7）：开放 access point、自身基座贴住、目标在另一侧 2" 内。 */
function isValidHatchwayFightTarget(
  state: GameState,
  op: Operative,
  ap: AccessPointFeature | undefined,
  target: Operative,
  params: RuleParams,
): boolean {
  if (!ap || ap.status !== "open") return false;
  if (target.team === op.team || !target.deployed || target.woundsCurrent <= 0) return false;
  if (!baseTouchesAccessPoint(op, ap)) return false;
  if (!isWithinDistanceOfAccessPoint(target, ap, params.hatchwayFightRangeIn)) return false;
  return isOnOtherSideOfAccessPoint(ap, op.position, target.position);
}

/**
 * Shoot，1AP。合法目标与结算见 [LR] p.2（6 步）：合法目标 + 目标 control range 内无友方；
 * 处于敌方 control range 内或 Conceal order 时不能 Shoot（Silent 武器除外，[LR] p.3）。
 * 结算（攻击骰、防御骰、覆盖/Seek/Silent/Piercing/Blast/Torrent/Hot 等）在 combat.ts。
 */
export function shoot(
  actorId: string,
  targetId: string,
  params: RuleParams,
  id = `shoot:${actorId}`,
  opts: ShootActionOptions = {},
): Action {
  const ap = params.apCost.shoot;
  const malignantAura = opts.malignantAura === true;
  const auspex = opts.auspex === true;
  const spec: ActionSpec = {
    id,
    kind: "shoot",
    actorId,
    targetId,
    ...(opts.weaponId !== undefined ? { weaponId: opts.weaponId } : {}),
    ...(opts.secondaryTargetIds && opts.secondaryTargetIds.length > 0
      ? { secondaryTargetIds: [...opts.secondaryTargetIds] }
      : {}),
    ...(malignantAura ? { malignantAura: true } : {}),
    ...(auspex ? { auspex: true } : {}),
  };
  return {
    id,
    kind: "shoot",
    actorId,
    cost: { ap, ...(malignantAura ? { cp: params.ployCostCp } : {}) },
    ...(malignantAura ? { cpReason: "firefight_ploy" as const } : {}),
    spec,
    /**
     * Astartes（[AOD] p.5）：两次 Shoot 都用 bolt sniper rifle / heavy bolter 时第二次多花 1AP。
     * 只在非反制（正常激活）时生效；只读当前状态与干员字段，不改状态。
     */
    effectiveCost(state, prm) {
      const op = findOperative(state, actorId);
      if (!op || state.counteracting) return { ap: prm.apCost.shoot };
      const weapon = chooseShootWeapon(op, opts, false);
      if (!weapon) return { ap: prm.apCost.shoot };
      return { ap: prm.apCost.shoot + astartesExtraShootAp(op, weapon.id) };
    },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (op.breachAtReducedCost) return false; // 减费 Breach 后不能 Shoot（[TW] p.4「or vice versa」）
      if (malignantAura) {
        if (malignantAuraTriggerError(state, actorId) !== null) return false;
        if ((state.cp[op.team] ?? 0) < params.ployCostCp) return false;
      }
      if (auspex && auspexTriggerError(state, actorId) !== null) return false;
      const weapon = chooseShootWeapon(op, opts, state.counteracting);
      if (!weapon) return false;
      // Astartes（[AOD] p.5）：两次 Shoot 时至少一次必须用 bolt 武器。
      if (astartesSecondShootRule(op, weapon.name) !== null) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      const target = findOperative(state, targetId);
      if (!target) return false;
      if (!isValidShootTarget(state, op, target, weapon, params)) return false;
      const secondary = opts.secondaryTargetIds ?? [];
      if (secondary.length > 0) {
        if (rangeRuleOf(weapon, "torrent") === null) return false;
        if (new Set(secondary).size !== secondary.length) return false;
        for (const sid of secondary) {
          const candidate = findOperative(state, sid);
          if (!candidate) return false;
          if (!isValidTorrentSecondary(state, op, target, candidate, weapon, params)) return false;
        }
      }
      return true;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const op = findOperative(next, actorId);
      const weapon = op ? chooseShootWeapon(op, opts, next.counteracting) : null;
      if (!op || !weapon) return { aborted: true, reason: "找不到可用的远程武器" };
      const team = op.team;
      // 武器使用记录在结算前写入：Limited 整次动作只计一次（即使 Blast/Torrent 打多个目标，[LR] p.3）
      op.weaponsUsed = [...op.weaponsUsed, weapon.id];
      op.weaponUses = { ...op.weaponUses, [weapon.id]: (op.weaponUses[weapon.id] ?? 0) + 1 };
      if (malignantAura) {
        // 与 firefight_ploy 同口径登记本 TP 已用；首次使用时写全队键。
        const previous = next.firefightPloysUsed;
        const updated: Record<string, string[]> = {};
        for (const t of next.teams) updated[t] = [...(previous?.[t] ?? [])];
        updated[team] = [...(updated[team] ?? []), "malignant_aura"];
        next.firefightPloysUsed = updated;
      }
      if (auspex) {
        // AUSPEX 在选目标时使用：登记每 TP 一次，并写入持续到本次激活/反制结束的效果。
        markEquipmentUsedThisTp(next, team, "auspex");
        next.auspexEffect = { team, operativeId: actorId };
      }
      resolveShootWithRollWindows(
        next,
        actorId,
        targetId,
        weapon,
        params,
        stateDiceRoller(next),
        {
          secondaryTargetIds: opts.secondaryTargetIds ?? [],
          ...(malignantAura ? { malignantAura: true } : {}),
          meta: {
            actionKind: "shoot",
            actorId,
            actorTeam: team,
            counteracting: state.counteracting,
          },
        },
        ctx2.damageObserver,
      );
      return next;
    },
  };
}

export interface FightActionOptions {
  weaponId?: string;
  /** 防守方（反击方）选择的近战武器；不指定时取第一件可用近战武器。 */
  defenderWeaponId?: string;
  /**
   * SHOCK ASSAULT（[AOD] p.7，Stage 60 §65）：Charge 后的同激活 Fight 可选变体，
   * 额外 +1CP（`firefight_ploy`）；本序列攻击方近战武器获得 Shock，首次 strike +1 伤害（上限 7）。
   */
  shockAssault?: boolean;
}

/** Fight，1AP：必须有敌方在其 control range 内；双方各选一件近战武器，从攻击方开始交替结算。[LR] p.1–2 */
export function fight(
  actorId: string,
  targetId: string,
  params: RuleParams,
  id = `fight:${actorId}`,
  opts: FightActionOptions = {},
): Action {
  const ap = params.apCost.fight;
  const shockAssault = opts.shockAssault === true;
  const spec: ActionSpec = {
    id,
    kind: "fight",
    actorId,
    targetId,
    ...(opts.weaponId !== undefined ? { weaponId: opts.weaponId } : {}),
    ...(opts.defenderWeaponId !== undefined ? { defenderWeaponId: opts.defenderWeaponId } : {}),
    ...(shockAssault ? { shockAssault: true } : {}),
  };
  // HEROIC LEADER（[AOD] p.1, p.10，Stage 67）选项 1：指定干员为 Captain 时 Shock Assault 0CP。
  const shockAssaultCp = (state: GameState, prm: RuleParams): number => {
    if (!shockAssault) return 0;
    const op = findOperative(state, actorId);
    if (
      op &&
      hasAodAbility(op, "heroic_leader") &&
      heroicLeaderUsedThisTp(state, op.team) === undefined
    ) {
      return 0;
    }
    return prm.ployCostCp;
  };
  return {
    id,
    kind: "fight",
    actorId,
    cost: { ap, ...(shockAssault ? { cp: params.ployCostCp } : {}) },
    ...(shockAssault ? { cpReason: "firefight_ploy" as const } : {}),
    ...(shockAssault
      ? {
          effectiveCost(state: GameState, prm: RuleParams) {
            return { ap, cp: shockAssaultCp(state, prm) };
          },
        }
      : {}),
    spec,
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (shockAssault) {
        if (shockAssaultTriggerError(state, actorId) !== null) return false;
        if ((state.cp[op.team] ?? 0) < shockAssaultCp(state, params)) return false;
      }
      const target = findOperative(state, targetId);
      if (!target || target.team === op.team) return false;
      if (!op.deployed || !target.deployed) return false;
      if (op.woundsCurrent <= 0 || target.woundsCurrent <= 0) return false;
      if (!inControlRange(state, op, target, params.controlRangeIn)) return false;
      const attackerWeapon = chooseMeleeWeapon(op, opts.weaponId, state.counteracting);
      if (!attackerWeapon) return false;
      return pickWeapon(target, "melee", opts.defenderWeaponId) !== null;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const attacker = findOperative(next, actorId);
      const defender = findOperative(next, targetId);
      const attackerWeapon = attacker ? chooseMeleeWeapon(attacker, opts.weaponId, next.counteracting) : null;
      const defenderWeapon = defender ? pickWeapon(defender, "melee", opts.defenderWeaponId) : null;
      if (!attacker || !defender || !attackerWeapon || !defenderWeapon) {
        return { aborted: true, reason: "找不到可用的近战武器" };
      }
      if (shockAssault) {
        // 与 firefight_ploy 同口径登记本 TP 已用；首次使用时写全队键。
        const previous = next.firefightPloysUsed;
        const updated: Record<string, string[]> = {};
        for (const t of next.teams) updated[t] = [...(previous?.[t] ?? [])];
        updated[attacker.team] = [...(updated[attacker.team] ?? []), "shock_assault"];
        next.firefightPloysUsed = updated;
        // Heroic Leader 指定 Captain 0CP（Stage 67）：登记本 TP 已用。
        if (
          hasAodAbility(attacker, "heroic_leader") &&
          heroicLeaderUsedThisTp(state, attacker.team) === undefined
        ) {
          markHeroicLeaderUsedThisTp(next, attacker.team, "firefight_ploy");
        }
      }
      // 防守方（反击方）也用掉了所选近战武器的一次 Limited 次数；但这次激活不属于它，
      // 所以不写入它的 weaponsUsed（Heavy 的「本次激活移动/用过」台账只记自己的激活/反制）。
      applyFightWeapons(
        next,
        attacker,
        defender,
        attackerWeapon,
        defenderWeapon,
        params,
        true,
        shockAssault,
        ctx2.damageObserver,
        {
          actionKind: "fight",
          actorId: attacker.id,
          actorTeam: attacker.team,
          counteracting: state.counteracting,
        },
      );
      return next;
    },
  };
}

/**
 * OPERATE HATCH，1AP（[TW] p.3 Close Quarters）：打开或关闭 access point 在自身 control range 内的 hatchway。
 * - 处于敌方 control range 内不能做；
 * - 若 hatchway 已打开且其 access point 处于敌方 control range 内，不能关闭；
 * - 只能操作 hatchway，不能操作 breach point（后者只能由 Breach 打开，[TW] p.4）。
 * 嵌入 Dash / Reposition 的变体见这两动作的 opts.hatch 与 finishMove（rules-notes §10.7）。
 */
export function operateHatch(
  actorId: string,
  accessPointId: string,
  params: RuleParams,
  id = `operateHatch:${actorId}`,
): Action {
  const apCost = params.apCost.operateHatch;
  const spec: ActionSpec = { id, kind: "operate_hatch", actorId, accessPointId };
  return {
    id,
    kind: "operate_hatch",
    actorId,
    cost: { ap: apCost },
    spec,
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      const ap = findAccessPoint(state, accessPointId);
      return canOperateHatchAt(state, op, op.position, ap, params);
    },
    apply(state) {
      const next = cloneState(state);
      const ap = findAccessPoint(next, accessPointId);
      if (!ap) return { aborted: true, reason: "找不到 hatchway" };
      ap.status = ap.status === "open" ? "closed" : "open";
      return next;
    },
  };
}

/**
 * 完成嵌入 Operate Hatch 的 Dash/Reposition（[TW] p.3「any remaining move distance can be used after it does so」）。
 * 0AP、不记入 actionsUsed；只能在 pendingMove 属于当前激活干员时使用，消耗剩余移动距离（可为 0）。
 * 必须先用 skip_guard / on_guard_interrupt 解决 Operate Hatch 后打开的 on guard 窗口（[UL] p.9 问答）。
 * 额度在移动动作开始时锁定，中途受伤不重算（[UL] p.6 问答）。
 */
export function finishMove(actorId: string, to: Point, id = `finishMove:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "finish_move", actorId, to: { ...to } };
  return {
    id,
    kind: "finish_move",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute(state, ctx) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      const pending = state.pendingMove;
      if (!pending || pending.actorId !== actorId) return false;
      if (state.counteracting) return false;
      const remaining = Math.max(0, pending.allowanceIn - pending.movedIn);
      if (distance(op.position, to) > remaining + 1e-9) return false;
      if (!eliminationMovePathClear(state, op, to)) return false;
      return canStopAt(state, op, to, ctx.params);
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const actor = findOperative(next, actorId);
      if (!actor || !next.pendingMove || next.pendingMove.actorId !== actorId) {
        return { aborted: true, reason: "没有待完成的剩余移动" };
      }
      actor.position = { ...to };
      next.pendingMove = null;
      // 剩余移动用完，这次 Dash/Reposition 动作才结束：照常给敌方 on guard 机会（[TW] p.7）
      openGuardWindowAfterAction(next, actorId, ctx.params);
      return next;
    },
  };
}

/**
 * BREACH，2AP（Close Quarters 任务动作，[TW] p.4）：
 * 打开 access point 在自身 control range 内的关闭 breach point（此后不能关闭）。
 * - 敌方 control range 内、已打开或非 breach 点不能做；
 * - 数据卡含 'breach marker'/'grenadier'/'mine' 或武器带 Piercing 2 / Piercing Crits 2
 *   （该武器不含 Blast/Torrent）可少花 1AP（最低 minAp），但同次激活/反制中已做过
 *   Charge/Shoot（含视为 Shoot 的 Guard）时仍按原价；减费完成后本次激活/反制也不能再做
 *   Charge/Shoot/Guard（「or vice versa」）；
 * - 对 breach point 另一侧且 access point 在其 control range 内的每名已部署干员
 *   （含友方，按 id 升序结算）各掷 1D6：≥ effectOn 则其 APL −aplPenalty（到其下次激活结束），
 *   并受 ceil(骰点/2) 伤害。
 */
export function breach(
  actorId: string,
  accessPointId: string,
  params: RuleParams,
  id = `breach:${actorId}`,
): Action {
  const baseAp = params.apCost.breach;
  const spec: ActionSpec = { id, kind: "breach", actorId, accessPointId };
  return {
    id,
    kind: "breach",
    actorId,
    cost: { ap: baseAp },
    spec,
    effectiveCost(state, prm) {
      const op = findOperative(state, actorId);
      const base = prm.apCost.breach;
      if (!op) return { ap: base };
      const hadChargeOrShoot =
        !state.counteracting && (op.actionsUsed.has("charge") || op.actionsUsed.has("shoot"));
      if (!grantsBreachDiscount(op) || hadChargeOrShoot) return { ap: base };
      return { ap: Math.min(base, Math.max(prm.breach.minAp, base - prm.breach.discountAp)) };
    },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op || !op.deployed || op.woundsCurrent <= 0) return false;
      const ap = findAccessPoint(state, accessPointId);
      if (!ap || ap.kind !== "breach" || ap.status !== "closed") return false;
      if (!isAccessPointInControlRange(op, ap, params.controlRangeIn)) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      return true;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const actor = findOperative(next, actorId);
      const ap = findAccessPoint(next, accessPointId);
      if (!actor || !ap || ap.kind !== "breach" || ap.status !== "closed") {
        return { aborted: true, reason: "breach point 不存在或已打开" };
      }
      const targets = next.operatives
        .filter(
          (o) =>
            o.id !== actorId &&
            o.deployed &&
            o.woundsCurrent > 0 &&
            isOnOtherSideOfAccessPoint(ap, actor.position, o.position) &&
            isAccessPointInControlRange(o, ap, params.controlRangeIn),
        )
        .map((o) => o.id)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      ap.status = "open";
      const roller = stateDiceRoller(next);
      for (const targetId of targets) {
        const [roll] = roller(1);
        if (roll! >= params.breach.effectOn) {
          applyAplPenalty(next, targetId, params.breach.aplPenalty);
          const targetBefore = findOperative(next, targetId);
          const rawAmount = Math.ceil(roll! / 2);
          const actual = applyDamage(next, targetId, rawAmount);
          if (actual > 0 && targetBefore && ctx2.damageObserver) {
            ctx2.damageObserver({
              kind: "breach",
              sourceOperativeId: actorId,
              sourceTeam: actor.team,
              targetOperativeId: targetId,
              targetTeam: targetBefore.team,
              amount: actual,
              rawAmount,
            });
          }
        }
      }
      removeIncapacitated(next);
      return next;
    },
  };
}

/**
 * HATCHWAY FIGHT，1AP（[TW] p.7 Close Quarters）：视为 Fight 动作。
 * 选敌改为：选取自身基座正贴着的开放 hatchway/breach point 之 access point 另一侧 2" 内的一名敌方；
 * 本动作期间视为互在 control range 内。处于敌方 control range 内或基座未贴着开放 access point 时不能做。
 */
export function hatchwayFight(
  actorId: string,
  accessPointId: string,
  targetId: string,
  params: RuleParams,
  id = `hatchwayFight:${actorId}`,
  opts: FightActionOptions = {},
): Action {
  const apCost = params.apCost.hatchwayFight;
  const spec: ActionSpec = {
    id,
    kind: "hatchway_fight",
    actorId,
    accessPointId,
    targetId,
    ...(opts.weaponId !== undefined ? { weaponId: opts.weaponId } : {}),
    ...(opts.defenderWeaponId !== undefined ? { defenderWeaponId: opts.defenderWeaponId } : {}),
  };
  return {
    id,
    kind: "hatchway_fight",
    actorId,
    cost: { ap: apCost },
    spec,
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (!op.deployed || op.woundsCurrent <= 0) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      const ap = findAccessPoint(state, accessPointId);
      const target = findOperative(state, targetId);
      if (!target || !isValidHatchwayFightTarget(state, op, ap, target, params)) return false;
      if (!chooseMeleeWeapon(op, opts.weaponId, state.counteracting)) return false;
      return pickWeapon(target, "melee", opts.defenderWeaponId) !== null;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const attacker = findOperative(next, actorId);
      const defender = findOperative(next, targetId);
      const attackerWeapon = attacker ? chooseMeleeWeapon(attacker, opts.weaponId, next.counteracting) : null;
      const defenderWeapon = defender ? pickWeapon(defender, "melee", opts.defenderWeaponId) : null;
      if (!attacker || !defender || !attackerWeapon || !defenderWeapon) {
        return { aborted: true, reason: "找不到可用的近战武器" };
      }
      applyFightWeapons(
        next,
        attacker,
        defender,
        attackerWeapon,
        defenderWeapon,
        params,
        true,
        false,
        ctx2.damageObserver,
        {
          actionKind: "hatchway_fight",
          actorId: attacker.id,
          actorTeam: attacker.team,
          counteracting: state.counteracting,
        },
      );
      return next;
    },
  };
}

/**
 * INITIATE TRANSMISSION，1AP（[HG] p.2 MISSION ACTION；[W-CR] objective 控制口径）：
 * 目标必须是己方控制的 1 个 objective marker，使其进入 transmitting 直到下个 TP 开始。
 * - 仅当任务规则含 `missionActions` 的 `initiate_transmission`（effect 匹配）时可用；
 *   开放对战 / 旧任务包 / 无该动作规则的任务不可用（§37）；
 * - 禁用 TP（Hivestorm：第 1 TP）与「处于敌方 control range 内」按规则数据判定；
 * - 目标已 transmitting 或不是己方控制时不可用；
 * - 反制中作为 1AP 动作同样可用（[UL] p.3）。
 */
export function initiateTransmission(
  actorId: string,
  objectiveId: string,
  params: RuleParams,
  id = `initiateTransmission:${actorId}:${objectiveId}`,
): Action {
  const spec: ActionSpec = { id, kind: "initiate_transmission", actorId, objectiveId };
  return {
    id,
    kind: "initiate_transmission",
    actorId,
    cost: { ap: 1 },
    spec,
    effectiveCost(state) {
      const rule = transmissionRuleFor(state);
      return { ap: rule ? rule.ap : 1 };
    },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op || !op.deployed || op.woundsCurrent <= 0) return false;
      const rule = transmissionRuleFor(state);
      if (!rule) return false;
      if (rule.forbiddenTurningPoints.includes(state.tp)) return false;
      if (
        rule.forbiddenInEnemyControlRange &&
        enemiesInControlRange(state, op, params.controlRangeIn).length > 0
      ) {
        return false;
      }
      const objective = state.objectives.find((o) => o.id === objectiveId);
      if (!objective) return false;
      if (objective.controller !== op.team) return false;
      if (objective.transmitting === true) return false;
      return true;
    },
    apply(state) {
      const next = cloneState(state);
      const objective = next.objectives.find((o) => o.id === objectiveId);
      if (!objective) return { aborted: true, reason: `找不到 objective ${objectiveId}` };
      objective.transmitting = true;
      return next;
    },
  };
}

/**
 * Guard 通用动作，1AP（[TW] p.7 Close Quarters）：
 * 干员进入 on guard；视为 Shoot 动作；Conceal order 或处于敌方 control range 内时不能做。
 * 结束条件与打断窗口见 engine.ts（openGuardWindowAfterAction）与 onGuardInterrupt。
 */
export function guard(actorId: string, params: RuleParams, id = `guard:${actorId}`): Action {
  const ap = params.apCost.guard;
  const spec: ActionSpec = { id, kind: "guard", actorId };
  return {
    id,
    kind: "guard",
    actorId,
    cost: { ap },
    spec,
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (op.breachAtReducedCost) return false; // Guard 视为 Shoot，受减费 Breach 的「or vice versa」限制
      if (op.order !== "engage") return false; // 不能有 Conceal order（[TW] p.7）
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      return true;
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.onGuard = true;
      return next;
    },
  };
}

/**
 * 放弃当前 on guard 打断窗口（不打断这次敌方激活，敌方继续行动）。
 * 若敌方此刻在该阵营 on guard 干员的 control range 内结束了动作，则该干员的 on guard 结束（[TW] p.7）。
 */
export function skipGuard(teamId: string, id = `skipGuard:${teamId}`): Action {
  const spec: ActionSpec = { id, kind: "skip_guard", actorId: teamId };
  return {
    id,
    kind: "skip_guard",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute: (state) => state.guardWindow === teamId,
    apply(state, ctx) {
      const next = cloneState(state);
      next.guardWindow = null;
      const active = next.activeOperativeId ? findOperative(next, next.activeOperativeId) : undefined;
      if (active) {
        for (const op of next.operatives) {
          if (op.team === teamId && op.onGuard && inControlRange(next, op, active, ctx.params.controlRangeIn)) {
            op.onGuard = false;
          }
        }
      }
      return next;
    },
  };
}

export interface OnGuardInterruptOptions {
  /** hatchway_fight = 视为 Fight 的 Hatchway Fight（On Guard 原文明确包含，[TW] p.7）。 */
  kind: "shoot" | "fight" | "hatchway_fight";
  targetId: string;
  /** Hatchway Fight 使用的开放 access point id（kind = hatchway_fight 时必填）。 */
  accessPointId?: string;
  weaponId?: string;
  /** Torrent x 次要目标（Shoot 时）。 */
  secondaryTargetIds?: string[];
  /** 防守方选择的近战武器（Fight 时）。 */
  defenderWeaponId?: string;
}

/** on guard 干员是否处于敌方 control range 内（决定是否走 point-blank shot 规则，[TW] p.7）。 */
function isInEnemyControlRange(state: GameState, op: Operative, params: RuleParams): boolean {
  return enemiesInControlRange(state, op, params.controlRangeIn).length > 0;
}

/**
 * On Guard 打断（[TW] p.7）：每个敌方激活限一次，敌方做完一个动作后，
 * 选一名 on guard 友方免费做一次 Shoot 或 Fight（含视为它们的动作：Hatchway Fight，[TW] p.7）。
 *
 * - 免费：不花 AP、不改该干员的 APL/actionsUsed 台账；但 Limited 次数照计；
 * - 该动作不属于其自己的激活/反制，故不受 Heavy 的移动/使用限制；
 * - Point-blank shot：若该干员处于敌方 control range 内，可射击 control range 内的敌方
 *   （无视通常的合法目标条件），Hit stat 变差 1，且到被打断敌方激活结束前不能 retaliate；
 * - 打断后该干员不再 on guard，且本 TP 不能 counteract（[UL] p.8 FAQ）。
 */
export function onGuardInterrupt(
  guardOperativeId: string,
  opts: OnGuardInterruptOptions,
  params: RuleParams,
  id = `onGuardInterrupt:${guardOperativeId}:${opts.kind}`,
): Action {
  const spec: ActionSpec = {
    id,
    kind: "on_guard_interrupt",
    actorId: guardOperativeId,
    variant: opts.kind,
    targetId: opts.targetId,
    ...(opts.accessPointId !== undefined ? { accessPointId: opts.accessPointId } : {}),
    ...(opts.weaponId !== undefined ? { weaponId: opts.weaponId } : {}),
    ...(opts.secondaryTargetIds && opts.secondaryTargetIds.length > 0
      ? { secondaryTargetIds: [...opts.secondaryTargetIds] }
      : {}),
    ...(opts.defenderWeaponId !== undefined ? { defenderWeaponId: opts.defenderWeaponId } : {}),
  };
  return {
    id,
    kind: "on_guard_interrupt",
    actorId: guardOperativeId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      const op = findOperative(state, guardOperativeId);
      if (!op || !op.deployed || op.woundsCurrent <= 0 || !op.onGuard) return false;
      if (state.guardWindow !== op.team) return false;
      const target = findOperative(state, opts.targetId);
      if (!target || !target.deployed || target.woundsCurrent <= 0) return false;
      if (target.team === op.team) return false;
      if (opts.kind === "shoot") {
        const weapon = chooseShootWeapon(op, { weaponId: opts.weaponId }, false, true);
        if (!weapon) return false;
        if (isInEnemyControlRange(state, op, params)) {
          // Point-blank shot：目标必须是自身 control range 内的敌方（即使通常不是合法目标）
          if (!inControlRange(state, op, target, params.controlRangeIn)) return false;
        } else if (!isValidShootTarget(state, op, target, weapon, params)) {
          return false;
        }
        const secondary = opts.secondaryTargetIds ?? [];
        if (secondary.length > 0) {
          if (rangeRuleOf(weapon, "torrent") === null) return false;
          if (new Set(secondary).size !== secondary.length) return false;
          for (const sid of secondary) {
            const candidate = findOperative(state, sid);
            if (!candidate) return false;
            if (!isValidTorrentSecondary(state, op, target, candidate, weapon, params)) return false;
          }
        }
        return true;
      }
      if (opts.kind === "hatchway_fight") {
        const ap = opts.accessPointId !== undefined ? findAccessPoint(state, opts.accessPointId) : undefined;
        if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
        if (!isValidHatchwayFightTarget(state, op, ap, target, params)) return false;
        if (!chooseMeleeWeapon(op, opts.weaponId, false, true)) return false;
        return pickWeapon(target, "melee", opts.defenderWeaponId) !== null;
      }
      // Fight：通常的 Fight 条件（目标在 control range 内）
      if (!inControlRange(state, op, target, params.controlRangeIn)) return false;
      if (!chooseMeleeWeapon(op, opts.weaponId, false, true)) return false;
      return pickWeapon(target, "melee", opts.defenderWeaponId) !== null;
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const activeBefore = next.activeOperativeId ? findOperative(next, next.activeOperativeId) : undefined;
      const activeTeam = activeBefore?.team;
      const op = findOperative(next, guardOperativeId);
      if (!op) return { aborted: true, reason: "找不到 on guard 干员" };
      next.guardWindow = null;
      next.guardInterruptUsed = true;
      op.onGuard = false;
      op.cannotCounteractThisTp = true;

      if (opts.kind === "shoot") {
        const weapon = chooseShootWeapon(op, { weaponId: opts.weaponId }, false, true);
        if (!weapon) return { aborted: true, reason: "找不到可用的远程武器" };
        const pointBlank = isInEnemyControlRange(next, op, ctx.params);
        if (pointBlank) op.cannotRetaliate = true;
        op.weaponUses = { ...op.weaponUses, [weapon.id]: (op.weaponUses[weapon.id] ?? 0) + 1 };
        resolveShootWithRollWindows(
          next,
          guardOperativeId,
          opts.targetId,
          weapon,
          ctx.params,
          stateDiceRoller(next),
          {
            secondaryTargetIds: opts.secondaryTargetIds ?? [],
            hitWorsen: pointBlank ? 1 : 0,
            meta: {
              actionKind: "on_guard_interrupt",
              actorId: guardOperativeId,
              actorTeam: op.team,
              counteracting: false,
              ...(activeBefore ? { interruptedOperativeId: activeBefore.id } : {}),
              ...(activeTeam !== undefined ? { interruptedTeam: activeTeam } : {}),
            },
          },
          ctx.damageObserver,
        );
      } else {
        if (opts.kind === "hatchway_fight") {
          const ap = opts.accessPointId !== undefined ? findAccessPoint(next, opts.accessPointId) : undefined;
          if (!ap || ap.status !== "open") return { aborted: true, reason: "找不到开放的 access point" };
        }
        const attackerWeapon = chooseMeleeWeapon(op, opts.weaponId, false, true);
        const target = findOperative(next, opts.targetId);
        const defenderWeapon = target ? pickWeapon(target, "melee", opts.defenderWeaponId) : null;
        if (!target || !attackerWeapon || !defenderWeapon) {
          return { aborted: true, reason: "找不到可用的近战武器" };
        }
        applyFightWeapons(
          next,
          op,
          target,
          attackerWeapon,
          defenderWeapon,
          ctx.params,
          false,
          false,
          ctx.damageObserver,
          {
            actionKind: "on_guard_interrupt",
            actorId: op.id,
            actorTeam: op.team,
            counteracting: false,
            ...(activeBefore ? { interruptedOperativeId: activeBefore.id } : {}),
            ...(activeTeam !== undefined ? { interruptedTeam: activeTeam } : {}),
          },
        );
      }

      // 被打断的敌方干员若在打断动作中失能，其激活立即结束并交接回合（[UL] p.3）；
      // 若仍待 Unending Bloodshed 响应，则等窗口关闭后再由 commit 收尾。
      if (
        next.pendingUnendingBloodshed === undefined &&
        next.pendingRollWindow === undefined &&
        activeBefore &&
        activeTeam &&
        !findOperative(next, activeBefore.id)
      ) {
        advanceTurn(next, ctx.params, activeTeam);
      }
      return next;
    },
  };
}

/** 花 CP（ploy / Command Re-roll）。[LR] p.1：ploy 一律 1CP，除 Command Re-roll 外每 TP 每种限一次 */
export function spendCp(
  actorId: string,
  params: RuleParams,
  cpCost = params.ployCostCp,
  diceCount = 1,
  reason: SpendCpReason = "firefight_ploy",
  id = `spendCp:${actorId}`,
): Action {
  const spec: ActionSpec = {
    id,
    kind: "spend_cp",
    actorId,
    cpCost,
    diceCount,
    reason,
  };
  return {
    id,
    kind: "spend_cp",
    actorId,
    cost: { ap: 0, cp: cpCost },
    cpReason: reason,
    spec,
    canExecute(state) {
      const op = findOperative(state, actorId);
      if (!op) return false;
      const inFirefight = state.phase === "turning_point" && state.subPhase === "firefight";
      const inStrategyGambits =
        state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "gambits";
      if ((reason === "command_re_roll" || reason === "firefight_ploy") && !inFirefight) return false;
      if (reason === "strategic_gambit" && !inStrategyGambits) return false;
      return (state.cp[op.team] ?? 0) >= cpCost;
    },
    apply(state) {
      const next = cloneState(state);
      next.rng = { ...next.rng, drawn: next.rng.drawn + diceCount };
      return next;
    },
  };
}

/**
 * 结束本次激活。[LR] p.1：干员变 expended；全部 expended 则 TP 结束。
 * 交替激活与 Counteract 窗口的交接由 advanceTurn 统一处理。
 */
export function endActivation(actorId: string, id = `endAct:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "end_activation", actorId };
  return {
    id,
    kind: "end_activation",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute: () => true,
    apply(state, ctx) {
      const next = cloneState(state);
      const op = findOperative(next, actorId)!;
      op.activationState = "expended";
      op.activationStarted = false;
      op.breachAtReducedCost = false; // 激活结束，减费 Breach 互斥只限本次激活
      op.teleportedThisActivation = false; // 激活结束，传送每激活限一次只限本次激活
      // Mutability and Change 只持续到本次激活结束（仅字段存在时才删除）。
      if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
      if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
      // Shockwave token：带 token 的 operative expended 时移除（[HG] p.2 TP3；§36）
      op.statuses.delete(SHOCKWAVE_TOKEN);
      next.pendingMove = null;
      expireStunOnActivationEnd(op); // Stun 持续到「下次激活结束」（[LR] p.3）
      expireAplPenaltiesOnActivationEnd(op); // 临时 APL 减少（如 Breach，[TW] p.4）
      advanceTurn(next, ctx.params, op.team);
      return next;
    },
  };
}

/**
 * 开始一次 counteract：选一名 expended 且符合 order 条件的友方干员，
 * 免费做一次 1AP 动作（不含 Guard，最多移动 2"）。[LR] p.1；[UL] p.3
 */
export function counteract(actorId: string, id = `counteract:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "counteract", actorId };
  return {
    id,
    kind: "counteract",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute: () => true,
    apply(state) {
      const next = cloneState(state);
      next.activeOperativeId = actorId;
      next.counteracting = true;
      next.pendingMove = null;
      const op = findOperative(next, actorId);
      if (op) {
        op.weaponsUsed = []; // 新的 counteraction 重新开始 Heavy 台账
        delete op.astartesRepeatUsed; // 反制是新的动作窗口：重算 Astartes 限次
        op.breachAtReducedCost = false; // 新的 counteraction 重置减费 Breach 互斥
        op.teleportedThisActivation = false; // 反制不是上一次激活：重置传送限次（反制只允许一个动作，故至多传送一次）
        if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
        if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
      }
      return next;
    },
  };
}

/** 放弃本次 counteract 窗口（或取消尚未做动作的反制）。 */
export function skipCounteract(teamId: string, id = `skipCounteract:${teamId}`): Action {
  const spec: ActionSpec = { id, kind: "skip_counteract", actorId: teamId };
  return {
    id,
    kind: "skip_counteract",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute: (state) => state.activeTeam === teamId,
    apply(state, ctx) {
      const next = cloneState(state);
      advanceTurnWithoutOnslaught(next, ctx.params, teamId);
      return next;
    },
  };
}

/**
 * 开始激活并选定 order。[LR] p.1「Whenever an operative activates, first select its order」
 * 这一步同时重置本次激活的 AP 台账——APL 是「本次激活」的上限，不是全局余额。
 */
export function setOrder(actorId: string, order: "engage" | "conceal", id = `order:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "activate", actorId, order };
  return {
    id,
    kind: "activate",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute: () => true,
    apply(state) {
      const next = cloneState(state);
      const op = findOperative(next, actorId)!;
      next.pendingMove = null;
      op.order = order;
      op.onGuard = false; // order 被改变 → on guard 结束（[TW] p.7）
      op.activationStarted = true;
      op.aplSpent = 0;
      op.actionsUsed = new Set();
      op.weaponsUsed = [];
      delete op.astartesRepeatUsed; // Astartes 每次激活限次重置（缺省不写该键）
      op.breachAtReducedCost = false; // 新激活重置减费 Breach 互斥
      op.teleportedThisActivation = false; // 新激活重置传送限次
      if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
      if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
      // OPTICS（[AOD] p.3，Stage 67）：效果持续到该干员「下次激活开始」，setOrder 即其起点。
      clearOpticsEffectForOperative(next, op.id);
      next.activeOperativeId = op.id;
      next.guardWindow = null;
      next.guardInterruptUsed = false; // 新激活：每个敌方激活可被打断一次（[TW] p.7）
      return next;
    },
  };
}

/**
 * 部署：drop zone 内、完全位于其中、并直接带 Conceal order。[LR] p.1
 * 部署顺序：从有 initiative 的一方开始，双方轮流各放三分之一（向上取整）。
 * 全部部署完毕后自动进入 TP1 的 Strategy phase。
 */
export function deploy(actorId: string, to: Point, id = `deploy:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "deploy", actorId, to: { ...to } };
  return {
    id,
    kind: "deploy",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute(state, ctx) {
      const op = findOperative(state, actorId);
      if (state.phase !== "deploy" || !op) return false;
      const zone = state.dropZones[op.team];
      if (!zone) return false;
      if (!placeable(state, op, to, ctx.params)) return false;
      if (!teleportPadSpaceAvailable(state, op.id, to)) return false;
      return circleFitsInZone({ position: to, baseRadius: op.baseRadius }, zone, ctx.params.deployEdgeBufferIn);
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const moved = findOperative(next, actorId)!;
      moved.position = to;
      moved.order = "conceal"; // 部署即 Conceal [LR] p.1
      moved.deployed = true;

      const teamSize = next.operatives.filter((o) => o.team === moved.team).length;
      const { numerator, denominator } = ctx.params.deployFraction;
      const batchSize = Math.max(1, Math.ceil((teamSize * numerator) / denominator));
      const deployedByTeam = next.operatives.filter((o) => o.team === moved.team && o.deployed).length;
      const teamHasUndeployed = next.operatives.some((o) => o.team === moved.team && !o.deployed);

      if (!next.operatives.some((o) => !o.deployed)) {
        enterTurningPoint(next, 1);
        return next;
      }
      const other = otherTeam(next, moved.team);
      const otherHasUndeployed = other !== null && next.operatives.some((o) => o.team === other && !o.deployed);
      const batchDone = deployedByTeam % batchSize === 0 || !teamHasUndeployed;
      next.activeTeam = batchDone && otherHasUndeployed ? other : moved.team;
      return next;
    },
  };
}

// ---------------------------------------------------------------------------
// 流程动作：setup → deploy → (strategy → firefight) × TP → game_end
// ---------------------------------------------------------------------------

/** 用 (seed, index) 掷骰：每方 1D6，平局重掷直到分出胜负。 */
function rollOffForInitiative(state: GameState): string {
  const [a, b] = state.teams;
  if (!a || !b) throw new Error("对局必须有两方阵营");
  for (;;) {
    const { roll, next } = preRoll(state.rng, 2);
    state.rng = next;
    const [da, db] = resolve(state.rng.seed, roll);
    if (da! > db!) return a;
    if (db! > da!) return b;
  }
}

/**
 * setup → deploy：随机决定部署 initiative。
 * - 任务模式：部署区已由任务包预置在 `state.dropZones`；
 * - 无任务开放对战：`state.dropZones` 为空，须由 initiative 方用 `chooseDropZone` 选边生成（[LR] p.1）。
 */
export function startDeployment(
  params: RuleParams = KT3_PARAMS,
  id = "flow:startDeployment",
): Action {
  const spec: ActionSpec = { id, kind: "start_deployment", actorId: "system" };
  return {
    id,
    kind: "start_deployment",
    actorId: "system",
    cost: { ap: 0 },
    spec,
    canExecute: (state) => state.phase === "setup",
    apply(state) {
      const next = cloneState(state);
      const winner = rollOffForInitiative(next);
      next.phase = "deploy";
      next.subPhase = null;
      next.strategyStep = null;
      next.initiative = winner;
      next.activeTeam = winner;
      next.activeOperativeId = null;
      next.initiativeDecider = null;
      // Facing the Firing（[HG] p.2）：Set up the Battle 步骤随机确定一条中立 killzone edge
      // 同时作为 Massif Ballistus killzone edge；仅带该 setup rule 的任务模式生效。
      if (
        next.mode === "mission" &&
        next.missionRules?.randomMassifBallistusEdge &&
        next.massifBallistusEdge === undefined
      ) {
        const neutral = neutralKillzoneEdges(next.dropZones, params);
        if (neutral.length === 0) {
          return { aborted: true, reason: "Facing the Firing：无法从部署区推导出中立 killzone edge" };
        }
        const d6 = rollD6(next);
        const index = Math.min(neutral.length - 1, Math.floor(((d6 - 1) * neutral.length) / 6));
        next.massifBallistusEdge = neutral[index]!;
      }
      return next;
    },
  };
}

/**
 * 无任务开放对战：部署 initiative 方选择自己那条 killzone 边，对边归对方；
 * 每方部署区为距各自边 3" 以内的带状区（[LR] p.1）。
 * 只在 open_play、deploy 阶段、尚未部署任何干员、尚未选边时合法。
 */
export function chooseDropZone(
  teamId: string,
  edge: BoardEdge,
  params: RuleParams,
  id = `flow:chooseDropZone:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "choose_drop_zone", actorId: teamId, edge };
  return {
    id,
    kind: "choose_drop_zone",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      if (state.mode !== "open_play" || state.phase !== "deploy") return false;
      if (state.initiative !== teamId) return false;
      if (state.operatives.some((o) => o.deployed)) return false;
      if (Object.keys(state.dropZones).length > 0) return false;
      if (!isBoardEdge(edge)) return false;
      return otherTeam(state, teamId) !== null;
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const other = otherTeam(next, teamId);
      if (other === null) throw new Error("开放对战需要两方阵营");
      next.dropZones = {
        [teamId]: dropZonePolygon(edge, ctx.params),
        [other]: dropZonePolygon(oppositeEdge(edge), ctx.params),
      };
      next.activeTeam = teamId;
      return next;
    },
  };
}

/**
 * 每个 Strategy phase 双方各掷 1D6：点数高者决定谁有 initiative；
 * 平局则由当前没有 initiative 的一方决定。[LR] p.1
 */
export function rollInitiative(id = "flow:rollInitiative"): Action {
  const spec: ActionSpec = { id, kind: "roll_initiative", actorId: "system" };
  return {
    id,
    kind: "roll_initiative",
    actorId: "system",
    cost: { ap: 0 },
    spec,
    canExecute: (state) => state.phase === "turning_point" && state.subPhase === "strategy" && state.strategyStep === "roll",
    apply(state) {
      const next = cloneState(state);
      const [a, b] = next.teams;
      if (!a || !b) throw new Error("对局必须有两方阵营");
      const { roll, next: rngNext } = preRoll(next.rng, 2);
      next.rng = rngNext;
      const [da, db] = resolve(next.rng.seed, roll);
      let decider: string;
      if (da! > db!) decider = a;
      else if (db! > da!) decider = b;
      else decider = next.initiative === a ? b : a; // 平局：当前没有 initiative 的一方决定
      next.initiativeDecider = decider;
      next.strategyStep = "decide";
      return next;
    },
  };
}

/**
 * 决定权持有者指定 initiative 归属；随后执行 Strategy phase 的 CP 发放与 Ready step。
 * [LR] p.1：首个 Strategy phase 双方各 +1CP；之后有 initiative 者 +1，无 initiative 者 +2。
 */
export function chooseInitiative(
  teamId: string,
  chosenTeam: string,
  params: RuleParams,
  id = `flow:chooseInitiative:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "choose_initiative", actorId: teamId, chosenTeam };
  return {
    id,
    kind: "choose_initiative",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return state.initiativeDecider === teamId && state.teams.includes(chosenTeam);
    },
    apply(state) {
      const next = cloneState(state);
      next.initiative = chosenTeam;
      next.initiativeDecider = null;
      next.strategyStep = "gambits";
      next.activeTeam = chosenTeam;

      if (next.tp === 1) {
        for (const t of next.teams) addCp(next, t, params.firstStrategyPhaseCp, "strategy_phase_gain");
      } else {
        addCp(next, chosenTeam, params.laterStrategyPhaseCp.withInitiative, "strategy_phase_gain");
        for (const t of next.teams) {
          if (t !== chosenTeam) addCp(next, t, params.laterStrategyPhaseCp.withoutInitiative, "strategy_phase_gain");
        }
      }

      // Ready step：所有友方干员翻回 ready 面
      next.pendingMove = null;
      for (const op of next.operatives) {
        if (!op.deployed) continue;
        op.activationState = "ready";
        op.activationStarted = false;
        op.aplSpent = 0;
        op.actionsUsed = new Set();
        op.weaponsUsed = [];
        delete op.astartesRepeatUsed; // Ready step：Astartes 本次激活限次清零
        op.breachAtReducedCost = false;
        op.teleportedThisActivation = false;
        if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
        if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
        // Mutability and Change 的 WARRIOR Mark 锁只持续「本 TP」，Ready step 清理（仅键存在时删除）。
        if (op.marksLockedThisTp !== undefined) delete op.marksLockedThisTp;
        op.counteractedThisTp = false;
        op.onGuard = false;
        op.cannotCounteractThisTp = false;
        op.cannotRetaliate = false;
      }
      next.activeOperativeId = null;
      next.gambitPassed = emptyTeamRecord(next.teams, () => false);
      next.gambitsUsed = emptyTeamRecord(next.teams, () => []);
      // Firefight ploy 每 TP 限次记录在 Ready step 重置；仅在键存在时删除，保持旧状态哈希不变。
      if (next.firefightPloysUsed !== undefined) delete next.firefightPloysUsed;
      // QUICKSILVER SPEED 的「本 TP 移动过」记录同样按 TP 清零（仅键存在时删除）。
      if (next.movedThisTp !== undefined) delete next.movedThisTp;
      // AUSPEX 持续到本次激活/反制结束；Ready step 进入新 TP 时清掉任何残留效果。
      if (next.auspexEffect !== undefined) delete next.auspexEffect;
      // Stage 68 §75：LEGIONARIES 数据卡能力的 TP 级记录随新 TP 重置（仅键存在时删除）。
      if (next.eyesOfTheGodsUsed !== undefined) delete next.eyesOfTheGodsUsed;
      if (next.siphonLifeUsedThisTp !== undefined) delete next.siphonLifeUsedThisTp;
      for (const op of next.operatives) {
        if (op.aplBonusThisTp !== undefined) delete op.aplBonusThisTp;
      }

      // TP3 任务规则 Ready step 效果（[HG] p.2 Devastating Report；§36）：
      // 先按 operative id 升序逐个掷 D3+1 伤害（D3 = ceil(D6/2)，分别掷骰），移除失能者；
      // 再给「无 intervening Light or Heavy」的存活 operative 加 Shockwave token。
      const readyEffect =
        next.mode === "mission"
          ? next.missionRules?.readyStepEffects?.find((effect) => effect.tp === next.tp)
          : undefined;
      if (readyEffect) {
        const edge = next.massifBallistusEdge;
        if (edge === undefined) {
          return {
            aborted: true,
            reason: "任务 Ready step 效果需要 Massif Ballistus killzone edge（Facing the Firing 未结算）",
          };
        }
        if (readyEffect.heavyDamageDice === "D3+1") {
          const targets = next.operatives
            .filter(
              (op) =>
                op.deployed &&
                op.woundsCurrent > 0 &&
                !hasInterveningHeavyTerrainToEdge(op, edge, next.terrain, params),
            )
            .map((op) => op.id)
            .sort();
          for (const id of targets) {
            const d6 = rollD6(next);
            const damage = Math.ceil(d6 / 2) + 1;
            applyDamage(next, id, damage);
          }
          removeIncapacitated(next);
        }
        if (readyEffect.shockwaveToken) {
          const survivors = [...next.operatives]
            .filter((op) => op.deployed && op.woundsCurrent > 0)
            .sort((a, b) => a.id.localeCompare(b.id));
          for (const op of survivors) {
            if (!hasInterveningLightOrHeavyTerrainToEdge(op, edge, next.terrain, params)) {
              op.statuses.add(SHOCKWAVE_TOKEN);
            }
          }
        }
      }
      return next;
    },
  };
}

/**
 * Strategy phase 的 gambit 轮次：从 initiative 方开始轮流用 STRATEGIC GAMBIT 或 pass，
 * 直到双方连续 pass。连续两次 pass 后进入 Firefight phase，由 initiative 方先激活。
 */
export function passGambit(teamId: string, id = `flow:passGambit:${teamId}`): Action {
  const spec: ActionSpec = { id, kind: "pass_gambit", actorId: teamId };
  return {
    id,
    kind: "pass_gambit",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute: (state) => state.activeTeam === teamId,
    apply(state) {
      const next = cloneState(state);
      next.gambitPassed = { ...next.gambitPassed, [teamId]: true };
      const other = otherTeam(next, teamId);
      if (other && next.gambitPassed[other]) {
        // 连续两次 pass → Strategy phase 结束
        next.subPhase = "firefight";
        next.strategyStep = null;
        next.activeTeam = next.initiative;
        next.activeOperativeId = null;
        next.initiativeDecider = null;
      } else {
        next.activeTeam = other;
      }
      return next;
    },
  };
}

/** `strategicGambit` 的可选参数（Stage 64 §70：Doctrine / Adaptive Tactics 选择项）。 */
export interface StrategicGambitOptions {
  id?: string;
  /** COMBAT DOCTRINE：选择的 Doctrine。 */
  doctrine?: CombatDoctrineId;
  /** ADAPTIVE TACTICS：被替换的副战规与替代者。 */
  tacticFrom?: string;
  tacticTo?: string;
}

/** 使用一个 STRATEGIC GAMBIT（strategy ploy）：1CP，每个 ploy 每 TP 每方限一次。 */
export function strategicGambit(
  teamId: string,
  ployId: string,
  params: RuleParams,
  idOrOptions?: string | StrategicGambitOptions,
): Action {
  const options: StrategicGambitOptions =
    typeof idOrOptions === "string"
      ? { id: idOrOptions }
      : idOrOptions !== undefined
        ? idOrOptions
        : {};
  const doctrine = ployId === "combat_doctrine" ? options.doctrine : undefined;
  const tacticFrom = ployId === "adaptive_tactics" ? options.tacticFrom : undefined;
  const tacticTo = ployId === "adaptive_tactics" ? options.tacticTo : undefined;
  const suffix =
    doctrine !== undefined
      ? `:${doctrine}`
      : tacticFrom !== undefined && tacticTo !== undefined
        ? `:${tacticFrom}:${tacticTo}`
        : "";
  const id = options.id ?? `flow:gambit:${teamId}:${ployId}${suffix}`;
  const spec: ActionSpec = {
    id,
    kind: "strategic_gambit",
    actorId: teamId,
    ployId,
    ...(doctrine !== undefined ? { doctrine } : {}),
    ...(tacticFrom !== undefined ? { tacticFrom } : {}),
    ...(tacticTo !== undefined ? { tacticTo } : {}),
  };
  return {
    id,
    kind: "strategic_gambit",
    actorId: teamId,
    cpReason: "strategic_gambit",
    cost: { ap: 0, cp: params.ployCostCp },
    ...(ployId === "combat_doctrine" && doctrine !== undefined
      ? {
          effectiveCost(state: GameState, prm: RuleParams) {
            // DOCTRINE WARFARE（[AOD] p.1–2, p.10，Stage 67）：指定 Doctrine 首次 0CP。
            return { ap: 0, cp: combatDoctrineCpCost(state, teamId, doctrine, prm).cp };
          },
        }
      : {}),
    spec,
    canExecute(state) {
      if (state.activeTeam !== teamId) return false;
      if ((state.gambitsUsed[teamId] ?? []).includes(ployId)) return false;
      if (doctrine !== undefined && !(COMBAT_DOCTRINE_IDS as readonly string[]).includes(doctrine)) {
        return false;
      }
      if (ployId === "combat_doctrine" && doctrine === undefined) return false;
      if (ployId === "adaptive_tactics") {
        if (adaptiveTacticsError(state, teamId, tacticFrom, tacticTo) !== null) return false;
      }
      const cpNeeded =
        ployId === "combat_doctrine" && doctrine !== undefined
          ? combatDoctrineCpCost(state, teamId, doctrine, params).cp
          : params.ployCostCp;
      return (state.cp[teamId] ?? 0) >= cpNeeded;
    },
    apply(state) {
      const next = cloneState(state);
      next.gambitsUsed = {
        ...next.gambitsUsed,
        [teamId]: [...(next.gambitsUsed[teamId] ?? []), ployId],
      };
      if (ployId === "combat_doctrine" && doctrine !== undefined) {
        next.combatDoctrine = { ...(next.combatDoctrine ?? {}), [teamId]: doctrine };
        // DOCTRINE WARFARE：只有实际提供了 0CP 折扣的那次才登记该 Doctrine 已用（每项每场一次）。
        if (combatDoctrineCpCost(state, teamId, doctrine, params).doctrineWarfare) {
          markDoctrineWarfareUsed(next, teamId, doctrine);
        }
      } else if (ployId === "adaptive_tactics" && tacticFrom !== undefined && tacticTo !== undefined) {
        applyAdaptiveTacticsSwap(next, teamId, tacticFrom, tacticTo);
      }
      next.gambitPassed = { ...next.gambitPassed, [teamId]: false };
      next.activeTeam = otherTeam(next, teamId);
      return next;
    },
  };
}

/**
 * Heroic Leader（[AOD] p.1, p.10，Stage 67 §73）选项 2：
 * 「Use the Combat Doctrine strategy ploy when you activate a friendly ANGEL OF DEATH operative
 *  if this operative is in the killzone and isn't within control range of enemy operatives
 *  (pay its CP cost as normal). Note that you cannot do so if you've already used that ploy
 *  during this turning point.」
 * 规范：Firefight 子阶段、当前激活中的友方 AOD 干员尚未执行任何动作；Captain 在战场且
 * 不在敌方 control range 内；本 TP 未用过 Combat Doctrine 与 Heroic Leader；
 * 按 Combat Doctrine 正常支付 CP（Doctrine Warfare 可使其 0CP），并登记 gambitsUsed。
 */
export function heroicLeaderCombatDoctrine(
  teamId: string,
  doctrine: CombatDoctrineId,
  params: RuleParams,
  id = `flow:heroicLeaderCombatDoctrine:${teamId}:${doctrine}`,
): Action {
  const spec: ActionSpec = {
    id,
    kind: "heroic_leader_combat_doctrine",
    actorId: teamId,
    doctrine,
  };
  return {
    id,
    kind: "heroic_leader_combat_doctrine",
    actorId: teamId,
    cpReason: "strategic_gambit",
    cost: { ap: 0, cp: params.ployCostCp },
    effectiveCost(state, prm) {
      return { ap: 0, cp: combatDoctrineCpCost(state, teamId, doctrine, prm).cp };
    },
    spec,
    canExecute(state) {
      if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
      if (!state.teams.includes(teamId)) return false;
      if (state.counteracting) return false;
      if (state.activeTeam !== teamId) return false;
      if (!(COMBAT_DOCTRINE_IDS as readonly string[]).includes(doctrine)) return false;
      if ((state.gambitsUsed[teamId] ?? []).includes("combat_doctrine")) return false;
      if (heroicLeaderUsedThisTp(state, teamId) !== undefined) return false;
      if (state.activeOperativeId === null) return false;
      const active = findOperative(state, state.activeOperativeId);
      if (!active || active.team !== teamId) return false;
      if (!active.keywords.includes("ANGEL OF DEATH")) return false;
      if (!active.activationStarted || active.activationState !== "ready" || active.order === null) {
        return false;
      }
      // 原文「when you activate」：在选定 order 开始激活之后、第一个动作之前使用。
      if (active.actionsUsed.size > 0 || active.aplSpent > 0 || active.weaponsUsed.length > 0) {
        return false;
      }
      const captain = aodCaptainInKillzone(state, teamId);
      if (!captain) return false;
      if (enemiesInControlRange(state, captain, params.controlRangeIn).length > 0) return false;
      return (state.cp[teamId] ?? 0) >= combatDoctrineCpCost(state, teamId, doctrine, params).cp;
    },
    apply(state) {
      const next = cloneState(state);
      next.gambitsUsed = {
        ...next.gambitsUsed,
        [teamId]: [...(next.gambitsUsed[teamId] ?? []), "combat_doctrine"],
      };
      next.combatDoctrine = { ...(next.combatDoctrine ?? {}), [teamId]: doctrine };
      markHeroicLeaderUsedThisTp(next, teamId, "combat_doctrine");
      if (combatDoctrineCpCost(state, teamId, doctrine, params).doctrineWarfare) {
        markDoctrineWarfareUsed(next, teamId, doctrine);
      }
      return next;
    },
  };
}

/** `firefightPloy` 的可选参数（第 4 参数对象形式，或兼容旧调用的字符串 id）。 */
export interface FirefightPloyOptions {
  /** Sickening Captivation 必需的目标干员 id。 */
  targetId?: string;
  /** Unending Bloodshed 选择的未结算成功骰。 */
  success?: "normal" | "critical";
  /** ADJUST DOCTRINE 改选的 COMBAT DOCTRINE（Stage 64 §70）。 */
  doctrine?: CombatDoctrineId;
  /** 动作 id；未提供时按 team/ploy/target 生成。 */
  id?: string;
}

/**
 * 使用一个 FIREFIGHT PLOY：1CP，除 Command Re-roll 外每种每 TP 每方限一次。
 * actorId 为阵营 id（玩家在用 ploy，不是某枚干员做动作）；结算窗口由具体 ploy 原文决定。
 *
 * 兼容两种调用：`firefightPloy(team, ploy, params, id, options?)`（旧 4 参数）
 * 与 `firefightPloy(team, ploy, params, { targetId?, id? })`。
 */
export function firefightPloy(
  teamId: string,
  ployId: string,
  params: RuleParams,
  idOrOptions?: string | FirefightPloyOptions,
  maybeOptions?: FirefightPloyOptions,
): Action {
  const idOption = typeof idOrOptions === "string" ? idOrOptions : idOrOptions?.id;
  const options =
    typeof idOrOptions === "object" && idOrOptions !== null ? idOrOptions : maybeOptions;
  const targetId = options?.targetId;
  const success = ployId === "unending_bloodshed" ? options?.success : undefined;
  const doctrine = ployId === "adjust_doctrine" ? options?.doctrine : undefined;
  const id =
    idOption ??
    `flow:firefightPloy:${teamId}:${ployId}${targetId !== undefined ? `:${targetId}` : ""}${
      success !== undefined ? `:${success}` : ""
    }${doctrine !== undefined ? `:${doctrine}` : ""}`;
  const spec: ActionSpec = {
    id,
    kind: "firefight_ploy",
    actorId: teamId,
    ployId,
    ...(targetId !== undefined ? { targetId } : {}),
    ...(success !== undefined ? { success } : {}),
    ...(doctrine !== undefined ? { doctrine } : {}),
  };
  return {
    id,
    kind: "firefight_ploy",
    actorId: teamId,
    cpReason: "firefight_ploy",
    cost: { ap: 0, cp: params.ployCostCp },
    effectiveCost(state: GameState, prm: RuleParams) {
      // Stage 67：CHAPTER RELIQUARIES（Wrath 0CP）与 HEROIC LEADER（指定 Captain / Adjust Doctrine 0CP）。
      return { ap: 0, cp: firefightPloyCpCost(state, teamId, ployId, prm).cp };
    },
    spec,
    canExecute(state) {
      if (!state.teams.includes(teamId)) return false;
      if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
      if ((state.firefightPloysUsed?.[teamId] ?? []).includes(ployId)) return false;
      const cpNeeded = firefightPloyCpCost(state, teamId, ployId, params).cp;
      if ((state.cp[teamId] ?? 0) < cpNeeded) return false;
      if (ployId === "unending_bloodshed") {
        const pending = state.pendingUnendingBloodshed;
        if (!pending || pending.team !== teamId || success === undefined) return false;
        const count =
          pending.operativeId === pending.attackerId
            ? success === "normal"
              ? pending.attackerNormals
              : pending.attackerCriticals
            : success === "normal"
              ? pending.defenderNormals
              : pending.defenderCriticals;
        if (count <= 0) return false;
      }
      return (
        firefightPloyTriggerError(state, teamId, ployId, targetId, success, doctrine) === null
      );
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const discount = firefightPloyCpCost(state, teamId, ployId, params);
      if (ployId === "adjust_doctrine") {
        if (doctrine === undefined) return { aborted: true, reason: "Adjust Doctrine 未指定 Doctrine" };
        next.combatDoctrine = { ...(next.combatDoctrine ?? {}), [teamId]: doctrine };
      } else if (ployId === "unending_bloodshed") {
        if (success === undefined) return { aborted: true, reason: "Unending Bloodshed 未选择成功骰" };
        settleUnendingBloodshed(next, success, ctx2.damageObserver);
      } else if (ployId === "mutability_and_change") {
        const active =
          next.activeOperativeId !== null ? findOperative(next, next.activeOperativeId) : undefined;
        if (!active) return { aborted: true, reason: "Mutability and Change 没有当前激活干员" };
        active.aplBonusThisActivation = (active.aplBonusThisActivation ?? 0) + 1;
        active.repeatLockedThisActivation = true;
        // WARRIOR 本 TP 不能再改 Marks of Chaos（[LG] p.7, p.11；由 Infernal Pact 附加规则判定）。
        if (active.keywords.includes("WARRIOR")) active.marksLockedThisTp = true;
      } else if (ployId === "sickening_captivation") {
        if (targetId === undefined || !applyAplPenalty(next, targetId, 1)) {
          return { aborted: true, reason: "Sickening Captivation 无法对目标施加 APL 惩罚" };
        }
      } else if (ployId === "transhuman_physiology") {
        if (!applyTranshumanDefenceConversion(next)) {
          return { aborted: true, reason: "Transhuman Physiology 需要至少 1 枚 normal success" };
        }
      } else if (ployId === "wrath_of_vengeance") {
        const pending = next.pendingWrathOfVengeance;
        if (!pending || pending.team !== teamId) {
          return { aborted: true, reason: "Wrath of Vengeance 只在反制首动作后的响应窗口可用" };
        }
        delete next.pendingWrathOfVengeance;
        next.wrathExtraAction = {
          team: pending.team,
          operativeId: pending.operativeId,
          firstActionKind: pending.firstActionKind,
        };
      }
      const previous = next.firefightPloysUsed;
      const updated: Record<string, string[]> = {};
      for (const team of next.teams) updated[team] = [...(previous?.[team] ?? [])];
      updated[teamId] = [...(updated[teamId] ?? []), ployId];
      next.firefightPloysUsed = updated;
      // HEROIC LEADER（[AOD] p.1, p.10，Stage 67）：0CP 折扣来自 Captain 时登记本 TP 已用选项。
      if (discount.heroicLeaderOption !== undefined) {
        markHeroicLeaderUsedThisTp(next, teamId, discount.heroicLeaderOption);
      }
      if (ployId === "transhuman_physiology") {
        // 与 command_re_roll 同口径：先从克隆状态扣除实际 CP（可能因 Heroic Leader 为 0），
        // 窗口关闭后的继续结算看到真实剩余 CP（payCost 会用同一数值覆盖并写台账，不重复扣）。
        if (discount.cp > 0) {
          next.cp = { ...next.cp, [teamId]: (state.cp[teamId] ?? 0) - discount.cp };
        }
        const window = next.pendingRollWindow;
        if (window) {
          const eligible = eligibleRollWindowTeams(next, window, params);
          if (!eligible.includes(teamId)) {
            delete next.pendingRollWindow;
            resumeRollWindow(next, window, params, ctx2.damageObserver);
          }
        }
      }
      return next;
    },
  };
}

/** 放弃 Unending Bloodshed 失能前响应窗口（0AP/0CP），随后移除失能者并继续原动作的收尾。 */
export function skipUnendingBloodshed(
  teamId: string,
  id = `flow:skipUnendingBloodshed:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "skip_unending_bloodshed", actorId: teamId };
  return {
    id,
    kind: "skip_unending_bloodshed",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return state.pendingUnendingBloodshed?.team === teamId;
    },
    apply(state) {
      const next = cloneState(state);
      settleUnendingBloodshed(next, undefined);
      return next;
    },
  };
}

/**
 * 放弃 WRATH OF VENGEANCE 响应窗口（0AP/0CP，[AOD] p.7，Stage 65 §71）：
 * 不使用额外免费动作，反制按原规则结束（标记 counteractedThisTp 并交接回合）。
 */
export function skipWrathOfVengeance(
  teamId: string,
  id = `flow:skipWrath:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "skip_wrath_of_vengeance", actorId: teamId };
  return {
    id,
    kind: "skip_wrath_of_vengeance",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return state.pendingWrathOfVengeance?.team === teamId;
    },
    apply(state, ctx) {
      const next = cloneState(state);
      const pending = next.pendingWrathOfVengeance;
      if (!pending) return { aborted: true, reason: "当前没有 Wrath of Vengeance 响应窗口" };
      delete next.pendingWrathOfVengeance;
      const op = findOperative(next, pending.operativeId);
      if (op) op.counteractedThisTp = true;
      advanceTurn(next, ctx.params, pending.team);
      return next;
    },
  };
}

/**
 * Command Re-roll（[LR] p.1，Stage 61 §66）：1CP，Firefight ploy；掷完自己的攻击骰或防御骰后，
 * 重掷其中一枚己方骰子。actorId 为阵营 id（玩家在用 ploy，不是干员做动作）。
 * - 只在掷骰响应窗口存在、且轮到自己（`pendingRollWindow.turn`）时合法；
 * - 每枚骰只能重掷一次（含武器规则自动重掷过的骰子）；同一窗口可对不同骰子多次使用；
 * - 不写入 `firefightPloysUsed`（不受每 TP 每种一次限制）；CP 由 payCost 记入
 *   `cpReason: "command_re_roll"` 台账。
 */
export function commandReRoll(
  teamId: string,
  params: RuleParams,
  pool: "attack" | "defence",
  dieIndex: number,
  id = `flow:commandReRoll:${teamId}:${pool}:${dieIndex}`,
): Action {
  const spec: ActionSpec = { id, kind: "command_re_roll", actorId: teamId, pool, dieIndex };
  return {
    id,
    kind: "command_re_roll",
    actorId: teamId,
    cost: { ap: 0, cp: params.ployCostCp },
    cpReason: "command_re_roll",
    spec,
    canExecute(state) {
      const window = state.pendingRollWindow;
      if (!window || window.turn !== teamId) return false;
      if (!state.teams.includes(teamId)) return false;
      if ((state.cp[teamId] ?? 0) < params.ployCostCp) return false;
      if (pool === "defence" && window.kind !== "shoot_defence") return false;
      if (pool === "defence" && window.defenderTeam !== teamId) return false;
      if (pool === "attack" && window.kind === "shoot_defence") return false;
      const dice = rollWindowDiceFor(window, teamId, pool);
      if (!dice || !Number.isInteger(dieIndex) || dieIndex < 0 || dieIndex >= dice.length) return false;
      if (dice[dieIndex]!.rerolled || dice[dieIndex]!.converted === true) return false;
      return true;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const window = next.pendingRollWindow;
      if (!window) return { aborted: true, reason: "当前没有掷骰响应窗口" };
      applyRollWindowReroll(next, pool, dieIndex);
      // 先从克隆状态扣除 CP：窗口关闭后的继续结算可能再次开窗（下一目标 / 防御骰），
      // 需要看到本次响应后的真实剩余 CP。commit 的 payCost 会以同一数值覆盖并写台账（不重复扣）。
      next.cp = { ...next.cp, [teamId]: (state.cp[teamId] ?? 0) - params.ployCostCp };
      const updated = next.pendingRollWindow!;
      const decision = rollWindowAfterReroll(next, updated, params, teamId);
      if (decision.close) {
        delete next.pendingRollWindow;
        resumeRollWindow(next, updated, params, ctx2.damageObserver);
      } else {
        updated.turn = decision.turn!;
        updated.passed = decision.passed ?? [];
      }
      return next;
    },
  };
}

/** 放弃当前掷骰响应窗口中的本次机会（0AP/0CP）：Shoot 关闭窗口；Fight 交由另一方或双方连续 pass 后关闭。 */
export function passCommandReroll(teamId: string, id = `flow:passCommandReroll:${teamId}`): Action {
  const spec: ActionSpec = { id, kind: "pass_command_reroll", actorId: teamId };
  return {
    id,
    kind: "pass_command_reroll",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      return state.teams.includes(teamId) && state.pendingRollWindow?.turn === teamId;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const window = next.pendingRollWindow;
      if (!window) return { aborted: true, reason: "当前没有掷骰响应窗口" };
      const decision = rollWindowAfterPass(next, window, ctx2.params, teamId);
      if (decision.close) {
        delete next.pendingRollWindow;
        resumeRollWindow(next, window, ctx2.params, ctx2.damageObserver);
      } else {
        window.turn = decision.turn!;
        window.passed = decision.passed ?? [];
      }
      return next;
    },
  };
}

/**
 * OPTICS（[AOD] p.3，Stage 67 §73）：ELIMINATOR SNIPER 的 1AP 专属动作。
 * 原文：「Until the start of this operative's next activation, whenever it's shooting, enemy
 * operatives cannot be obscured. This operative cannot perform this action while within control
 * range of an enemy operative.」
 * 效果写入 `GameState.opticsEffects`（可选键）；该干员下次激活开始时（setOrder）清除。
 */
export function opticsAction(actorId: string, id = `optics:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "optics", actorId };
  return {
    id,
    kind: "optics",
    actorId,
    cost: { ap: OPTICS_AP_COST },
    spec,
    canExecute(state, ctx2) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (!hasAodAbility(op, "optics")) return false;
      if (!op.deployed || op.woundsCurrent <= 0) return false;
      if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
      if (opticsActiveFor(state, op.id)) return false;
      // 不能在敌方 control range 内执行。
      return enemiesInControlRange(state, op, ctx2.params.controlRangeIn).length === 0;
    },
    apply(state) {
      const next = cloneState(state);
      const op = findOperative(next, actorId);
      if (!op) return { aborted: true, reason: "找不到 OPTICS 的干员" };
      addOpticsEffect(next, op.team, actorId);
      return next;
    },
  };
}

/**
 * TILTING SHIELDS（[AOD] p.8, p.10，Stage 66 补齐）：0AP/0CP 装备响应。
 * 仅在 `pendingTiltingShields` 窗口且轮到本阵营时可用：登记本 TP 已用，封锁对手本序列
 * 攻击骰结果 <6 保留为 critical（Lethal / Rending / Severe 停用）。若窗口因此关闭则继续 Fight 结算。
 */
export function useTiltingShields(
  teamId: string,
  id = `flow:useTiltingShields:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "use_tilting_shields", actorId: teamId };
  return {
    id,
    kind: "use_tilting_shields",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      const window = state.pendingTiltingShields;
      if (!window || window.turn !== teamId) return false;
      if (!state.teams.includes(teamId)) return false;
      if (!window.eligibleTeams.includes(teamId)) return false;
      if (window.resolvedTeams.includes(teamId)) return false;
      if (!teamHasEquipment(state, teamId, "tilting_shields")) return false;
      if (equipmentUsedThisTp(state, teamId, "tilting_shields")) return false;
      return true;
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const window = next.pendingTiltingShields;
      if (!window || window.turn !== teamId) {
        return { aborted: true, reason: "当前 TILTING SHIELDS 响应窗口不属于该阵营" };
      }
      markEquipmentUsedThisTp(next, teamId, "tilting_shields");
      const opponentTeam = teamId === window.attackerTeam ? window.defenderTeam : window.attackerTeam;
      if (!window.blockedAttackTeams.includes(opponentTeam)) {
        window.blockedAttackTeams = [...window.blockedAttackTeams, opponentTeam];
      }
      window.resolvedTeams = [...window.resolvedTeams, teamId];
      const remaining = window.eligibleTeams.find((t) => !window.resolvedTeams.includes(t));
      if (remaining !== undefined) {
        window.turn = remaining;
        return next;
      }
      const finished = window;
      delete next.pendingTiltingShields;
      resumeFightAfterTiltingShields(next, finished, ctx2.params, ctx2.damageObserver);
      return next;
    },
  };
}

/** 放弃 TILTING SHIELDS 响应窗口中的本方机会（0AP/0CP）；所有合格方都放弃后继续 Fight 结算。 */
export function declineTiltingShields(
  teamId: string,
  id = `flow:declineTiltingShields:${teamId}`,
): Action {
  const spec: ActionSpec = { id, kind: "decline_tilting_shields", actorId: teamId };
  return {
    id,
    kind: "decline_tilting_shields",
    actorId: teamId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      const window = state.pendingTiltingShields;
      return window !== undefined && window.turn === teamId && state.teams.includes(teamId);
    },
    apply(state, ctx2) {
      const next = cloneState(state);
      const window = next.pendingTiltingShields;
      if (!window || window.turn !== teamId) {
        return { aborted: true, reason: "当前 TILTING SHIELDS 响应窗口不属于该阵营" };
      }
      window.resolvedTeams = [...window.resolvedTeams, teamId];
      const remaining = window.eligibleTeams.find((t) => !window.resolvedTeams.includes(t));
      if (remaining !== undefined) {
        window.turn = remaining;
        return next;
      }
      const finished = window;
      delete next.pendingTiltingShields;
      resumeFightAfterTiltingShields(next, finished, ctx2.params, ctx2.damageObserver);
      return next;
    },
  };
}

/**
 * UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：ANOINTED 每场一次的 0AP 激活规则。
 * 原文（Update 1.0 后）：「Once per battle, when this operative is activated, you can use this
 * rule. If you do, until the end of the battle: this operative cannot perform the Pick Up Marker
 * or mission actions (excluding Operate Hatch); Normal and Critical Dmg of 4 or more inflicts
 * 1 less damage on this operative (NURGLE：单枚攻击骰伤害合计至多 −1)；its daemonic claw has
 * the Ceaseless and Lethal 5+ weapon rules.」
 * 规范：Firefight 子阶段、当前激活中的 ANOINTED 干员（本激活任意时点；反制中不可用）；
 * 使用写 `unleashDaemonUsed` 与 `unleashDaemonActive`（整场保留）。任务 marker 相关禁令
 * 在开放对战引擎无效果（见 rules-notes §75 口径）。
 */
export function unleashDaemon(actorId: string, id = `unleash_daemon:${actorId}`): Action {
  const spec: ActionSpec = { id, kind: "unleash_daemon", actorId };
  return {
    id,
    kind: "unleash_daemon",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute(state) {
      if (state.legionaryAbilities !== true) return false;
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (!hasLegionaryAbility(op, "unleash_daemon")) return false;
      if (!op.deployed || op.woundsCurrent <= 0) return false;
      if (state.phase !== "turning_point" || state.subPhase !== "firefight") return false;
      if (state.counteracting) return false;
      if (state.unleashDaemonUsed?.[actorId]) return false;
      return true;
    },
    apply(state) {
      const next = cloneState(state);
      next.unleashDaemonUsed = { ...(next.unleashDaemonUsed ?? {}), [actorId]: true };
      next.unleashDaemonActive = { ...(next.unleashDaemonActive ?? {}), [actorId]: true };
      return next;
    },
  };
}

/**
 * Infernal Pact（[LG] p.3, p.11）：每队每场一次，在友方 LEGIONARY WARRIOR 干员激活开始时，
 * 把该干员的 Marks of Chaos 关键词改为另一个 Mark。0AP/0CP，不是干员动作（不记 AP/动作台账）。
 * 窗口、WARRIOR 条件、每队一次与 Mutability 的 WARRIOR 本 TP 锁由引擎闸门判定
 * （activationGate + 共用 firefightPloyTriggerError 的窗口口径）。
 */
export function infernalPact(
  actorId: string,
  mark: string,
  id = `rule:infernalPact:${actorId}:${mark}`,
): Action {
  const spec: ActionSpec = { id, kind: "infernal_pact", actorId, mark };
  return {
    id,
    kind: "infernal_pact",
    actorId,
    cost: { ap: 0 },
    spec,
    canExecute: () => true,
    apply(state) {
      const next = cloneState(state);
      const op = findOperative(next, actorId);
      if (!op) return { aborted: true, reason: `找不到干员 ${actorId}` };
      // 就地替换所有旧 Mark 关键词为新 Mark（保留其余关键词顺序与首个 Mark 的位置）。
      let replaced = false;
      op.keywords = op.keywords.flatMap((keyword) => {
        if (!(MARK_OF_CHAOS_KEYWORDS as readonly string[]).includes(keyword)) return [keyword];
        if (replaced) return [];
        replaced = true;
        return [mark];
      });
      if (!replaced) op.keywords = [...op.keywords, mark];
      const previous = next.infernalPactUsed;
      const updated: Record<string, boolean> = {};
      for (const team of next.teams) updated[team] = previous?.[team] === true;
      updated[op.team] = true;
      next.infernalPactUsed = updated;
      return next;
    },
  };
}
