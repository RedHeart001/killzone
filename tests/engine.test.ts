import { describe, expect, it } from "vitest";
import {
  charge,
  dash,
  deploy,
  endActivation,
  fallBack,
  fight,
  reposition,
  setOrder,
  shoot,
  spendCp,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit as commitRaw, cloneState, enemiesInControlRange, findOperative, inControlRange, inCover, legalActions } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import type { Action, ActionKind, GameState } from "../src/engine/types";
import { ctx, makeDeployedState, makeState, PARAMS, terrain } from "./fixtures";

describe("阶段差异只体现在 canExecute", () => {
  it("deploy 阶段：只有部署合法", () => {
    const state = makeState();
    const list = legalActions(
      [deploy("a1", { x: 4, y: 2 }), reposition("a1", { x: 9, y: 2 }, PARAMS)],
      state,
      ctx,
    );
    expect(list.map((a) => a.kind)).toEqual(["deploy"]);
  });

  it("turning_point 阶段：部署不再合法", () => {
    const state = makeDeployedState();
    const list = legalActions(
      [deploy("a1", { x: 4, y: 2 }), reposition("a1", { x: 9, y: 2 }, PARAMS)],
      state,
      ctx,
    );
    expect(list.map((a) => a.kind)).toEqual(["reposition"]);
  });
});

describe("部署（drop zone 3″、部署即 Conceal）", () => {
  it("落点完全在 drop zone 内 → 成功，并自动获得 Conceal order", () => {
    const state = makeState();
    const r = commit(state, deploy("a1", { x: 4, y: 2 }), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual({ x: 4, y: 2 });
    expect(a1.order).toBe("conceal");
    expect(a1.deployed).toBe(true);
  });

  it("基座溢出 drop zone 边界 → 拒绝", () => {
    const state = makeState();
    expect(commit(state, deploy("a1", { x: 4, y: 0.5 }), ctx).ok).toBe(false);
  });

  it("落在 zone 外 → 拒绝", () => {
    const state = makeState();
    expect(commit(state, deploy("a1", { x: 4, y: 10 }), ctx).ok).toBe(false);
  });

  it("双方各自的 drop zone 在对边，且只能在轮到自己时部署", () => {
    const state = makeState();
    expect(commit(state, deploy("b1", { x: 20, y: 21 }), ctx).ok).toBe(false); // 还没轮到 beta
    const betaTurn = { ...state, activeTeam: "beta" };
    expect(commit(betaTurn, deploy("b1", { x: 20, y: 21 }), ctx).ok).toBe(true);
    expect(commit(betaTurn, deploy("b1", { x: 20, y: 2 }), ctx).ok).toBe(false);
  });

  it("压到已部署的友军基座 → 拒绝", () => {
    let state = makeState();
    const first = commit(state, deploy("a1", { x: 4, y: 2 }), ctx);
    if (!first.ok) throw new Error("前置部署应合法");
    state = { ...first.state, activeTeam: "alpha" };
    expect(commit(state, deploy("a2", { x: 5, y: 2 }), ctx).ok).toBe(false);
  });
});

describe("Reposition：1AP、上限是干员的 Move", () => {
  it("Move 6″ 以内合法，扣 1 AP", () => {
    const state = makeDeployedState();
    const r = commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")!.aplSpent).toBe(PARAMS.apCost.reposition);
  });

  it("超过 Move → 非法", () => {
    const state = makeDeployedState();
    expect(commit(state, reposition("a1", { x: 11, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });

  it("Injured（伤口不足一半）时 Move 减 2″", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a1" ? { ...o, woundsCurrent: 6 } : o,
      ),
    });
    // 生效 Move = 6 - 2 = 4；走 5" 应被拒
    expect(commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(state, reposition("a1", { x: 8, y: 2 }, PARAMS), ctx).ok).toBe(true);
  });
});

describe("同一动作一次激活只能做一次（Lite Rules p.1）", () => {
  it("第二次 Reposition 被拒，即使 APL 还没用完", () => {
    let state = makeDeployedState();
    const first = commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx);
    if (!first.ok) throw new Error("第一次应合法");
    state = first.state;
    expect(findOperative(state, "a1")!.aplSpent).toBe(1); // APL 3，还剩 2
    const second = commit(state, reposition("a1", { x: 14, y: 2 }, PARAMS), ctx);
    expect(second.ok).toBe(false);
  });

  it("阵营规则给了例外就能重复（Astartes 允许两次 Shoot，[LG] p.6）", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a1" ? { ...o, repeatExceptions: new Set<ActionKind>(["shoot"]) } : o,
      ),
    });
    const a = commit(state, shoot("a1", "b1", PARAMS), ctx);
    if (!a.ok) throw new Error(`首次射击应合法：${a.reason}`);
    const b = commit(a.state, shoot("a1", "b1", PARAMS), ctx);
    expect(b.ok).toBe(true);
  });
});

