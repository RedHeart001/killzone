import { describe, expect, it } from "vitest";
import {
  counteract,
  dash,
  endActivation,
  reposition,
  setOrder,
  skipCounteract,
} from "../src/engine/actions";
import { cloneState, commit, findOperative, hasEligibleCounteract, isCounteractWindow } from "../src/engine/engine";
import type { Action, ActionKind, GameState, Operative } from "../src/engine/types";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

function mustCommit(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

function readyOps(state: GameState): Operative[] {
  return state.operatives.map((o) => ({
    ...o,
    deployed: true,
    order: "engage" as const,
    activationState: "ready" as const,
    activationStarted: false,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    counteractedThisTp: false,
    counteractAnyOrder: false,
  }));
}

/** beta 回合，alpha 全员已 expended 且 a1/a2 order=Engage：制造 counteract 窗口的前提。 */
function alphaSpent(over: Partial<GameState> = {}): GameState {
  const base = makeDeployedState({ activeTeam: "beta", activeOperativeId: null });
  const ops = readyOps(base).map((o) =>
    o.team === "alpha" ? { ...o, activationState: "expended" as const } : o,
  );
  return { ...base, operatives: ops, ...over };
}

/** 直接构造一个处于 alpha counteract 窗口的状态（beta 仍有 ready）。 */
function windowState(over: Partial<GameState> = {}, opsOver: (o: Operative) => Operative = (o) => o): GameState {
  const base = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null });
  const ops = readyOps(base).map((o) =>
    opsOver(o.team === "alpha" ? { ...o, activationState: "expended" as const } : o),
  );
  return { ...base, operatives: ops, ...over };
}

