import { describe, expect, it } from "vitest";
import { deploy, endActivation, move, spendCp } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { aplRemaining, commit, findOperative, legalActions } from "../src/engine/engine";
import { TEST_PARAMS } from "../src/engine/params";
import { createReplay, appendStep } from "../src/engine/replay";
import type { Action, GameState } from "../src/engine/types";
import { ctx, makeState, TEST_ZONE } from "./fixtures";

const CTX = ctx;

describe("合法动作枚举：阶段差异只体现在 canExecute", () => {
  it("deploy 阶段只有部署合法，move 被排除", () => {
    const state = makeState({ phase: "deploy" });
    const list = legalActions([deploy("a1", { x: 2, y: 2 }, TEST_ZONE), move("a1", { x: 6, y: 3 }, 1)], state, CTX);
    expect(list.map((a) => a.kind)).toEqual(["deploy"]);
  });

  it("turning_point 阶段反过来", () => {
    const state = makeState({ phase: "turning_point" });
    const list = legalActions([deploy("a1", { x: 2, y: 2 }, TEST_ZONE), move("a1", { x: 6, y: 3 }, 1)], state, CTX);
    expect(list.map((a) => a.kind)).toEqual(["move"]);
  });
});

describe("部署", () => {
  it("落点在区内且不与他人重叠 → 成功，位置改写", () => {
    const state = makeState({ phase: "deploy" });
    const r = commit(state, deploy("a1", { x: 2, y: 2 }, TEST_ZONE), CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findOperative(r.state, "a1")!.position).toEqual({ x: 2, y: 2 });
    expect(r.step.rngDraws).toBe(0);
  });

  it("贴边但基座溢出区界 → 拒绝，状态哈希不变", () => {
    const state = makeState({ phase: "deploy" });
    const before = stateHash(state);
    const r = commit(state, deploy("a1", { x: 0.5, y: 6 }, TEST_ZONE), CTX);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("illegal");
    expect(r.hash).toBe(before);
    expect(findOperative(state, "a1")!.position).toEqual({ x: 3, y: 3 });
  });

  it("落点在区外 → 拒绝", () => {
    const state = makeState({ phase: "deploy" });
    expect(commit(state, deploy("a1", { x: 20, y: 20 }, TEST_ZONE), CTX).ok).toBe(false);
  });

  it("落点压到别人的基座上 → 拒绝", () => {
    const state = makeState({ phase: "deploy" });
    expect(commit(state, deploy("a1", { x: 6, y: 6 }, TEST_ZONE), CTX).ok).toBe(false);
  });
});

describe("移动与 AP 结算", () => {
  it("移动成功才扣 AP，且扣在 apply 的结果上", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const r = commit(state, move("a1", { x: 6, y: 3 }, 1), CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const actor = findOperative(r.state, "a1")!;
    expect(actor.position).toEqual({ x: 6, y: 3 });
    expect(actor.aplSpent).toBe(1);
    expect(aplRemaining(actor)).toBe(1);
    expect(actor.actionsUsed.has("move")).toBe(true);
  });

  it("超出距离上限 → 非法", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const r = commit(state, move("a1", { x: 20, y: 3 }, 1), CTX);
    expect(r.ok).toBe(false);
  });

  it("APL 耗尽后再动 → 非法（连做两次后第三次被拒）", () => {
    let state = makeState({ phase: "turning_point", tp: 1 });
    for (const to of [{ x: 6, y: 3 }, { x: 9, y: 3 }]) {
      const r = commit(state, move("a1", to, 1), CTX);
      if (!r.ok) throw new Error(`前两次移动应当合法：${r.detail}`);
      state = r.state;
    }
    expect(findOperative(state, "a1")!.aplSpent).toBe(2);

    const third = commit(state, move("a1", { x: 12, y: 3 }, 1), CTX);
    expect(third.ok).toBe(false);
    if (third.ok) return;
    expect(third.hash).toBe(stateHash(state)); // 被拒之后状态分毫未动
  });

  it("结束移动时落在交战锁内 → 非法", () => {
    const state = makeState({
      phase: "turning_point",
      tp: 1,
      operatives: makeState().operatives.map((o) => (o.id === "b1" ? { ...o, position: { x: 12, y: 3 } } : o)),
    });
    // 目标点 (10,3) 与 b1 (12,3) 的基座间隙 = 2 - 1 - 1 = 0，小于 engagementLockIn
    const r = commit(state, move("a1", { x: 10, y: 3 }, 1), CTX);
    expect(r.ok).toBe(false);
  });
});

