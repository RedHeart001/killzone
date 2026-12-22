import { describe, expect, it } from "vitest";
import {
  charge,
  counteract,
  dash,
  effectiveMoveIn,
  endActivation,
  fallBack,
  finishMove,
  onGuardInterrupt,
  operateHatch,
  reposition,
  shoot,
  skipGuard,
  skipCounteract,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import {
  actionCost,
  commit as commitRaw,
  enemiesInControlRange,
  findOperative,
  inControlRange,
  isInjured,
} from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import type {
  AccessPointFeature,
  Action,
  ActionKind,
  GameState,
  Operative,
  Point,
  Weapon,
} from "../src/engine/types";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手
// ---------------------------------------------------------------------------

/** 竖直 hatchway：x = 15，y ∈ [10, 12]。 */
const DOOR_SEG = { a: { x: 15, y: 10 }, b: { x: 15, y: 12 } };

function door(status: "open" | "closed" = "closed", over: Partial<AccessPointFeature> = {}): AccessPointFeature {
  return { id: "door1", kind: "hatchway", accessPoint: DOOR_SEG, status, ...over };
}

function withOps(
  state: GameState,
  positions: Record<string, Point> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => ({
      ...o,
      ...(positions[o.id] ? { position: positions[o.id]! } : {}),
      ...(patches[o.id] ?? {}),
    })),
  };
}

/**
 * 默认布局：a1 (12.5, 11) 正在激活，距 hatchway 基座边缘 1.5"（尚不在 control range 内）；
 * waypoint (13.5, 11) 距 hatchway 基座边缘 0.5"（在 control range 内）。
 * 双方其余干员远离门与路线。
 */
function hatchState(
  options: {
    status?: "open" | "closed";
    door?: AccessPointFeature;
    positions?: Record<string, Point>;
    patches?: Record<string, Partial<Operative>>;
    state?: Partial<GameState>;
  } = {},
): GameState {
  const base = makeDeployedState({
    accessPoints: [options.door ?? door(options.status ?? "closed")],
    ...options.state,
  });
  return withOps(
    base,
    {
      a1: { x: 12.5, y: 11 },
      a2: { x: 4, y: 17 },
      b1: { x: 22, y: 4 },
      b2: { x: 25, y: 17 },
      ...options.positions,
    },
    options.patches,
  );
}

const WAYPOINT: Point = { x: 13.5, y: 11 };

function embedRep(
  waypoint: Point = WAYPOINT,
  id = "embed:rep",
  accessPointId = "door1",
): Action {
  return reposition("a1", { x: -100, y: -100 }, PARAMS, id, {
    hatch: { accessPointId, waypoint },
  });
}

function embedDash(
  waypoint: Point = WAYPOINT,
  id = "embed:dash",
  accessPointId = "door1",
): Action {
  return dash("a1", { x: -100, y: -100 }, PARAMS, id, {
    hatch: { accessPointId, waypoint },
  });
}