describe("Counteract：窗口、条件与免费 1AP 动作", () => {
  it("beta 激活结束后 alpha 全员 expended → 进入 alpha 的 counteract 窗口", () => {
    let s = alphaSpent();
    s = mustCommit(s, setOrder("b1", "engage"));
    s = mustCommit(s, endActivation("b1"));
    expect(s.activeTeam).toBe("alpha");
    expect(isCounteractWindow(s, "alpha")).toBe(true);
    expect(s.activeOperativeId).toBeNull();
    expect(s.counteracting).toBe(false);

    // 窗口里不能按普通激活选 order 或直接做动作
    expect(commit(s, setOrder("a1", "engage"), ctx).ok).toBe(false);
    expect(commit(s, reposition("a1", { x: 5.5, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });

  it("counteract → 免费 1AP 动作（不扣 AP、不记激活动作台账）→ 自动结束并轮到 beta", () => {
    let s = alphaSpent();
    s = mustCommit(s, setOrder("b1", "engage"));
    s = mustCommit(s, endActivation("b1"));

    s = mustCommit(s, counteract("a1"));
    expect(s.activeOperativeId).toBe("a1");
    expect(s.counteracting).toBe(true);
    expect(s.activeTeam).toBe("alpha");
    expect(findOperative(s, "a1")!.activationState).toBe("expended");
    expect(findOperative(s, "a1")!.counteractedThisTp).toBe(false);

    // 反制中不能选 order / 结束激活
    expect(commit(s, setOrder("a2", "engage"), ctx).ok).toBe(false);
    expect(commit(s, endActivation("a1"), ctx).ok).toBe(false);

    s = mustCommit(s, reposition("a1", { x: 5.5, y: 2 }, PARAMS)); // 移动 1.5"
    const a1 = findOperative(s, "a1")!;
    expect(a1.position).toEqual({ x: 5.5, y: 2 });
    expect(a1.aplSpent).toBe(0);
    expect(a1.actionsUsed.size).toBe(0);
    expect(a1.counteractedThisTp).toBe(true);
    expect(a1.activationState).toBe("expended");
    expect(s.counteracting).toBe(false);
    expect(s.activeOperativeId).toBeNull();
    expect(s.activeTeam).toBe("beta");

    // beta 用掉最后一名 ready 干员后，所有干员都 expended → TP 结束
    s = mustCommit(s, setOrder("b2", "engage"));
    s = mustCommit(s, endActivation("b2"));
    expect(s.tp).toBe(2);
    expect(s.subPhase).toBe("strategy");
  });

  it("反制移动上限 2″：Reposition 2.5″ 被拒，Dash 同样受 2″ 限制", () => {
    let s = windowState();
    s = mustCommit(s, counteract("a1"));
    expect(commit(s, reposition("a1", { x: 6.5, y: 2 }, PARAMS), ctx).ok).toBe(false); // 2.5" > 2"
    expect(commit(s, dash("a1", { x: 6.5, y: 2 }, PARAMS), ctx).ok).toBe(false); // 2.5" > 2"
    const still = s;
    expect(findOperative(still, "a1")!.counteractedThisTp).toBe(false);
    s = mustCommit(s, dash("a1", { x: 5.5, y: 2 }, PARAMS)); // 1.5" ≤ 2"
    expect(findOperative(s, "a1")!.position).toEqual({ x: 5.5, y: 2 });
    expect(s.activeTeam).toBe("beta");
  });

  it("反制只能做 1AP 动作，且不能做 Guard（[UL] p.3）", () => {
    const twoAp: Action = {
      id: "probe:2ap",
      kind: "unique",
      actorId: "a1",
      cost: { ap: 2 },
      canExecute: () => true,
      apply: (st) => cloneState(st),
    };
    const guard: Action = {
      id: "probe:guard",
      kind: "guard",
      actorId: "a1",
      cost: { ap: 1 },
      canExecute: () => true,
      apply: (st) => cloneState(st),
    };
    const oneAp: Action = {
      id: "probe:1ap",
      kind: "unique",
      actorId: "a1",
      cost: { ap: 1 },
      canExecute: () => true,
      apply: (st) => cloneState(st),
    };

    let s = windowState();
    s = mustCommit(s, counteract("a1"));
    expect(commit(s, twoAp, ctx).ok).toBe(false);
    expect(commit(s, guard, ctx).ok).toBe(false);

    let s2 = windowState();
    s2 = mustCommit(s2, counteract("a1"));
    s2 = mustCommit(s2, oneAp);
    expect(s2.activeTeam).toBe("beta");
    expect(findOperative(s2, "a1")!.aplSpent).toBe(0);
    expect(findOperative(s2, "a1")!.actionsUsed.size).toBe(0);
    expect(findOperative(s2, "a1")!.counteractedThisTp).toBe(true);
  });

  it("反制不受本次激活已用动作或 APL 用尽限制（动作免费）", () => {
    let s = windowState({}, (o) =>
      o.id === "a1"
        ? {
            ...o,
            order: "engage" as const,
            activationState: "expended" as const,
            activationStarted: false,
            aplSpent: 3,
            actionsUsed: new Set<ActionKind>(["reposition"]),
          }
        : o,
    );
    s = mustCommit(s, counteract("a1"));
    s = mustCommit(s, reposition("a1", { x: 5, y: 2 }, PARAMS)); // 移动 1"
    const a1 = findOperative(s, "a1")!;
    expect(a1.position).toEqual({ x: 5, y: 2 });
    expect(a1.aplSpent).toBe(3); // 反制不扣 AP
    expect(a1.actionsUsed).toEqual(new Set<ActionKind>(["reposition"]));
    expect(a1.counteractedThisTp).toBe(true);
  });

  it("Conceal order 不能 counteract；Astartes 例外（counteractAnyOrder）可以", () => {
    // 仅 a1 符合条件（order conceal，无例外）→ 不进入窗口
    let noWindow = alphaSpent();
    noWindow = {
      ...noWindow,
      operatives: noWindow.operatives.map((o) =>
        o.team === "alpha"
          ? { ...o, order: "conceal" as const, counteractedThisTp: true }
          : o,
      ),
    };
    expect(hasEligibleCounteract(noWindow, "alpha")).toBe(false);
    let s = mustCommit(noWindow, setOrder("b1", "engage"));
    s = mustCommit(s, endActivation("b1"));
    expect(s.activeTeam).toBe("beta"); // 无可用反制者，beta 继续
    expect(isCounteractWindow(s, "alpha")).toBe(false);

    // a1 Conceal 但拥有 counteractAnyOrder（如 Legionaries Astartes）→ 可反制
    let astartes = windowState({}, (o) =>
      o.id === "a1" ? { ...o, order: "conceal" as const, counteractAnyOrder: true } : o,
    );
    astartes = {
      ...astartes,
      operatives: astartes.operatives.map((o) =>
        o.team === "alpha" && o.id !== "a1" ? { ...o, order: "conceal" as const } : o,
      ),
    };
    expect(isCounteractWindow(astartes, "alpha")).toBe(true);
    expect(commit(astartes, counteract("a1"), ctx).ok).toBe(true);

    // 普通 Conceal 干员在窗口里仍被拒绝
    let concealed = windowState({}, (o) =>
      o.team === "alpha" && o.id === "a1" ? { ...o, order: "conceal" as const } : o,
    );
    expect(commit(concealed, counteract("a1"), ctx).ok).toBe(false);
    expect(commit(concealed, counteract("a2"), ctx).ok).toBe(true);
  });

  it("每人每 TP 只能反制一次", () => {
    const state = windowState({}, (o) =>
      o.team === "alpha" && o.id === "a1" ? { ...o, counteractedThisTp: true } : o,
    );
    expect(commit(state, counteract("a1"), ctx).ok).toBe(false);
    expect(commit(state, counteract("a2"), ctx).ok).toBe(true);
  });

  it("skipCounteract 放弃窗口；尚未做动作的反制可以取消且不消耗次数", () => {
    let s = windowState();
    const skipped = mustCommit(s, skipCounteract("alpha"));
    expect(skipped.activeTeam).toBe("beta");
    expect(skipped.activeOperativeId).toBeNull();
    expect(commit(s, skipCounteract("beta"), ctx).ok).toBe(false); // 不是 beta 的窗口

    // 开始反制后取消
    s = mustCommit(s, counteract("a1"));
    expect(s.activeOperativeId).toBe("a1");
    const cancelled = mustCommit(s, skipCounteract("alpha"));
    expect(cancelled.counteracting).toBe(false);
    expect(cancelled.activeOperativeId).toBeNull();
    expect(cancelled.activeTeam).toBe("beta");
    expect(findOperative(cancelled, "a1")!.counteractedThisTp).toBe(false);
    expect(findOperative(cancelled, "a1")!.activationState).toBe("expended");
  });

  it("非 counteract 窗口不能反制（如对方仍有 ready 时轮到自己）", () => {
    const base = makeDeployedState();
    const ops = readyOps(base).map((o) =>
      o.team === "alpha" ? { ...o, activationState: "expended" as const } : o,
    );
    const state = { ...base, activeTeam: "beta", activeOperativeId: null, operatives: ops };
    expect(isCounteractWindow(state, "alpha")).toBe(false);
    expect(commit(state, counteract("a1"), ctx).ok).toBe(false);
    expect(commit(state, skipCounteract("alpha"), ctx).ok).toBe(false);
  });
});