describe("CP 与台账", () => {
  it("花 CP 会扣余额并写一条流水，同时记录消耗的随机数个数", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const r = commit(state, spendCp("a1", 1, 2, "reroll"), CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cp.alpha).toBe(1);
    expect(r.state.cpLedger).toEqual([{ tp: 1, team: "alpha", delta: -1, reason: "reroll" }]);
    expect(r.state.rng.drawn).toBe(2);
    expect(r.step.rngDraws).toBe(2);
  });

  it("CP 不够 → 非法，余额与台账都不动", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const r = commit(state, spendCp("a1", 3, 1), CTX);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(state.cp.alpha).toBe(2);
    expect(state.cpLedger).toHaveLength(0);
  });
});

describe("中途废掉的动作必须整份回滚（v4 §3.1）", () => {
  const aborting: Action = {
    id: "abort:1",
    kind: "move",
    actorId: "a1",
    cost: { ap: 1, cp: 1 },
    cpReason: "mission_action",
    canExecute: () => true,
    apply: () => ({ aborted: true, reason: "目标中途移出射程" }),
  };

  it("apply 返回 aborted 时，引擎保留旧状态，AP 与 CP 都没扣", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const before = stateHash(state);
    const r = commit(state, aborting, CTX);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("aborted");
    expect(r.detail).toBe("目标中途移出射程");
    expect(r.hash).toBe(before);
    expect(stateHash(state)).toBe(before);
    expect(findOperative(state, "a1")!.aplSpent).toBe(0);
    expect(state.cp.alpha).toBe(2);
    expect(state.cpLedger).toHaveLength(0);
  });
});

describe("纯函数性", () => {
  it("commit 不修改传入的状态对象", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const before = stateHash(state);
    commit(state, move("a1", { x: 6, y: 3 }, 1), CTX);
    commit(state, spendCp("a2", 1, 3), CTX);
    expect(stateHash(state)).toBe(before);
    expect(findOperative(state, "a1")!.position).toEqual({ x: 3, y: 3 });
    expect(state.cp.alpha).toBe(2);
  });
});

describe("激活状态与 order 正交", () => {
  it("结束激活后不能再动，但 order 不受影响", () => {
    const state = makeState({ phase: "turning_point", tp: 1 });
    const withOrder = {
      ...state,
      operatives: state.operatives.map((o) => (o.id === "a1" ? { ...o, order: "conceal" as const } : o)),
    };
    const r = commit(withOrder, endActivation("a1"), CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const actor = findOperative(r.state, "a1")!;
    expect(actor.activationState).toBe("expended");
    expect(actor.order).toBe("conceal"); // 两列必须独立：conceal 的模型被激活后照样 expended
    expect(commit(r.state, move("a1", { x: 6, y: 3 }, 1), CTX).ok).toBe(false);
  });
});

describe("回放步骤", () => {
  it("序号由日志追加时填写，且记录当时的阶段", () => {
    let state = makeState({ phase: "deploy" });
    const log = createReplay(state.rng.seed, state.edition);
    const d = commit(state, deploy("a1", { x: 2, y: 2 }, TEST_ZONE), CTX);
    if (!d.ok) throw new Error("部署应当合法");
    appendStep(log, d.step);
    state = d.state;
    const d2 = commit(state, deploy("a2", { x: 9, y: 9 }, TEST_ZONE), CTX);
    if (!d2.ok) throw new Error("第二个部署应当合法");
    appendStep(log, d2.step);

    expect(log.steps.map((s) => s.seq)).toEqual([0, 1]);
    expect(log.steps[0]!.phase).toBe("deploy");
    expect(log.steps[0]!.actionKind).toBe("deploy");
  });
});
