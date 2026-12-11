import { baseGap, circleFitsInZone, distance } from "../geometry";
import { aplRemaining, cloneState, findOperative, overlapsAt } from "./engine";
import { preRoll } from "./rng";
import type { Action, Point } from "./types";

/**
 * 引擎侧的**结构性**动作：它们的形状属于机器，数值属于规则。
 *
 * 所以 apCost / cpCost 一律由调用方从 RuleParams 传入，本文件不写死任何
 * 「移动花 1 AP」之类的取值——那是 M0 从第 3 版 PDF 里抄出来的东西。
 * 结算类动作（shoot / charge）依赖射击序列规则，M0 之前不实现。
 */

function isReady(state: Parameters<Action["canExecute"]>[0], id: string): boolean {
  const op = findOperative(state, id);
  return !!op && op.activationState === "ready";
}

/** 部署：只在 deploy 阶段合法，落点必须整枚基座进得了部署区且不与他人重叠。 */
export function deploy(actorId: string, to: Point, zone: Point[], id = `deploy:${actorId}`): Action {
  return {
    id,
    kind: "deploy",
    actorId,
    cost: { ap: 0 },
    canExecute(state, ctx) {
      const op = findOperative(state, actorId);
      if (state.phase !== "deploy" || !op) return false;
      if (!circleFitsInZone({ position: to, baseRadius: op.baseRadius }, zone, ctx.params.deployEdgeBufferIn)) return false;
      return !overlapsAt(state, actorId, to, op.baseRadius);
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/**
 * 移动：距离上限、交战锁、基座不重叠三条都从参数取。
 * 「终点必须离开交战距离」这类约束在规则里可能带例外（如某些干员可贴脸），
 * 例外将来通过给这个动作加前置条件表达，不改引擎。
 */
export function move(actorId: string, to: Point, apCost: number, id = `move:${actorId}`): Action {
  return {
    id,
    kind: "move",
    actorId,
    cost: { ap: apCost },
    canExecute(state, ctx) {
      const op = findOperative(state, actorId);
      if (state.phase !== "turning_point" || !op) return false;
      if (!isReady(state, actorId)) return false;
      if (aplRemaining(op) < apCost) return false;
      if (distance(op.position, to) > ctx.params.moveCapIn) return false;
      if (overlapsAt(state, actorId, to, op.baseRadius)) return false;
      return state.operatives
        .filter((o) => o.team !== op.team)
        .every((o) => baseGap({ position: to, baseRadius: op.baseRadius }, o) >= ctx.params.engagementLockIn);
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.position = to;
      return next;
    },
  };
}

/**
 * 花 CP 并掷一批骰子（重掷、战略诡计都要靠它，具体语义由规则层给定）。
 * 它同时是引擎记录 rngDraws 与 cpLedger 的通路。
 */
export function spendCp(actorId: string, cpCost: number, diceCount = 1, reason: "reroll" | "stratagem" | "mission_action" = "mission_action", id = `spendCp:${actorId}`): Action {
  return {
    id,
    kind: "spend_cp",
    actorId,
    cost: { ap: 0, cp: cpCost },
    cpReason: reason,
    canExecute(state) {
      const op = findOperative(state, actorId);
      if (!op) return false;
      return (state.cp[op.team] ?? 0) >= cpCost;
    },
    apply(state) {
      const next = cloneState(state);
      const { next: advanced } = preRoll(next.rng, diceCount);
      next.rng = advanced;
      return next;
    },
  };
}

/** 结束本次激活：把 ready 置为 expended，APL 余额随之作废。 */
export function endActivation(actorId: string, id = `endAct:${actorId}`): Action {
  return {
    id,
    kind: "end_activation",
    actorId,
    cost: { ap: 0 },
    canExecute(state) {
      return state.phase === "turning_point" && isReady(state, actorId);
    },
    apply(state) {
      const next = cloneState(state);
      findOperative(next, actorId)!.activationState = "expended";
      return next;
    },
  };
}