describe("APL 是本次激活的 AP 上限（Update Log p.8）", () => {
  const repeatable = (n: number): Action => ({
    id: `probe:${n}`,
    kind: "unique",
    actorId: "a1",
    cost: { ap: 1 },
    canExecute: () => true,
    apply: (s) => cloneState(s),
  });

  it("APL 3 花满后第 4 个动作被拒，且状态哈希不变", () => {
    let state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a1" ? { ...o, repeatExceptions: new Set<ActionKind>(["unique"]) } : o,
      ),
    });
    for (let i = 0; i < 3; i++) {
      const r = commit(state, repeatable(i), ctx);
      if (!r.ok) throw new Error(`第 ${i + 1} 次应合法`);
      state = r.state;
    }
    expect(findOperative(state, "a1")!.aplSpent).toBe(3);
    const before = stateHash(state);
    const fourth = commit(state, repeatable(3), ctx);
    expect(fourth.ok).toBe(false);
    expect(fourth.hash).toBe(before);
  });
});

describe("Dash / Fall Back / Charge 的互斥与边界", () => {
  it("Dash 最多 3″，即使 Move 是 6″", () => {
    const state = makeDeployedState();
    expect(commit(state, dash("a1", { x: 7, y: 2 }, PARAMS), ctx).ok).toBe(true);
    expect(commit(state, dash("a1", { x: 8, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });

  it("已在敌方 control range 内 → 不能 Reposition，只能 Fall Back", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => (o.id === "b1" ? { ...o, position: { x: 6, y: 2 } } : o)),
    });
    expect(enemiesInControlRange(state, findOperative(state, "a1")!, PARAMS.controlRangeIn).map((o) => o.id)).toEqual(["b1"]);
    expect(commit(state, reposition("a1", { x: 4, y: 6 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(state, fallBack("a1", { x: 10, y: 2 }, PARAMS), ctx).ok).toBe(true);
  });

  it("Fall Back 不能结束在敌方 control range 里", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => (o.id === "b1" ? { ...o, position: { x: 6, y: 2 } } : o)),
    });
    expect(commit(state, fallBack("a1", { x: 6, y: 4 }, PARAMS), ctx).ok).toBe(false);
  });

  it("Fall Back 需要场上有敌方在其 control range 内", () => {
    const state = makeDeployedState();
    expect(commit(state, fallBack("a1", { x: 9, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });

  it("Charge 必须停进敌方 control range，且比 Move 多走 2″", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => (o.id === "b1" ? { ...o, position: { x: 12, y: 2 } } : o)),
    });
    expect(commit(state, charge("a1", { x: 10, y: 2 }, PARAMS), ctx).ok).toBe(true); // 走 6"，间隙 0
    expect(commit(state, charge("a1", { x: 8, y: 2 }, PARAMS), ctx).ok).toBe(false); // 没停进 control range
    expect(commit(state, charge("a1", { x: 13, y: 2 }, PARAMS), ctx).ok).toBe(false); // 走 9" > 6+2
  });

  it("Conceal 时不能 Charge，也不能 Shoot", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a1" ? { ...o, order: "conceal" as const } : { ...o, position: o.id === "b1" ? { x: 12, y: 2 } : o.position },
      ),
    });
    expect(commit(state, charge("a1", { x: 10, y: 2 }, PARAMS), ctx).ok).toBe(false);
    expect(commit(state, shoot("a1", "b1", PARAMS), ctx).ok).toBe(false);
  });
});

