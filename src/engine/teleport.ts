import { distance } from "../geometry";
import { circleFitsOnBoard } from "./board";
import type { RuleParams } from "./params";
import type { GameState, Operative, Point, TeleportPadFeature } from "./types";

/**
 * Teleport pad 的纯几何与传送计划（Killzone: Tomb World，[TW] p.5）。
 *
 * 规则原文只给了行为，没有给 pad 的精确尺寸/量法；本模块采用确定性口径
 * （同时记入 rules-notes §10.6 / §12）：
 * - pad 用圆形占地 `{ position, radiusIn }` 建模；
 * - 「on the pad」= 基座圆心位于 pad 圆内（圆心距 ≤ pad 半径）；
 * - 「base touching pad」= 基座圆与 pad 圆相交/相切（圆心距 ≤ pad 半径 + baseRadius）；
 * - 传送要求恰好存在两个 pad，且「另一个 pad」= 非当前所在的那个；
 * - 目标 pad 无人时 set up 在其圆心；目标 pad 有人时两者互换位置
 *   （敌方由引擎确定性地 set up 在传送者原来的位置）。
 */

const EPS = 1e-9;
const TOUCH_EPS = 1e-6;

export function findTeleportPad(state: GameState, id: string): TeleportPadFeature | undefined {
  return state.teleportPads.find((p) => p.id === id);
}

/** 干员是否「on」该 teleport pad：基座圆心落在 pad 圆内。 */
export function isOnTeleportPad(
  op: Pick<Operative, "position">,
  pad: TeleportPadFeature,
): boolean {
  return distance(op.position, pad.position) <= pad.radiusIn + EPS;
}

/** 基座是否 touching 该 teleport pad：基座圆与 pad 圆相交或相切。 */
export function baseTouchesTeleportPad(
  op: Pick<Operative, "position" | "baseRadius">,
  pad: TeleportPadFeature,
): boolean {
  return distance(op.position, pad.position) <= pad.radiusIn + op.baseRadius + TOUCH_EPS;
}

/**
 * 「一名干员基座贴住 pad，另一名在这座 pad 上 → 双方视为互在 control range 内」（[TW] p.5）。
 * 这是规则直接赋予的 control range，不要求距离 ≤ 1" 或可见性。
 */
export function teleportPadControlRangeLink(
  state: GameState,
  a: Pick<Operative, "position" | "baseRadius">,
  b: Pick<Operative, "position" | "baseRadius">,
): boolean {
  for (const pad of state.teleportPads) {
    const aOn = isOnTeleportPad(a, pad);
    const bOn = isOnTeleportPad(b, pad);
    if ((baseTouchesTeleportPad(a, pad) && bOn) || (baseTouchesTeleportPad(b, pad) && aOn)) {
      return true;
    }
  }
  return false;
}

/**
 * 同一 teleport pad 同时只能有一名干员在上面（[TW] p.5）。
 * 普通移动/部署落点若在某个 pad 上，该 pad 不能已有另一名已部署存活干员。
 */
export function teleportPadSpaceAvailable(state: GameState, selfId: string, to: Point): boolean {
  const probe = { position: to };
  for (const pad of state.teleportPads) {
    if (!isOnTeleportPad(probe, pad)) continue;
    const occupied = state.operatives.some(
      (o) =>
        o.id !== selfId &&
        o.deployed &&
        o.woundsCurrent > 0 &&
        isOnTeleportPad(o, pad),
    );
    if (occupied) return false;
  }
  return true;
}

export interface TeleportPlanSuccess {
  ok: true;
  fromPadId: string;
  toPadId: string;
  /** 传送者最终 set up 的位置。 */
  actorDestination: Point;
  /** 若目标 pad 上已有干员，则互换：该干员 id 与其最终位置；否则为 null。 */
  swapOperativeId: string | null;
  swapDestination: Point | null;
}

export interface TeleportPlanRejected {
  ok: false;
  reason: string;
}

export type TeleportPlan = TeleportPlanSuccess | TeleportPlanRejected;

