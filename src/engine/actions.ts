import { circleFitsInZone, distance } from "../geometry";
import {
  cloneState,
  enemiesInControlRange,
  findOperative,
  hasReadyOperative,
  inControlRange,
  inCover,
  isVisible,
  otherTeam,
  overlapsAt,
} from "./engine";
import type { RuleParams } from "./params";
import { preRoll, resolve } from "./rng";
import type { Action, Context, CpReason, GameState, Operative, Point } from "./types";

/**
 * 第 3 版的动作集合。AP 费用与约束全部来自 rules-notes.md，出处标在各函数上。
 *
 * 引擎只负责「扣成本、判合法」；**具体限制写在各动作的 canExecute 里**，
 * 阶段差异与规则差异都收敛到这一处，AI 与人类走完全相同的入口。
 */

/** 生效的 Move：Injured 时减 2"。[LR] p.2 */
export function effectiveMoveIn(op: Operative, params: RuleParams): number {
  const injured = op.woundsCurrent < op.woundsMax / 2;
  return Math.max(0, op.moveIn - (injured ? params.injured.movePenaltyIn : 0));
}

/**
 * 阶段、ready、order、APL 上限、同一动作限次——全部由 engine.activationGate 集中判定。
 * 这里只取干员本身；动作的 canExecute 只写**该动作特有的规则条件**。
 */
function activeOp(state: GameState, actorId: string): Operative | null {
  return findOperative(state, actorId) ?? null;
}

/** 落点合法：不与任何基座重叠。 */
function placeable(state: GameState, op: Operative, to: Point): boolean {
  return !overlapsAt(state, op.id, to, op.baseRadius);
}

