import { stateHash } from "./canonical";
import type { Action, Context, GameState, Operative, ReplayStep } from "./types";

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

export function aplRemaining(op: Operative): number {
  return Math.max(0, op.aplBase - op.aplSpent);
}

/** 基座互不重叠：任何两枚模型的圆心距必须不小于半径之和。 */
export function overlapsAt(state: GameState, selfId: string, position: { x: number; y: number }, radius: number): boolean {
  return state.operatives.some((o) => {
    if (o.id === selfId) return false;
    return Math.hypot(o.position.x - position.x, o.position.y - position.y) < o.baseRadius + radius;
  });
}

/** 枚举合法动作。AI 只能从这个清单里挑，这是「AI 造不出非法状态」的唯一保证。 */
export function legalActions(candidates: Action[], state: GameState, ctx: Context): Action[] {
  return candidates.filter((a) => a.canExecute(state, ctx));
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

export function commit(state: GameState, action: Action, ctx: Context): Committed | Rejected {
  const before = stateHash(state);

  if (!action.canExecute(state, ctx)) {
    return { ok: false, reason: "illegal", detail: `动作 ${action.id} 在当前状态下不合法`, hash: before };
  }

  const result = action.apply(state, ctx);
  if ("aborted" in result) {
    // 关键：这里返回的是原 state，不是 result。回滚就是「什么都不做」。
    return { ok: false, reason: "aborted", detail: result.reason, hash: before };
  }

  const next = payCost(result, action, state);
  const rngDraws = next.rng.drawn - state.rng.drawn;

  const step: ReplayStep = {
    seq: 0, // 由 replay.ts 追加时填写
    phase: state.phase,
    actorId: action.actorId,
    actionId: action.id,
    actionKind: action.kind,
    cost: { ...action.cost },
    rngDraws,
  };

  return { ok: true, state: next, step, hash: stateHash(next) };
}

/**
 * 成本在 apply 之后才扣，且扣在 apply 的结果上。
 * 顺序反了就会出现「移动失败但 AP 已扣」——那是 v4 §3.1 明确禁止的写法。
 */
function payCost(next: GameState, action: Action, before: GameState): GameState {
  const out = next;
  const actor = findOperative(out, action.actorId);

  if (actor && action.cost.ap > 0) {
    actor.aplSpent += action.cost.ap;
    actor.actionsUsed.add(action.kind);
  }

  if (action.cost.cp && action.cost.cp > 0) {
    const team = actor?.team;
    if (!team) throw new Error(`动作 ${action.id} 要扣 CP，但找不到行动者 ${action.actorId} 的阵营`);
    const have = before.cp[team] ?? 0;
    out.cp = { ...out.cp, [team]: have - action.cost.cp };
    out.cpLedger = [
      ...out.cpLedger,
      { tp: before.tp, team, delta: -action.cost.cp, reason: action.cpReason ?? "mission_action" },
    ];
  }

  return out;
}