function mustCommit(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

function seedSearch(
  start: GameState,
  action: Action,
  pred: (after: GameState) => boolean,
): { before: GameState; after: GameState; seed: string } {
  for (let i = 0; i < 5000; i++) {
    const seed = `hatch-embed-guard-${i}`;
    const before: GameState = { ...start, rng: { seed, drawn: 0 } };
    const r = commit(before, action, ctx);
    if (!r.ok) throw new Error(`搜索种子时动作应合法：${r.reason} / ${r.detail}`);
    if (pred(r.state)) return { before, after: r.state, seed };
  }
  throw new Error("找不到满足条件的种子");
}

// ---------------------------------------------------------------------------
// 基本流程：Dash / Reposition 途中嵌入 Operate Hatch
// ---------------------------------------------------------------------------

describe("Operate Hatch 嵌入 Reposition（[TW] p.3；[UL] p.9）", () => {
  it("第一段移到 waypoint 并开关 hatchway：合计 2AP、记两个动作、留下 pendingMove；忽略 to", () => {
    const s = hatchState();
    const a1Start = findOperative(s, "a1")!;
    expect(a1Start.position).toEqual({ x: 12.5, y: 11 });
    // 起点不在 access point control range：基座边缘 1.5" > 1"
    expect(
      inControlRange(s, a1Start, a1Start, PARAMS.controlRangeIn),
    ).toBe(false);

    const act = embedRep();
    expect(act.kind).toBe("reposition");
    expect(act.includesActions).toEqual(["operate_hatch"]);
    expect(act.cost.ap).toBe(2);
    expect(actionCost(act, s, PARAMS).ap).toBe(2);

    const beforeHash = stateHash(s);
    const r = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(2);
    expect(r.step.rngDraws).toBe(0);
    expect(r.state.rng.drawn).toBe(0);
    expect(r.hash).toBe(stateHash(r.state));
    expect(r.hash).not.toBe(beforeHash);

    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual(WAYPOINT); // 忽略 to = (-100,-100)
    expect(a1.aplSpent).toBe(2);
    expect(a1.actionsUsed).toEqual(new Set<ActionKind>(["reposition", "operate_hatch"]));
    expect(r.state.pendingMove).toEqual({
      actorId: "a1",
      kind: "reposition",
      allowanceIn: 6,
      movedIn: 1,
    });
    expect(r.state.accessPoints[0]!.status).toBe("open");
    expect(r.state.guardWindow).toBeNull();

    // 原状态未被修改
    expect(findOperative(s, "a1")!.position).toEqual({ x: 12.5, y: 11 });
    expect(s.accessPoints[0]!.status).toBe("closed");
    expect(s.pendingMove).toBeNull();

    // 同种子同状态同动作 → 同哈希
    const r2 = commit(s, act, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
  });

  it("pendingMove 期间其他动作（含结束激活、再次移动、单独 Operate Hatch）全部被拒且状态不变", () => {
    const first = mustCommit(hatchState(), embedRep());
    expect(first.pendingMove).not.toBeNull();
    const beforeHash = stateHash(first);

    // Shoot 本身满足动作条件，只是被 pendingMove 闸门拦下
    const shootAct = shoot("a1", "b1", PARAMS);
    expect(shootAct.canExecute(first, ctx)).toBe(true);
    for (const act of [
      shootAct,
      endActivation("a1"),
      operateHatch("a1", "door1", PARAMS),
      reposition("a1", { x: 9, y: 11 }, PARAMS),
      dash("a1", { x: 9, y: 11 }, PARAMS),
    ]) {
      const r = commit(first, act, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hash).toBe(beforeHash);
      expect(stateHash(first)).toBe(beforeHash);
    }
  });

  it("finishMove 消耗剩余移动距离：0AP、不新增动作台账、边界精确；之后恢复普通动作", () => {
    const first = mustCommit(hatchState(), embedRep());
    const beforeFinishHash = stateHash(first);

    // 剩余 5"：5.1" 被拒、5.0" 恰好合法
    const over = commit(first, finishMove("a1", { x: 18.6, y: 11 }), ctx);
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.hash).toBe(beforeFinishHash);
    expect(first.pendingMove).not.toBeNull();

    const fin = commit(first, finishMove("a1", { x: 18.5, y: 11 }), ctx);
    expect(fin.ok).toBe(true);
    if (!fin.ok) return;
    expect(fin.step.cost.ap).toBe(0);
    expect(fin.step.rngDraws).toBe(0);
    expect(fin.hash).toBe(stateHash(fin.state));
    expect(fin.hash).not.toBe(beforeFinishHash);
    expect(fin.state.pendingMove).toBeNull();
    expect(fin.state.accessPoints[0]!.status).toBe("open");

    const a1 = findOperative(fin.state, "a1")!;
    expect(a1.position).toEqual({ x: 18.5, y: 11 });
    expect(a1.aplSpent).toBe(2); // finish_move 不扣 AP
    expect(a1.actionsUsed).toEqual(new Set<ActionKind>(["reposition", "operate_hatch"])); // 不记 finish_move
    expect(fin.state.activeOperativeId).toBe("a1");

    const fin2 = commit(first, finishMove("a1", { x: 18.5, y: 11 }), ctx);
    expect(fin2.ok).toBe(true);
    if (fin2.ok) expect(fin2.hash).toBe(fin.hash);

    // 移动动作日前已完成：可正常结束激活
    expect(commit(fin.state, endActivation("a1"), ctx).ok).toBe(true);
  });

  it("剩余移动可以放弃：finishMove 停在当前 waypoint 合法并清除 pendingMove", () => {
    const first = mustCommit(hatchState(), embedRep());
    const fin = commit(first, finishMove("a1", WAYPOINT), ctx);
    expect(fin.ok).toBe(true);
    if (!fin.ok) return;
    expect(fin.state.pendingMove).toBeNull();
    expect(findOperative(fin.state, "a1")!.position).toEqual(WAYPOINT);
    expect(findOperative(fin.state, "a1")!.aplSpent).toBe(2);
  });

  it("总距离按「起点 → waypoint → 终点」分段累计，而非只看起点到终点的直线", () => {
    // 起点 (12, 8) 与终点 (12, 14) 直视距离 6"（恰好 Move），但经 waypoint (13.5, 11) 合计约 6.708"
    const s = hatchState({ positions: { a1: { x: 12, y: 8 } } });
    const first = mustCommit(s, embedRep());
    expect(first.pendingMove!.movedIn).toBeCloseTo(Math.hypot(1.5, 3), 10);
    const rejected = commit(first, finishMove("a1", { x: 12, y: 14 }), ctx);
    expect(rejected.ok).toBe(false);
    expect(first.pendingMove).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Dash 嵌入
// ---------------------------------------------------------------------------

describe("Operate Hatch 嵌入 Dash（[TW] p.3）", () => {
  it("Dash 的 3\" 上限含嵌入操作：总移动额度 3\"、2AP、记 dash + operate_hatch", () => {
    const s = hatchState();
    const act = embedDash();
    expect(act.kind).toBe("dash");
    expect(act.cost.ap).toBe(2);
    expect(act.includesActions).toEqual(["operate_hatch"]);

    const r = commit(s, act, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(2);
    expect(r.step.rngDraws).toBe(0);
    expect(r.state.pendingMove).toEqual({
      actorId: "a1",
      kind: "dash",
      allowanceIn: 3,
      movedIn: 1,
    });
    expect(findOperative(r.state, "a1")!.actionsUsed).toEqual(new Set<ActionKind>(["dash", "operate_hatch"]));
    expect(r.state.accessPoints[0]!.status).toBe("open");

    // 剩余 2"：2.1" 被拒、2.0" 合法
    expect(commit(r.state, finishMove("a1", { x: 15.6, y: 11 }), ctx).ok).toBe(false);
    const fin = commit(r.state, finishMove("a1", { x: 15.5, y: 11 }), ctx);
    expect(fin.ok).toBe(true);
    if (fin.ok) {
      expect(fin.state.pendingMove).toBeNull();
      expect(findOperative(fin.state, "a1")!.position).toEqual({ x: 15.5, y: 11 });
    }

    const r2 = commit(s, act, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
  });

  it("第一段超过上限：距 waypoint 3.5\" 时 Dash 拒绝、Reposition 允许", () => {
    const s = hatchState({ positions: { a1: { x: 10, y: 11 } } });
    expect(commit(s, embedDash(), ctx).ok).toBe(false);
    expect(s.accessPoints[0]!.status).toBe("closed");

    const rep = commit(s, embedRep(), ctx);
    expect(rep.ok).toBe(true);
    if (rep.ok) {
      expect(rep.state.pendingMove!.kind).toBe("reposition");
      expect(rep.state.pendingMove!.movedIn).toBe(3.5);
      expect(rep.state.pendingMove!.allowanceIn).toBe(6);
    }
  });

  it("同激活做过 Charge 后不能 Dash（含嵌入变体），同一 Dash 也不能重复", () => {
    const afterCharge = hatchState({
      patches: { a1: { actionsUsed: new Set<ActionKind>(["charge"]) } },
    });
    const beforeHash = stateHash(afterCharge);
    const r = commit(afterCharge, embedDash(), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hash).toBe(beforeHash);
    expect(afterCharge.accessPoints[0]!.status).toBe("closed");

    const first = mustCommit(hatchState(), embedDash());
    const done = mustCommit(first, finishMove("a1", { x: 15, y: 11 }));
    // 同一次激活 Dash 已用过
    expect(commit(done, embedDash(WAYPOINT, "again"), ctx).ok).toBe(false);
    // 重新给一个普通 Dash 动作也会被「同一动作一次激活」闸门拦下
    expect(commit(done, dash("a1", { x: 15, y: 12 }, PARAMS, "dash2"), ctx).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 合法性：Operate Hatch 条件与移动条件
// ---------------------------------------------------------------------------

describe("嵌入 Operate Hatch 的合法性（[TW] p.3）", () => {
  it("waypoint 必须仍满足 Operate Hatch：access point 在 control range 内、是 hatchway、存在", () => {
    // waypoint 距门基座边缘 1.5" > 1"，不在 control range 内
    const outOfRange = commit(hatchState(), embedRep({ x: 12.5, y: 11 }), ctx);
    expect(outOfRange.ok).toBe(false);

    expect(commit(hatchState(), embedRep(WAYPOINT, "nope", "missing"), ctx).ok).toBe(false);

    // breach point 不能由 Operate Hatch 操作
    const breach = hatchState({ door: door("closed", { id: "bp1", kind: "breach" }) });
    expect(commit(breach, embedRep(WAYPOINT, "bp", "bp1"), ctx).ok).toBe(false);
    expect(breach.accessPoints[0]!.status).toBe("closed");
    expect(breach.pendingMove).toBeNull();
  });

  it("起点或 waypoint 处于敌方 control range 内均被拒", () => {
    // 起点在敌方 control range 内
    const startIn = hatchState({ positions: { b1: { x: 14.5, y: 11 } } });
    const a1 = findOperative(startIn, "a1")!;
    const b1 = findOperative(startIn, "b1")!;
    expect(inControlRange(startIn, a1, b1, PARAMS.controlRangeIn)).toBe(true);
    expect(commit(startIn, embedRep(), ctx).ok).toBe(false);

    // 起点不在，但 waypoint 在：(11,11) → (13.5,11)，b1 (13.5,13.8)
    const waypointIn = hatchState({
      positions: { a1: { x: 11, y: 11 }, b1: { x: 13.5, y: 13.8 } },
    });
    const startA1 = findOperative(waypointIn, "a1")!;
    const enemy = findOperative(waypointIn, "b1")!;
    expect(enemiesInControlRange(waypointIn, startA1, PARAMS.controlRangeIn)).toEqual([]);
    const atWaypoint: Operative = { ...startA1, position: WAYPOINT };
    expect(
      inControlRange(
        { ...waypointIn, operatives: [atWaypoint, enemy] },
        atWaypoint,
        enemy,
        PARAMS.controlRangeIn,
      ),
    ).toBe(true);
    const beforeHash = stateHash(waypointIn);
    const r = commit(waypointIn, embedRep(), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hash).toBe(beforeHash);
    expect(waypointIn.pendingMove).toBeNull();
    expect(waypointIn.accessPoints[0]!.status).toBe("closed");
  });

  it("打开的 hatchway 若其 access point 在敌方 control range 内则不能借移动关闭", () => {
    // 门 x=15, y∈[10,12]；a1 从 (12.5,11) 移到 waypoint (13.5,10.2)（边缘距门 0.5"）
    // b1 (16.5,11.8) 在门另一段附近：基座边缘距门 0.5"（敌在 access point control range 内），
    // 与 waypoint 处 a1 圆心距约 3.4"（基座边缘 1.4" > 1"，不在其 control range 内）。
    const waypoint: Point = { x: 13.5, y: 10.2 };
    const open = hatchState({
      status: "open",
      positions: { b1: { x: 16.5, y: 11.8 } },
    });
    const a1 = findOperative(open, "a1")!;
    const b1 = findOperative(open, "b1")!;
    expect(enemiesInControlRange(open, a1, PARAMS.controlRangeIn)).toEqual([]);
    const a1At: Operative = { ...a1, position: waypoint };
    expect(inControlRange({ ...open, operatives: [a1At, b1] }, a1At, b1, PARAMS.controlRangeIn)).toBe(false);
    const beforeHash = stateHash(open);
    const rejected = commit(open, embedRep(waypoint), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.hash).toBe(beforeHash);
    expect(open.accessPoints[0]!.status).toBe("open");
    expect(open.pendingMove).toBeNull();

    // 同样位置但门初始关闭（动作是打开）：不触发「关门时敌在 access point control range」限制
    const closed = hatchState({
      status: "closed",
      positions: { b1: { x: 16.5, y: 11.8 } },
    });
    const openR = commit(closed, embedRep(waypoint), ctx);
    expect(openR.ok).toBe(true);
    if (openR.ok) expect(openR.state.accessPoints[0]!.status).toBe("open");

    // 门已打开但敌方远离：可以关闭
    const far = commit(hatchState({ status: "open" }), embedRep(), ctx);
    expect(far.ok).toBe(true);
    if (far.ok) expect(far.state.accessPoints[0]!.status).toBe("closed");
  });

  it("waypoint 与其他干员基座重叠、或落在已占用的 teleport pad 上都非法", () => {
    // 友方站在 waypoint 上
    const occupied = hatchState({ positions: { a2: WAYPOINT } });
    const r = commit(occupied, embedRep(), ctx);
    expect(r.ok).toBe(false);
    expect(occupied.accessPoints[0]!.status).toBe("closed");
    expect(occupied.pendingMove).toBeNull();

    // waypoint 在 pad 上，pad 上另有已部署存活干员 a2（距 waypoint 2"：基座不相交，但 pad 被占）
    const pad: Point = { x: 13.5, y: 11 };
    const padded = hatchState({
      positions: { a2: { x: 15.5, y: 11 } },
      state: { teleportPads: [{ id: "pad1", position: pad, radiusIn: 3 }] },
    });
    expect(commit(padded, embedRep(), ctx).ok).toBe(false);
  });

  it("APL 不足 2AP、teleport 与 hatch 同时指定、反制中都拒绝且状态哈希不变", () => {
    const lowApl = hatchState({ patches: { a1: { aplBase: 1 } } });
    const lowHash = stateHash(lowApl);
    const low = commit(lowApl, embedRep(), ctx);
    expect(low.ok).toBe(false);
    if (!low.ok) expect(low.hash).toBe(lowHash);
    expect(lowApl.accessPoints[0]!.status).toBe("closed");
    expect(lowApl.pendingMove).toBeNull();

    const combo = reposition("a1", { x: -100, y: -100 }, PARAMS, "combo", {
      teleport: true,
      hatch: { accessPointId: "door1", waypoint: WAYPOINT },
    });
    const s = hatchState();
    const comboHash = stateHash(s);
    expect(combo.canExecute(s, ctx)).toBe(false);
    const comboR = commit(s, combo, ctx);
    expect(comboR.ok).toBe(false);
    if (!comboR.ok) expect(comboR.hash).toBe(comboHash);
    expect(s.accessPoints[0]!.status).toBe("closed");
  });

  it("同一动作一次激活限一次：已做过 Operate Hatch 时嵌入变体被 gate 拦下；有 repeatExceptions 才放行", () => {
    const used = hatchState({
      patches: { a1: { actionsUsed: new Set<ActionKind>(["operate_hatch"]) } },
    });
    const usedHash = stateHash(used);
    const rejected = commit(used, embedRep(), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.hash).toBe(usedHash);
    expect(used.accessPoints[0]!.status).toBe("closed");

    const excepted = hatchState({
      patches: {
        a1: {
          actionsUsed: new Set<ActionKind>(["operate_hatch"]),
          repeatExceptions: new Set<ActionKind>(["operate_hatch"]),
        },
      },
    });
    const okay = commit(excepted, embedRep(), ctx);
    expect(okay.ok).toBe(true);
    if (!okay.ok) return;
    expect(okay.state.accessPoints[0]!.status).toBe("open");
    expect(findOperative(okay.state, "a1")!.actionsUsed).toEqual(
      new Set<ActionKind>(["reposition", "operate_hatch"]),
    );
    expect(okay.state.pendingMove).not.toBeNull();
  });

  it("嵌入移动完成后仍受 Reposition 与 Charge / Fall Back 的互斥约束", () => {
    const first = mustCommit(hatchState(), embedRep());
    const done = mustCommit(first, finishMove("a1", { x: 15, y: 11 }));
    expect(commit(first, endActivation("a1"), ctx).ok).toBe(false);
    expect(commit(done, endActivation("a1"), ctx).ok).toBe(true);

    const afterCompound = mustCommit(
      mustCommit(hatchState({ positions: { b1: { x: 19, y: 11 } } }), embedRep()),
      finishMove("a1", { x: 15, y: 11 }),
    );
    // charge / fallBack 的 canExecute 明确检查 actionsUsed 中的 reposition
    expect(charge("a1", { x: 15, y: 12 }, PARAMS).canExecute(afterCompound, ctx)).toBe(false);
    expect(fallBack("a1", { x: 12, y: 11 }, PARAMS).canExecute(afterCompound, ctx)).toBe(false);
  });

  it("反制中不能做 2AP 的嵌入移动（1AP 反制闸门），但可放弃反制；状态不被修改", () => {
    const base = hatchState();
    const counterState: GameState = {
      ...base,
      activeOperativeId: null,
      activeTeam: "alpha",
      counteracting: false,
      guardWindow: null,
      operatives: base.operatives.map((o) => {
        if (o.id === "a1") {
          return { ...o, activationState: "expended" as const, activationStarted: false, order: "engage" as const };
        }
        if (o.id === "a2") return { ...o, activationState: "expended" as const, counteractedThisTp: true };
        if (o.id === "b1") return { ...o, activationState: "ready" as const };
        if (o.id === "b2") return { ...o, activationState: "ready" as const };
        return o;
      }),
    };
    const started = commit(counterState, counteract("a1"), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.state.counteracting).toBe(true);

    const beforeHash = stateHash(started.state);
    expect(embedRep().canExecute(started.state, ctx)).toBe(false);
    for (const act of [embedRep(), embedDash()]) {
      const r = commit(started.state, act, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hash).toBe(beforeHash);
      expect(stateHash(started.state)).toBe(beforeHash);
    }
    expect(findOperative(started.state, "a1")!.position).toEqual({ x: 12.5, y: 11 });
    expect(started.state.accessPoints[0]!.status).toBe("closed");
    expect(started.state.pendingMove).toBeNull();
    expect(started.state.counteracting).toBe(true);

    const skipped = commit(started.state, skipCounteract("alpha"), ctx);
    expect(skipped.ok).toBe(true);
    if (skipped.ok) {
      expect(skipped.state.counteracting).toBe(false);
      expect(skipped.state.activeOperativeId).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// finishMove 的独立合法性
// ---------------------------------------------------------------------------

describe("finishMove 合法性", () => {
  it("没有 pendingMove、或不是进行中移动的干员时被拒", () => {
    const s = hatchState();
    const beforeHash = stateHash(s);
    const noPending = finishMove("a1", { x: 13.5, y: 11 });
    expect(noPending.canExecute(s, ctx)).toBe(false);
    const r = commit(s, noPending, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hash).toBe(beforeHash);

    const first = mustCommit(s, embedRep());
    const wrongActor = finishMove("a2", { x: 13.5, y: 11 });
    expect(wrongActor.canExecute(first, ctx)).toBe(false);
    expect(commit(first, wrongActor, ctx).ok).toBe(false);
    expect(stateHash(first)).toBe(stateHash(mustCommit(s, embedRep())));
    expect(first.pendingMove).not.toBeNull();
  });

  it("不能与其他干员基座重叠（恰好相切允许）；不能停在敌方 control range 内", () => {
    // a2 在 (17, 11)：终点 (17,11) 重叠、(15,11) 与 a2 相切允许
    const overlap = hatchState({ positions: { a2: { x: 17, y: 11 } } });
    const first = mustCommit(overlap, embedRep());
    const beforeHash = stateHash(first);
    const bad = commit(first, finishMove("a1", { x: 17, y: 11 }), ctx);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.hash).toBe(beforeHash);
    expect(first.pendingMove).not.toBeNull();
    const tangent = commit(first, finishMove("a1", { x: 15, y: 11 }), ctx);
    expect(tangent.ok).toBe(true);
    if (tangent.ok) expect(findOperative(tangent.state, "a1")!.position).toEqual({ x: 15, y: 11 });

    // b1 在 (19, 11)：门打开后终点 (17, 11) 在其 control range 内（圆心距 2"）
    const nearEnemy = hatchState({ positions: { b1: { x: 19, y: 11 } } });
    const firstEnemy = mustCommit(nearEnemy, embedRep());
    const enemyHash = stateHash(firstEnemy);
    const rejected = commit(firstEnemy, finishMove("a1", { x: 17, y: 11 }), ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.hash).toBe(enemyHash);
    expect(firstEnemy.pendingMove).not.toBeNull();

    const allowed = commit(firstEnemy, finishMove("a1", { x: 15.5, y: 11 }), ctx);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.state.pendingMove).toBeNull();
      expect(findOperative(allowed.state, "a1")!.position).toEqual({ x: 15.5, y: 11 });
    }
  });
});

// ---------------------------------------------------------------------------
// 与 On Guard 打断窗口、受伤 FAQ 的交互
// ---------------------------------------------------------------------------

describe("嵌入 Operate Hatch 与 on guard 窗口（[TW] p.3, p.7；[UL] p.9）", () => {
  function guardedState(): GameState {
    return hatchState({
      patches: {
        b1: { activationState: "expended", order: "engage", onGuard: true },
      },
    });
  }

  it("第一段（Operate Hatch）后打开 on guard 窗口；窗口未处理前 finishMove 被拒；skip 后可继续", () => {
    const s = guardedState();
    const first = commit(s, embedRep(), ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.guardWindow).toBe("beta");
    expect(first.state.pendingMove).not.toBeNull();
    expect(first.state.accessPoints[0]!.status).toBe("open");

    const pendingHash = stateHash(first.state);
    const blocked = commit(first.state, finishMove("a1", { x: 15, y: 11 }), ctx);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.hash).toBe(pendingHash);
    expect(first.state.pendingMove).not.toBeNull();

    const skipped = commit(first.state, skipGuard("beta"), ctx);
    expect(skipped.ok).toBe(true);
    if (!skipped.ok) return;
    expect(skipped.state.guardWindow).toBeNull();
    expect(skipped.state.pendingMove).not.toBeNull();
    // 放弃不消耗「每次敌方激活限一次」，b1 仍在 on guard（a1 不在其 control range 内）
    expect(findOperative(skipped.state, "b1")!.onGuard).toBe(true);
    expect(skipped.state.guardInterruptUsed).toBe(false);

    const fin = commit(skipped.state, finishMove("a1", { x: 15, y: 11 }), ctx);
    expect(fin.ok).toBe(true);
    if (!fin.ok) return;
    expect(fin.state.pendingMove).toBeNull();
    expect(findOperative(fin.state, "a1")!.position).toEqual({ x: 15, y: 11 });
    // 剩余移动用完后这次 Dash/Reposition 才算完成，可再次给 on guard 机会
    expect(fin.state.guardWindow).toBe("beta");
  });

  it("Operate Hatch 后的 on guard 打断可真的执行；打断中受伤不缩减剩余移动额度（[UL] p.6, p.9）", () => {
    const mauler: Weapon = {
      id: "mauler",
      name: "Mauler",
      kind: "ranged",
      atk: 1,
      hit: 2,
      dmgNormal: 8,
      dmgCrit: 8,
      rangeIn: null,
      rules: [],
    };
    const s = hatchState({
      patches: {
        b1: {
          activationState: "expended",
          order: "engage",
          onGuard: true,
          weapons: [mauler],
        },
      },
    });
    const afterFirst = mustCommit(s, embedRep());
    expect(afterFirst.guardWindow).toBe("beta");
    expect(afterFirst.pendingMove).not.toBeNull();

    const shot = onGuardInterrupt("b1", { kind: "shoot", targetId: "a1", weaponId: "mauler" }, PARAMS);
    const found = seedSearch(afterFirst, shot, (after) => {
      const a1 = findOperative(after, "a1");
      return !!a1 && a1.woundsCurrent > 0 && isInjured(a1);
    });

    const a1 = findOperative(found.after, "a1")!;
    expect(a1.woundsCurrent).toBeGreaterThan(0);
    expect(a1.woundsCurrent).toBeLessThan(a1.woundsMax / 2);
    expect(isInjured(a1)).toBe(true);
    // 若此刻重新计算，Injured 的 Move 只有 6 - 2 = 4"
    expect(effectiveMoveIn(a1, PARAMS)).toBe(4);

    // 打断后：窗口关闭、b1 不再 on guard 且本 TP 不能反制；pendingMove 状态原样保留
    expect(found.after.guardWindow).toBeNull();
    expect(found.after.guardInterruptUsed).toBe(true);
    const b1After = findOperative(found.after, "b1")!;
    expect(b1After.onGuard).toBe(false);
    expect(b1After.cannotCounteractThisTp).toBe(true);
    expect(found.after.pendingMove).toEqual(afterFirst.pendingMove);
    expect(found.after.activeOperativeId).toBe("a1");
    expect(found.after.counteracting).toBe(false);

    // 额度在第一段开始时锁定为 6（已走 1 → 剩余 5），受伤不重算：仍可走满 5"
    const fin = commit(found.after, finishMove("a1", { x: 8.5, y: 11 }), ctx);
    expect(fin.ok).toBe(true);
    if (!fin.ok) return;
    expect(fin.step.rngDraws).toBe(0);
    expect(fin.state.pendingMove).toBeNull();
    const a1After = findOperative(fin.state, "a1")!;
    expect(a1After.position).toEqual({ x: 8.5, y: 11 });
    expect(a1After.woundsCurrent).toBe(a1.woundsCurrent);
    expect(a1After.aplSpent).toBe(2);
    expect(a1After.actionsUsed).toEqual(new Set<ActionKind>(["reposition", "operate_hatch"]));
    // 本次敌方激活已经打断过：完成后不再打开窗口
    expect(fin.state.guardWindow).toBeNull();
  });

  it("打断导致进行中移动的干员失能：pendingMove 清除、激活立即结束并交接回合", () => {
    const executioner: Weapon = {
      id: "executioner",
      name: "Executioner",
      kind: "ranged",
      atk: 1,
      hit: 2,
      dmgNormal: 20,
      dmgCrit: 20,
      rangeIn: null,
      rules: [],
    };
    const s = hatchState({
      patches: {
        b1: {
          activationState: "expended",
          order: "engage",
          onGuard: true,
          weapons: [executioner],
        },
      },
    });
    const afterFirst = mustCommit(s, embedRep());
    const shot = onGuardInterrupt("b1", { kind: "shoot", targetId: "a1", weaponId: "executioner" }, PARAMS);
    const found = seedSearch(afterFirst, shot, (after) => findOperative(after, "a1") === undefined);

    expect(found.after.pendingMove).toBeNull();
    expect(found.after.activeOperativeId).toBeNull();
    expect(found.after.activeTeam).toBe("beta"); // b2 仍 ready，轮到 beta 继续激活
    expect(found.after.guardWindow).toBeNull();
    expect(found.after.counteracting).toBe(false);
    expect(found.after.casualties).toContain("a1");
    expect(commit(found.after, finishMove("a1", { x: 15, y: 11 }), ctx).ok).toBe(false);
  });
});