/** Reposition，1AP。[LR] p.1 */
export function reposition(actorId: string, to: Point, params: RuleParams, id = `reposition:${actorId}`): Action {
  const ap = params.apCost.reposition;
  return {
    id,
    kind: "reposition",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (op.actionsUsed.has("charge") || op.actionsUsed.has("fall_back")) return false;
      if (distance(op.position, to) > effectiveMoveIn(op, params)) return false;
      if (!placeable(state, op, to)) return false;
      // 不能从敌方 control range 内开始，也不能停进去
      const here = enemiesInControlRange(state, op, params.controlRangeIn);
      if (here.length > 0) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/** Dash，1AP，最多 3"。[LR] p.1 */
export function dash(actorId: string, to: Point, params: RuleParams, id = `dash:${actorId}`): Action {
  const ap = params.apCost.dash;
  return {
    id,
    kind: "dash",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (op.actionsUsed.has("charge")) return false;
      if (distance(op.position, to) > Math.min(effectiveMoveIn(op, params), params.dashCapIn)) return false;
      if (!placeable(state, op, to)) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/** Fall Back，2AP：可以进敌方 control range，但不能停在那里。[LR] p.1 */
export function fallBack(actorId: string, to: Point, params: RuleParams, id = `fallBack:${actorId}`): Action {
  const ap = params.apCost.fallBack;
  return {
    id,
    kind: "fall_back",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      if (op.actionsUsed.has("reposition") || op.actionsUsed.has("charge")) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length === 0) return false;
      if (distance(op.position, to) > effectiveMoveIn(op, params)) return false;
      if (!placeable(state, op, to)) return false;
      const moved = { ...op, position: to };
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => !inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn));
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/** Charge，1AP：Move + 2"，且必须停进敌方 control range。Conceal 时不能做。[LR] p.1 */
export function charge(actorId: string, to: Point, params: RuleParams, id = `charge:${actorId}`): Action {
  const ap = params.apCost.charge;
  return {
    id,
    kind: "charge",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op || op.order === "conceal") return false;
      if (op.actionsUsed.has("reposition") || op.actionsUsed.has("dash") || op.actionsUsed.has("fall_back")) return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      if (distance(op.position, to) > effectiveMoveIn(op, params) + params.chargeBonusIn) return false;
      if (!placeable(state, op, to)) return false;
      const moved = { ...op, position: to };
      // 必须停进至少一枚敌方的 control range 内
      return state.operatives.some(
        (o) => o.team !== op.team && inControlRange({ ...state, operatives: [moved, o] }, moved, o, params.controlRangeIn),
      );
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/**
 * Shoot，1AP。合法目标定义见 [LR] p.2：
 * Engage → 可见即可；Conceal → 可见且不在掩体；且目标周围不能有攻击方的友军在其 control range 内。
 * 结算序列（6 步）属于 M3，这里只把「能不能射」判对。
 */
export function shoot(actorId: string, targetId: string, params: RuleParams, id = `shoot:${actorId}`): Action {
  const ap = params.apCost.shoot;
  return {
    id,
    kind: "shoot",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op || op.order === "conceal") return false;
      if (enemiesInControlRange(state, op, params.controlRangeIn).length > 0) return false;
      const target = findOperative(state, targetId);
      if (!target || target.team === op.team) return false;
      if (!isVisible(state, op, target)) return false;
      if (target.order === "conceal" && inCover(state, op, target, params)) return false;
      // 攻击方不能有友军落在目标的 control range 内
      return !state.operatives.some(
        (f) => f.team === op.team && f.id !== op.id && inControlRange(state, f, target, params.controlRangeIn),
      );
    },
    apply(state) {
      return cloneState(state); // 结算序列在 M3 落地
    },
  };
}

/** Fight，1AP：必须有敌方在其 control range 内。[LR] p.1 */
export function fight(actorId: string, targetId: string, params: RuleParams, id = `fight:${actorId}`): Action {
  const ap = params.apCost.fight;
  return {
    id,
    kind: "fight",
    actorId,
    cost: { ap },
    canExecute(state) {
      const op = activeOp(state, actorId);
      if (!op) return false;
      const target = findOperative(state, targetId);
      if (!target || target.team === op.team) return false;
      return inControlRange(state, op, target, params.controlRangeIn);
    },
    apply(state) {
      return cloneState(state); // 双方交替结算在 M3 落地
    },
  };
}

/** 花 CP（ploy / Command Re-roll）。[LR] p.1：ploy 一律 1CP，除 Command Re-roll 外每 TP 每种限一次 */
export function spendCp(
  actorId: string,
  params: RuleParams,
  cpCost = params.ployCostCp,
  diceCount = 1,
  reason: "command_re_roll" | "firefight_ploy" | "strategic_gambit" | "mission_action" = "firefight_ploy",
  id = `spendCp:${actorId}`,
): Action {
  return {
    id,
    kind: "spend_cp",
    actorId,
    cost: { ap: 0, cp: cpCost },
    cpReason: reason,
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

/** 结束本次激活。[LR] p.1：干员变 expended；全部 expended 则 TP 结束。 */
export function endActivation(actorId: string, id = `endAct:${actorId}`): Action {
  return {
    id,
    kind: "end_activation",
    actorId,
    cost: { ap: 0 },
    canExecute: () => true,
    apply(state, ctx) {
      const next = cloneState(state);
      const op = findOperative(next, actorId)!;
      op.activationState = "expended";
      op.activationStarted = false;
      next.activeOperativeId = null;

      const actingTeam = op.team;
      const other = otherTeam(next, actingTeam);
      if (other && hasReadyOperative(next, other)) {
        // 交替激活：轮到对方
        next.activeTeam = other;
      } else if (hasReadyOperative(next, actingTeam)) {
        // 对方已无 ready，己方继续激活剩余（Counteract 尚未建模）
        next.activeTeam = actingTeam;
      } else {
        endTurningPoint(next, ctx);
      }
      return next;
    },
  };
}

/**
 * 开始激活并选定 order。[LR] p.1「Whenever an operative activates, first select its order」
 * 这一步同时重置本次激活的 AP 台账——APL 是「本次激活」的上限，不是全局余额。
 */
export function setOrder(actorId: string, order: "engage" | "conceal", id = `order:${actorId}`): Action {
  return {
    id,
    kind: "activate",
    actorId,
    cost: { ap: 0 },
    canExecute: () => true,
    apply(state) {
      const next = cloneState(state);
      const op = findOperative(next, actorId)!;
      op.order = order;
      op.activationStarted = true;
      op.aplSpent = 0;
      op.actionsUsed = new Set();
      next.activeOperativeId = op.id;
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
  return {
    id,
    kind: "deploy",
    actorId,
    cost: { ap: 0 },
    canExecute(state, ctx) {
      const op = findOperative(state, actorId);
      if (state.phase !== "deploy" || !op) return false;
      const zone = state.dropZones[op.team];
      if (!zone) return false;
      if (!placeable(state, op, to)) return false;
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
        enterFirstTurningPoint(next);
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

function addCp(state: GameState, team: string, delta: number, reason: CpReason): void {
  state.cp = { ...state.cp, [team]: (state.cp[team] ?? 0) + delta };
  state.cpLedger = [...state.cpLedger, { tp: state.tp, team, delta, reason }];
}

function emptyTeamRecord<T>(teams: string[], value: () => T): Record<string, T> {
  return Object.fromEntries(teams.map((t) => [t, value()]));
}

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

function enterFirstTurningPoint(state: GameState): void {
  state.phase = "turning_point";
  state.tp = 1;
  state.subPhase = "strategy";
  state.strategyStep = "roll";
  state.activeTeam = null;
  state.activeOperativeId = null;
  state.initiativeDecider = null;
  state.gambitPassed = emptyTeamRecord(state.teams, () => false);
  state.gambitsUsed = emptyTeamRecord(state.teams, () => []);
}

/** TP 结束：第 4 TP 结束进入 game_end，否则进入下一 TP 的 Strategy phase。
 *  NOTE: 任务包 VP 结算待任务包数据（本地 PDF 只有地形规则）后接入；此处只做流程迁移。 */
function endTurningPoint(state: GameState, ctx: Context): void {
  if (state.tp >= ctx.params.turningPoints) {
    state.phase = "game_end";
    state.subPhase = null;
    state.strategyStep = null;
    state.activeTeam = null;
    state.activeOperativeId = null;
    state.initiativeDecider = null;
    return;
  }
  state.tp += 1;
  state.phase = "turning_point";
  state.subPhase = "strategy";
  state.strategyStep = "roll";
  state.activeTeam = null;
  state.activeOperativeId = null;
  state.initiativeDecider = null;
  state.gambitPassed = emptyTeamRecord(state.teams, () => false);
  state.gambitsUsed = emptyTeamRecord(state.teams, () => []);
}

/** setup → deploy：随机决定部署 initiative，由其在任务地图上选部署区（区数据已在 state.dropZones）。 */
export function startDeployment(id = "flow:startDeployment"): Action {
  return {
    id,
    kind: "start_deployment",
    actorId: "system",
    cost: { ap: 0 },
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
      return next;
    },
  };
}

/**
 * 每个 Strategy phase 双方各掷 1D6：点数高者决定谁有 initiative；
 * 平局则由当前没有 initiative 的一方决定。[LR] p.1
 */
export function rollInitiative(id = "flow:rollInitiative"): Action {
  return {
    id,
    kind: "roll_initiative",
    actorId: "system",
    cost: { ap: 0 },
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
  return {
    id,
    kind: "choose_initiative",
    actorId: teamId,
    cost: { ap: 0 },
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
      for (const op of next.operatives) {
        if (!op.deployed) continue;
        op.activationState = "ready";
        op.activationStarted = false;
        op.aplSpent = 0;
        op.actionsUsed = new Set();
        op.counteractedThisTp = false;
      }
      next.activeOperativeId = null;
      next.gambitPassed = emptyTeamRecord(next.teams, () => false);
      next.gambitsUsed = emptyTeamRecord(next.teams, () => []);
      return next;
    },
  };
}

/**
 * Strategy phase 的 gambit 轮次：从 initiative 方开始轮流用 STRATEGIC GAMBIT 或 pass，
 * 直到双方连续 pass。连续两次 pass 后进入 Firefight phase，由 initiative 方先激活。
 */
export function passGambit(teamId: string, id = `flow:passGambit:${teamId}`): Action {
  return {
    id,
    kind: "pass_gambit",
    actorId: teamId,
    cost: { ap: 0 },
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

/** 使用一个 STRATEGIC GAMBIT（strategy ploy）：1CP，每个 ploy 每 TP 每方限一次。 */
export function strategicGambit(
  teamId: string,
  ployId: string,
  params: RuleParams,
  id = `flow:gambit:${teamId}:${ployId}`,
): Action {
  return {
    id,
    kind: "strategic_gambit",
    actorId: teamId,
    cpReason: "strategic_gambit",
    cost: { ap: 0, cp: params.ployCostCp },
    canExecute(state) {
      if (state.activeTeam !== teamId) return false;
      if ((state.gambitsUsed[teamId] ?? []).includes(ployId)) return false;
      return (state.cp[teamId] ?? 0) >= params.ployCostCp;
    },
    apply(state) {
      const next = cloneState(state);
      next.gambitsUsed = {
        ...next.gambitsUsed,
        [teamId]: [...(next.gambitsUsed[teamId] ?? []), ployId],
      };
      next.gambitPassed = { ...next.gambitPassed, [teamId]: false };
      next.activeTeam = otherTeam(next, teamId);
      return next;
    },
  };
}