describe("Control range 与可见性", () => {
  const close = (over: Partial<GameState> = {}): GameState =>
    makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "b1" ? { ...o, position: { x: 6, y: 2 } } : o,
      ),
      ...over,
    });

  it("间隙 0″ ≤ 1″ → 互在 control range 内（相互成立）", () => {
    const s = close();
    const a1 = findOperative(s, "a1")!;
    const b1 = findOperative(s, "b1")!;
    expect(inControlRange(s, a1, b1, PARAMS.controlRangeIn)).toBe(true);
  });

  it("中间有 Blocking 地形完全挡住 → 互不可见，也就不在 control range 内", () => {
    const s = close({
      terrain: [terrain("wall", "blocking", [
        { x: 5, y: 0 },
        { x: 5.2, y: 0 },
        { x: 5.2, y: 4 },
        { x: 5, y: 4 },
      ])],
    });
    const a1 = findOperative(s, "a1")!;
    const b1 = findOperative(s, "b1")!;
    expect(inControlRange(s, a1, b1, PARAMS.controlRangeIn)).toBe(false);
    expect(commit(s, fight("a1", "b1", PARAMS), ctx).ok).toBe(false);
  });

  it("Fight 需要敌方在其 control range 内", () => {
    const s = close();
    expect(commit(s, fight("a1", "b1", PARAMS), ctx).ok).toBe(true);
    expect(commit(makeDeployedState(), fight("a1", "b1", PARAMS), ctx).ok).toBe(false);
  });
});

describe("掩体", () => {
  const wallNear = (targetX: number) =>
    terrain("wall", "blocking", [
      { x: targetX - 2.2, y: 18 },
      { x: targetX - 2, y: 18 },
      { x: targetX - 2, y: 22 },
      { x: targetX - 2.2, y: 22 },
    ]);

  it("目标附近有遮挡 → 判定为有掩体", () => {
    const s = makeDeployedState({ terrain: [wallNear(20)] });
    expect(inCover(s, findOperative(s, "a1")!, findOperative(s, "b1")!, PARAMS)).toBe(true);
  });

  it("相距 2″ 以内不可能有掩体（太近没法躲）", () => {
    const s = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a1" ? { ...o, position: { x: 4, y: 2 } } : o.id === "b1" ? { ...o, position: { x: 6, y: 2 } } : o,
      ),
      terrain: [terrain("wall", "blocking", [
        { x: 5, y: 0 },
        { x: 5.2, y: 0 },
        { x: 5.2, y: 4 },
        { x: 5, y: 4 },
      ])],
    });
    expect(inCover(s, findOperative(s, "a1")!, findOperative(s, "b1")!, PARAMS)).toBe(false);
  });

  it("Conceal 目标有掩体时不是合法目标；Engage 目标有掩体仍然可射", () => {
    const base = makeDeployedState({ terrain: [wallNear(20)] });
    const concealed = {
      ...base,
      operatives: base.operatives.map((o) => (o.id === "b1" ? { ...o, order: "conceal" as const } : o)),
    };
    expect(commit(concealed, shoot("a1", "b1", PARAMS), ctx).ok).toBe(false);
    expect(commit(base, shoot("a1", "b1", PARAMS), ctx).ok).toBe(true);
  });

  it("攻击方的友军落在目标 control range 内 → 不能射（[LR] p.2 第 2 步）", () => {
    const s = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) =>
        o.id === "a2" ? { ...o, position: { x: 22, y: 20 } } : o,
      ),
    });
    expect(commit(s, shoot("a1", "b1", PARAMS), ctx).ok).toBe(false);
  });
});