/**
 * 计算一次传送的确定性结果，不做动作的其他条件判断
 * （Charge/Fall Back/Reposition 自身的 Heavy、order、起终点 control range 等由 actions.ts 判定）。
 */
export function planTeleport(state: GameState, actorId: string, params: RuleParams): TeleportPlan {
  const op = state.operatives.find((o) => o.id === actorId);
  if (!op) return { ok: false, reason: "找不到干员" };
  if (!op.deployed || op.woundsCurrent <= 0) return { ok: false, reason: "干员未部署或已失能" };
  if (state.tp < params.teleportPad.fromTp) {
    return { ok: false, reason: `第 ${params.teleportPad.fromTp} 个 TP 起才可传送` };
  }
  if (op.teleportedThisActivation) {
    return { ok: false, reason: "本次激活/反制已经传送过" };
  }
  if (state.teleportPads.length !== 2) {
    return { ok: false, reason: "传送需要恰好两个 teleport pad" };
  }

  const onPads = state.teleportPads.filter((p) => isOnTeleportPad(op, p));
  if (onPads.length === 0) return { ok: false, reason: "干员不在 teleport pad 上" };
  if (onPads.length > 1) return { ok: false, reason: "干员同时位于多个 teleport pad" };
  const fromPad = onPads[0]!;
  const toPad = state.teleportPads[state.teleportPads.indexOf(fromPad) === 0 ? 1 : 0]!;

  const liveOnPad = (pad: TeleportPadFeature, exceptId: string): Operative[] =>
    state.operatives.filter(
      (o) =>
        o.id !== exceptId &&
        o.deployed &&
        o.woundsCurrent > 0 &&
        isOnTeleportPad(o, pad),
    );

  if (liveOnPad(fromPad, op.id).length > 0) {
    return { ok: false, reason: "出发 pad 上还有其他干员" };
  }
  const destOccupants = liveOnPad(toPad, op.id);
  if (destOccupants.length > 1) {
    return { ok: false, reason: "目标 pad 上有多名干员" };
  }

  const occupant = destOccupants[0];
  if (occupant) {
    return {
      ok: true,
      fromPadId: fromPad.id,
      toPadId: toPad.id,
      actorDestination: { ...occupant.position },
      swapOperativeId: occupant.id,
      swapDestination: { ...op.position },
    };
  }

  // 目标 pad 无人：set up 在 pad 圆心；仍需满足基座完全在棋盘内且不与其他干员重叠。
  const destination = { ...toPad.position };
  if (!circleFitsOnBoard(destination, op.baseRadius, params)) {
    return { ok: false, reason: "目标 pad 圆心使基座超出棋盘边界" };
  }
  const blocked = state.operatives.some(
    (o) =>
      o.id !== op.id &&
      distance(o.position, destination) < o.baseRadius + op.baseRadius,
  );
  if (blocked) {
    return { ok: false, reason: "目标 pad 落点与其他干员基座重叠" };
  }
  return {
    ok: true,
    fromPadId: fromPad.id,
    toPadId: toPad.id,
    actorDestination: destination,
    swapOperativeId: null,
    swapDestination: null,
  };
}

/**
 * 返回应用传送结果后的新状态（不修改原状态；供 canExecute 预览与 apply 共用）。
 * - 传送者移动到 actorDestination 并置 teleportedThisActivation = true；
 * - 若发生互换，被换走的干员被 set up 到原 pad，按 [TW] p.7 / [UL] p.4「set up 结束 on guard」清 onGuard。
 * 传送本身不掷骰，不改 RNG。
 */
export function withTeleportApplied(state: GameState, actorId: string, plan: TeleportPlanSuccess): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => {
      if (o.id === actorId) {
        return { ...o, position: { ...plan.actorDestination }, teleportedThisActivation: true };
      }
      if (plan.swapOperativeId !== null && o.id === plan.swapOperativeId) {
        return {
          ...o,
          position: { ...(plan.swapDestination ?? o.position) },
          onGuard: false,
        };
      }
      return o;
    }),
  };
}