describe("CP 与台账", () => {
  it("Ploy 默认 1CP，扣余额、写流水、记随机数消耗", () => {
    const state = makeDeployedState();
    const r = commit(state, spendCp("a1", PARAMS, PARAMS.ployCostCp, 1, "command_re_roll"), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cp.alpha).toBe(PARAMS.startCp - 1);
    expect(r.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
    ]);
    expect(r.step.rngDraws).toBe(1);
  });

  it("CP 不够 → 非法，余额与台账都不动", () => {
    const state = makeDeployedState();
    const r = commit(state, spendCp("a1", PARAMS, 9, 1), ctx);
    expect(r.ok).toBe(false);
    expect(state.cp.alpha).toBe(PARAMS.startCp);
    expect(state.cpLedger).toHaveLength(0);
  });
});

describe("中途废掉的动作必须整份回滚（v4 §3.1）", () => {
  const aborting: Action = {
    id: "abort:1",
    kind: "shoot",
    actorId: "a1",
    cost: { ap: 1, cp: 1 },
    cpReason: "mission_action",
    canExecute: () => true,
    apply: () => ({ aborted: true, reason: "目标中途移出射程" }),
  };

  it("apply 返回 aborted 时保留旧状态，AP 与 CP 都没扣", () => {
    const state = makeDeployedState();
    const before = stateHash(state);
    const r = commit(state, aborting, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("aborted");
    expect(r.detail).toBe("目标中途移出射程");
    expect(r.hash).toBe(before);
    expect(findOperative(state, "a1")!.aplSpent).toBe(0);
    expect(state.cp.alpha).toBe(PARAMS.startCp);
  });
});

describe("纯函数性与 order/激活状态正交", () => {
  it("commit 不修改传入的状态对象", () => {
    const state = makeDeployedState();
    const before = stateHash(state);
    commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx);
    commit(state, spendCp("a2", PARAMS, 1, 3), ctx);
    expect(stateHash(state)).toBe(before);
  });

  it("结束激活后不能再动，但 order 保持不变", () => {
    const state = makeDeployedState();
    const r = commit(state, endActivation("a1"), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const actor = findOperative(r.state, "a1")!;
    expect(actor.activationState).toBe("expended");
    expect(actor.order).toBe("engage");
    expect(commit(r.state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });

  it("未开始激活的干员不能做动作，先 activate 选定 order 才能动", () => {
    const state = makeDeployedState({ activeTeam: "beta", activeOperativeId: null });
    expect(commit(state, reposition("b1", { x: 22, y: 20 }, PARAMS), ctx).ok).toBe(false);
    const set = commit(state, setOrder("b1", "engage"), ctx);
    expect(set.ok).toBe(true);
    if (!set.ok) return;
    expect(findOperative(set.state, "b1")!.activationStarted).toBe(true);
    expect(commit(set.state, reposition("b1", { x: 22, y: 20 }, PARAMS), ctx).ok).toBe(true);
  });

  it("同一次激活内 order 只能选一次", () => {
    const state = makeDeployedState({ activeTeam: "beta", activeOperativeId: null });
    const first = commit(state, setOrder("b1", "engage"), ctx);
    if (!first.ok) throw new Error("首次 activate 应合法");
    expect(commit(first.state, setOrder("b1", "conceal"), ctx).ok).toBe(false);
  });

  it("order 为 null 时任何动作都不合法", () => {
    const state = makeDeployedState({
      operatives: makeDeployedState().operatives.map((o) => (o.id === "a1" ? { ...o, order: null } : o)),
    });
    expect(commit(state, reposition("a1", { x: 9, y: 2 }, PARAMS), ctx).ok).toBe(false);
  });
});
