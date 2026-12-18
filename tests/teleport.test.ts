import { describe, expect, it } from "vitest";
import {
  charge,
  chooseInitiative,
  counteract,
  dash,
  deploy,
  endActivation,
  fallBack,
  reposition,
  setOrder,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import {
  cloneState,
  commit,
  enemiesInControlRange,
  enterTurningPoint,
  findOperative,
  inControlRange,
} from "../src/engine/engine";
import {
  baseTouchesTeleportPad,
  findTeleportPad,
  isOnTeleportPad,
  planTeleport,
  teleportPadControlRangeLink,
  teleportPadSpaceAvailable,
} from "../src/engine/teleport";
import type {
  Action,
  ActionKind,
  GameState,
  Operative,
  Point,
  TeleportPadFeature,
} from "../src/engine/types";
import { ctx, makeDeployedState, makeState, PARAMS } from "./fixtures";

// ---------------------------------------------------------------------------
// 测试助手与固定 pad
// ---------------------------------------------------------------------------

/** 两块遥相呼应的 teleport pad：padA 在左侧 (6,11)，padB 在右侧 (24,11)，半径 2"。 */
const PAD_A: TeleportPadFeature = { id: "padA", position: { x: 6, y: 11 }, radiusIn: 2 };
const PAD_B: TeleportPadFeature = { id: "padB", position: { x: 24, y: 11 }, radiusIn: 2 };

function withOps(
  state: GameState,
  positions: Record<string, Point> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => ({
      ...o,
      ...(positions[o.id] ? { position: { ...positions[o.id]! } } : {}),
      ...(patches[o.id] ?? {}),
    })),
  };
}

/** 默认已部署、TP2、双方各两枚干员（a1 当前激活）且带有两块 teleport pad。 */
function padState(
  positions: Record<string, Point> = {},
  patches: Record<string, Partial<Operative>> = {},
  over: Partial<GameState> = {},
): GameState {
  const base = makeDeployedState({ tp: 2, teleportPads: [PAD_A, PAD_B], ...over });
  return withOps(base, positions, patches);
}

function mustCommit(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

// ---------------------------------------------------------------------------
// 几何与参数
// ---------------------------------------------------------------------------

describe("Teleport pad 几何与参数（[TW] p.5）", () => {
  const at = (x: number, y: number, baseRadius = 1): Pick<Operative, "position" | "baseRadius"> => ({
    position: { x, y },
    baseRadius,
  });

  it("参数：fromTp = 2、clearanceIn = 2；pad 按 id 查询", () => {
    expect(PARAMS.teleportPad).toEqual({ fromTp: 2, clearanceIn: 2 });
    const s = padState();
    expect(findTeleportPad(s, "padA")).toEqual(PAD_A);
    expect(findTeleportPad(s, "nope")).toBeUndefined();
  });

  it("圆形口径：on pad = 基座圆心在 pad 圆内；base touching pad = 基座圆与 pad 圆相交/相切", () => {
    // on pad：圆心距 ≤ pad 半径 2"
    expect(isOnTeleportPad(at(6, 11), PAD_A)).toBe(true);
    expect(isOnTeleportPad(at(4, 11), PAD_A)).toBe(true); // 边界 2"
    expect(isOnTeleportPad(at(3.9, 11), PAD_A)).toBe(false);

    // touching：圆心距 ≤ pad 半径 2 + 基座半径 1 = 3"
    expect(baseTouchesTeleportPad(at(9, 11), PAD_A)).toBe(true);
    expect(baseTouchesTeleportPad(at(9.1, 11), PAD_A)).toBe(false);
    expect(baseTouchesTeleportPad(at(3, 11), PAD_A)).toBe(true);
    expect(baseTouchesTeleportPad(at(2.9, 11), PAD_A)).toBe(false);

    // 基座半径 0.5"：touching 上限 2.5"；on pad 只看圆心
    expect(baseTouchesTeleportPad(at(8.5, 11, 0.5), PAD_A)).toBe(true);
    expect(baseTouchesTeleportPad(at(8.6, 11, 0.5), PAD_A)).toBe(false);
    expect(isOnTeleportPad(at(8, 11), PAD_A)).toBe(true);
    expect(isOnTeleportPad(at(8.1, 11), PAD_A)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Pad 上的 control range 联动
// ---------------------------------------------------------------------------

describe("Teleport pad 控制范围联动（[TW] p.5）", () => {
  it("基座贴住 pad + 另一枚在 pad 上：双方视为互在 control range 内，不受 1\" 距离限制", () => {
    // a1 在 PAD_A 边界 (4,11)，b1 在另一侧基座恰贴 pad (9,11)：
    // 圆心距 5"、基座间距 3" > 1"，无 pad 规则时不在 control range 内。
    const linked = padState({ a1: { x: 4, y: 11 }, b1: { x: 9, y: 11 } });
    const a1 = findOperative(linked, "a1")!;
    const b1 = findOperative(linked, "b1")!;
    expect(isOnTeleportPad(a1, PAD_A)).toBe(true);
    expect(isOnTeleportPad(b1, PAD_A)).toBe(false);
    expect(baseTouchesTeleportPad(b1, PAD_A)).toBe(true);
    expect(teleportPadControlRangeLink(linked, a1, b1)).toBe(true);
    expect(teleportPadControlRangeLink(linked, b1, a1)).toBe(true);
    expect(inControlRange(linked, a1, b1, PARAMS.controlRangeIn)).toBe(true);
    expect(inControlRange(linked, b1, a1, PARAMS.controlRangeIn)).toBe(true);
    expect(enemiesInControlRange(linked, a1, PARAMS.controlRangeIn).map((o) => o.id)).toContain("b1");

    // 同样位置但没有 pad：基座间距 3" 超出 1" control range
    const noPads: GameState = { ...linked, teleportPads: [] };
    expect(inControlRange(noPads, a1, b1, PARAMS.controlRangeIn)).toBe(false);

    // 两枚都只是贴住 pad、无人 on pad：不触发
    const nobodyOn = padState({ a1: { x: 3, y: 11 }, b1: { x: 9, y: 11 } });
    const nA1 = findOperative(nobodyOn, "a1")!;
    const nB1 = findOperative(nobodyOn, "b1")!;
    expect(isOnTeleportPad(nA1, PAD_A)).toBe(false);
    expect(baseTouchesTeleportPad(nA1, PAD_A)).toBe(true);
    expect(teleportPadControlRangeLink(nobodyOn, nA1, nB1)).toBe(false);
    expect(inControlRange(nobodyOn, nA1, nB1, PARAMS.controlRangeIn)).toBe(false);

    // 超出贴住界限（圆心距 pad 中心 3.1" > 2 + 1）：不触发
    const notTouching = padState({ a1: { x: 6, y: 11 }, b1: { x: 10, y: 11 } });
    const tA1 = findOperative(notTouching, "a1")!;
    const tB1 = findOperative(notTouching, "b1")!;
    expect(baseTouchesTeleportPad(tB1, PAD_A)).toBe(false);
    expect(teleportPadControlRangeLink(notTouching, tA1, tB1)).toBe(false);
    expect(inControlRange(notTouching, tA1, tB1, PARAMS.controlRangeIn)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Pad 独占与普通移动/部署
// ---------------------------------------------------------------------------

describe("Teleport pad 独占与落点（[TW] p.5）", () => {
  it("同一 pad 同时只能有一名存活已部署干员；未部署或失能者不占 pad", () => {
    const s = padState({ a1: { x: 4, y: 2 }, a2: { x: 24, y: 11 } });
    expect(teleportPadSpaceAvailable(s, "a1", { x: 24, y: 11 })).toBe(false);
    expect(teleportPadSpaceAvailable(s, "a1", { x: 22.1, y: 11 })).toBe(false); // 距圆心 1.9" 仍在 pad 上
    expect(teleportPadSpaceAvailable(s, "a2", { x: 24, y: 11 })).toBe(true); // 自己不算占用
    expect(teleportPadSpaceAvailable(s, "a1", { x: 21.9, y: 11 })).toBe(true); // 距圆心 2.1" 在 pad 外

    const undeployed = withOps(s, {}, { a2: { deployed: false } });
    expect(teleportPadSpaceAvailable(undeployed, "a1", { x: 24, y: 11 })).toBe(true);
    const incapacitated = withOps(s, {}, { a2: { woundsCurrent: 0 } });
    expect(teleportPadSpaceAvailable(incapacitated, "a1", { x: 24, y: 11 })).toBe(true);
  });

  it("普通移动与部署不能落到已被占用的 pad 上；空 pad 或 pad 外可以", () => {
    // 普通 Reposition：a1 从 (20,11) 落到被 a2 占用的 PAD_B 边缘 (22,11)——
    // 与 a2 基座不重叠（距 3"），但落点 on pad 且 pad 已被占用。
    const blockedMove = padState({
      a1: { x: 20, y: 11 },
      a2: { x: 25, y: 11 },
      b1: { x: 20, y: 20 },
      b2: { x: 26, y: 20 },
    });
    expect(isOnTeleportPad(findOperative(blockedMove, "a2")!, PAD_B)).toBe(true);
    expect(commit(blockedMove, reposition("a1", { x: 22, y: 11 }, PARAMS), ctx).ok).toBe(false);

    // a2 挪出 pad 后，同一普通移动合法，且不触发传送
    const allowedMove = withOps(blockedMove, { a2: { x: 25, y: 15 } });
    const moved = commit(allowedMove, reposition("a1", { x: 22, y: 11 }, PARAMS), ctx);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const movedA1 = findOperative(moved.state, "a1")!;
    expect(movedA1.position).toEqual({ x: 22, y: 11 });
    expect(movedA1.teleportedThisActivation).toBe(false);
    expect(movedA1.aplSpent).toBe(PARAMS.apCost.reposition);

    // 部署：a1 落到被 a2 占用的 pad 上（同在 alpha 部署区且基座不重叠）被拒；a2 离开 pad 后允许
    const dropPad: TeleportPadFeature = { id: "dropPad", position: { x: 6, y: 1.5 }, radiusIn: 3 };
    const deployBase = makeState({ phase: "deploy", activeTeam: "alpha", teleportPads: [dropPad] });
    const occupied = withOps(deployBase, { a2: { x: 4.5, y: 1.5 } }, { a2: { deployed: true } });
    expect(isOnTeleportPad(findOperative(occupied, "a2")!, dropPad)).toBe(true);
    expect(commit(occupied, deploy("a1", { x: 7, y: 1.5 }), ctx).ok).toBe(false);

    const free = withOps(occupied, { a2: { x: 2, y: 1.5 } }, { a2: { deployed: true } });
    expect(isOnTeleportPad(findOperative(free, "a2")!, dropPad)).toBe(false);
    const deployed = commit(free, deploy("a1", { x: 7, y: 1.5 }), ctx);
    expect(deployed.ok).toBe(true);
    if (deployed.ok) expect(findOperative(deployed.state, "a1")!.position).toEqual({ x: 7, y: 1.5 });
  });
});

// ---------------------------------------------------------------------------
// 传送合法性：时机、pad 条件、动作类型
// ---------------------------------------------------------------------------

describe("传送合法性（[TW] p.5）", () => {
  const teleReposition = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:reposition", { teleport: true });

  it("第 fromTp 个 TP 起才可传送：默认 TP1 拒绝、TP2 允许，且 fromTp 读参数", () => {
    const tp1 = padState({ a1: { x: 6, y: 11 } }, {}, { tp: 1 });
    const before = stateHash(tp1);
    const rejected = commit(tp1, teleReposition, ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reason).toBe("illegal");
    expect(stateHash(tp1)).toBe(before);
    expect(findOperative(tp1, "a1")!.position).toEqual({ x: 6, y: 11 });
    expect(findOperative(tp1, "a1")!.aplSpent).toBe(0);

    const tp2 = padState({ a1: { x: 6, y: 11 } });
    const allowed = commit(tp2, teleReposition, ctx);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(findOperative(allowed.state, "a1")!.position).toEqual(PAD_B.position);

    // 参数可覆写：fromTp=1 时 TP1 可传；fromTp=3 时 TP2 不可传
    const earlyParams = { ...PARAMS, teleportPad: { ...PARAMS.teleportPad, fromTp: 1 } };
    expect(commit(tp1, reposition("a1", { x: 0, y: 0 }, earlyParams, "tp:early", { teleport: true }), ctx).ok).toBe(true);
    const lateParams = { ...PARAMS, teleportPad: { ...PARAMS.teleportPad, fromTp: 3 } };
    expect(commit(tp2, reposition("a1", { x: 0, y: 0 }, lateParams, "tp:late", { teleport: true }), ctx).ok).toBe(false);
  });

  it("必须在 pad 上（仅基座贴住不算）；恰好两个 pad；总是送往「另一个」pad 圆心", () => {
    const offPad = padState({ a1: { x: 3, y: 11 } });
    expect(isOnTeleportPad(findOperative(offPad, "a1")!, PAD_A)).toBe(false);
    expect(baseTouchesTeleportPad(findOperative(offPad, "a1")!, PAD_A)).toBe(true);
    expect(planTeleport(offPad, "a1", PARAMS).ok).toBe(false);
    expect(commit(offPad, teleReposition, ctx).ok).toBe(false);

    const third: TeleportPadFeature = { id: "padC", position: { x: 15, y: 11 }, radiusIn: 2 };
    for (const pads of [[], [PAD_A], [PAD_A, PAD_B, third]]) {
      const s = padState({ a1: { x: 6, y: 11 } }, {}, { teleportPads: pads });
      expect(planTeleport(s, "a1", PARAMS).ok).toBe(false);
      expect(commit(s, teleReposition, ctx).ok).toBe(false);
    }

    // pad 数组顺序不影响「另一个 pad」：a1 在 A → B，在 B → A
    const reversed = padState({ a1: { x: 6, y: 11 } }, {}, { teleportPads: [PAD_B, PAD_A] });
    const toB = commit(reversed, teleReposition, ctx);
    expect(toB.ok).toBe(true);
    if (toB.ok) expect(findOperative(toB.state, "a1")!.position).toEqual(PAD_B.position);

    const fromB = padState({ a1: { x: 24, y: 11 } });
    const toA = commit(fromB, teleReposition, ctx);
    expect(toA.ok).toBe(true);
    if (toA.ok) expect(findOperative(toA.state, "a1")!.position).toEqual(PAD_A.position);
  });

  it("Reposition 传送：to 与移动距离被忽略；1AP、无掷骰、只记 Reposition；同状态同动作结果确定", () => {
    const s = padState({ a1: { x: 5.2, y: 10.7 } });
    const beforeHash = stateHash(s);
    const r = commit(s, teleReposition, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(1);
    expect(r.step.rngDraws).toBe(0);
    expect(r.state.rng.drawn).toBe(0);

    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual(PAD_B.position); // 目标 pad 无人：set up 在 pad 圆心
    expect(a1.teleportedThisActivation).toBe(true);
    expect(a1.aplSpent).toBe(1);
    expect([...a1.actionsUsed]).toEqual(["reposition"]);
    expect(r.hash).toBe(stateHash(r.state));
    expect(r.hash).not.toBe(beforeHash);

    const r2 = commit(s, teleReposition, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
  });

  it("只有 Charge / Fall Back / Reposition 有传送变体；Dash 与普通移动仍按正常移动执行", () => {
    const s = padState({ a1: { x: 6, y: 11 } });

    const dashed = commit(s, dash("a1", { x: 8, y: 11 }, PARAMS), ctx);
    expect(dashed.ok).toBe(true);
    if (!dashed.ok) return;
    const dashedA1 = findOperative(dashed.state, "a1")!;
    expect(dashedA1.position).toEqual({ x: 8, y: 11 });
    expect(dashedA1.teleportedThisActivation).toBe(false);

    const moved = commit(s, reposition("a1", { x: 8, y: 11 }, PARAMS), ctx);
    expect(moved.ok).toBe(true);
    if (moved.ok) {
      const movedA1 = findOperative(moved.state, "a1")!;
      expect(movedA1.position).toEqual({ x: 8, y: 11 });
      expect(movedA1.teleportedThisActivation).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// 三个移动动作的传送与「仍须满足动作其他要求」
// ---------------------------------------------------------------------------

describe("Charge / Fall Back / Reposition 传送（[TW] p.5）", () => {
  const repTeleport = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:rep", { teleport: true });
  const fallTeleport = fallBack("a1", { x: 0, y: 0 }, PARAMS, "tp:fall", { teleport: true });
  const chargeTeleport = charge("a1", { x: 0, y: 0 }, PARAMS, "tp:charge", { teleport: true });

  it("Reposition：不能起始于也不能停在敌方 control range 内", () => {
    const startIn = padState({ a1: { x: 6, y: 11 }, b1: { x: 7.5, y: 11 } });
    expect(enemiesInControlRange(startIn, findOperative(startIn, "a1")!, PARAMS.controlRangeIn).map((o) => o.id)).toContain("b1");
    expect(commit(startIn, repTeleport, ctx).ok).toBe(false);

    // 终点 PAD_B 旁有敌方 b1（贴 pad 但不在 pad 上）：传送后落在敌方 control range 内
    const endIn = padState({ a1: { x: 6, y: 11 }, b1: { x: 26.5, y: 11 } });
    expect(enemiesInControlRange(endIn, findOperative(endIn, "a1")!, PARAMS.controlRangeIn)).toEqual([]);
    expect(isOnTeleportPad(findOperative(endIn, "b1")!, PAD_B)).toBe(false);
    const rejected = commit(endIn, repTeleport, ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reason).toBe("illegal");
    // 拒绝后原状态未动、未扣 AP
    expect(findOperative(endIn, "a1")!.position).toEqual({ x: 6, y: 11 });
    expect(findOperative(endIn, "a1")!.aplSpent).toBe(0);
  });

  it("Fall Back：须起始在敌方 control range 内（2AP）；传送后仍不能在敌方 control range 内", () => {
    const ok = padState({ a1: { x: 4, y: 11 }, b1: { x: 1.5, y: 11 } });
    expect(enemiesInControlRange(ok, findOperative(ok, "a1")!, PARAMS.controlRangeIn).map((o) => o.id)).toEqual(["b1"]);
    const r = commit(ok, fallTeleport, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(2);
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual(PAD_B.position);
    expect(a1.teleportedThisActivation).toBe(true);
    expect(a1.aplSpent).toBe(2);
    expect([...a1.actionsUsed]).toEqual(["fall_back"]);
    expect(enemiesInControlRange(r.state, a1, PARAMS.controlRangeIn)).toEqual([]);

    // 起始不在敌方 control range 内：不能 Fall Back，也就不能传送
    const startOut = padState({ a1: { x: 6, y: 11 } });
    expect(commit(startOut, fallTeleport, ctx).ok).toBe(false);

    // 传送后终点 PAD_B 旁有另一名敌方 b2：仍在敌方 control range 内，不能完成
    const endIn = padState({ a1: { x: 4, y: 11 }, b1: { x: 1.5, y: 11 }, b2: { x: 26.5, y: 11 } });
    expect(enemiesInControlRange(endIn, findOperative(endIn, "a1")!, PARAMS.controlRangeIn).map((o) => o.id)).toEqual(["b1"]);
    expect(commit(endIn, fallTeleport, ctx).ok).toBe(false);
  });

  it("Charge：须 Engage、未减费 Breach、起始不在敌方 control range 内（1AP）；最终必须处于敌方 control range 内", () => {
    const ok = padState({ a1: { x: 6, y: 11 }, b1: { x: 26.5, y: 11 } });
    expect(isOnTeleportPad(findOperative(ok, "b1")!, PAD_B)).toBe(false);
    expect(baseTouchesTeleportPad(findOperative(ok, "b1")!, PAD_B)).toBe(true);
    expect(enemiesInControlRange(ok, findOperative(ok, "a1")!, PARAMS.controlRangeIn)).toEqual([]);

    const r = commit(ok, chargeTeleport, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(1);
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual(PAD_B.position);
    expect(a1.teleportedThisActivation).toBe(true);
    expect(a1.aplSpent).toBe(1);
    expect([...a1.actionsUsed]).toEqual(["charge"]);
    expect(enemiesInControlRange(r.state, a1, PARAMS.controlRangeIn).map((o) => o.id)).toContain("b1");

    // 终点不在敌方 control range 内（没有敌人靠近 PAD_B）→ 不能传送
    const noEnemyAtDest = padState({ a1: { x: 6, y: 11 } });
    expect(commit(noEnemyAtDest, chargeTeleport, ctx).ok).toBe(false);

    // 敌方 b1 原本在 PAD_B 上：交换后 b1 被送去 PAD_A，终点没有敌人 → 不能 Charge 传送
    const enemyOnPad = padState({ a1: { x: 6, y: 11 }, b1: { x: 24, y: 11 } });
    expect(commit(enemyOnPad, chargeTeleport, ctx).ok).toBe(false);

    // 目标 pad 有敌方 b1、旁边另有敌方 b2：交换后 a1 落在 b1 原位且在 b2 control range 内 → 可以
    const swapOk = padState({ a1: { x: 5.5, y: 11 }, b1: { x: 24.5, y: 11 }, b2: { x: 26.5, y: 11 } });
    const rs = commit(swapOk, chargeTeleport, ctx);
    expect(rs.ok).toBe(true);
    if (rs.ok) {
      const actor = findOperative(rs.state, "a1")!;
      const swapped = findOperative(rs.state, "b1")!;
      expect(actor.position).toEqual({ x: 24.5, y: 11 });
      expect(swapped.position).toEqual({ x: 5.5, y: 11 });
      expect(actor.teleportedThisActivation).toBe(true);
      expect(swapped.teleportedThisActivation).toBe(false);
    }

    // 起始在敌方 control range 内不能 Charge（b1 在 pad 外侧，不与 PAD_A 冲突）
    const startIn = padState({ a1: { x: 6, y: 11 }, b1: { x: 3.5, y: 11 }, b2: { x: 26.5, y: 11 } });
    expect(commit(startIn, chargeTeleport, ctx).ok).toBe(false);

    // Conceal order 不能 Charge
    const conceal = padState({ a1: { x: 6, y: 11 }, b1: { x: 26.5, y: 11 } }, { a1: { order: "conceal" } });
    expect(commit(conceal, chargeTeleport, ctx).ok).toBe(false);

    // 减费 Breach 之后本次激活不能 Charge（[TW] p.4）
    const afterBreach = padState(
      { a1: { x: 6, y: 11 }, b1: { x: 26.5, y: 11 } },
      { a1: { breachAtReducedCost: true } },
    );
    expect(commit(afterBreach, chargeTeleport, ctx).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 目标 pad 有人时的互换
// ---------------------------------------------------------------------------

describe("传送时的互换（[TW] p.5）", () => {
  const tele = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:swap", { teleport: true });

  it("目标 pad 有友方：两者精确互换位置；被换者不算传送、不记传送限次", () => {
    const a1Pos = { x: 5.2, y: 10.7 };
    const a2Pos = { x: 24.8, y: 11.3 };
    const s = padState({ a1: a1Pos, a2: a2Pos });
    expect(isOnTeleportPad(findOperative(s, "a1")!, PAD_A)).toBe(true);
    expect(isOnTeleportPad(findOperative(s, "a2")!, PAD_B)).toBe(true);

    const r = commit(s, tele, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a1 = findOperative(r.state, "a1")!;
    const a2 = findOperative(r.state, "a2")!;
    expect(a1.position).toEqual(a2Pos);
    expect(a2.position).toEqual(a1Pos);
    expect(a1.teleportedThisActivation).toBe(true);
    expect(a2.teleportedThisActivation).toBe(false);
    expect(isOnTeleportPad(a1, PAD_B)).toBe(true);
    expect(isOnTeleportPad(a2, PAD_A)).toBe(true);
    expect(r.state.rng.drawn).toBe(0);
  });

  it("目标 pad 有敌方：确定性互换；被换敌方按 set up 清除 onGuard，不触发 on guard 窗口", () => {
    const a1Pos = { x: 5.5, y: 11 };
    const b1Pos = { x: 24.5, y: 11 };
    const s = padState({ a1: a1Pos, b1: b1Pos }, { b1: { onGuard: true } });
    const beforeHash = stateHash(s);

    const r = commit(s, tele, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a1 = findOperative(r.state, "a1")!;
    const b1 = findOperative(r.state, "b1")!;
    expect(a1.position).toEqual(b1Pos);
    expect(b1.position).toEqual(a1Pos);
    expect(a1.teleportedThisActivation).toBe(true);
    expect(b1.teleportedThisActivation).toBe(false);
    expect(b1.onGuard).toBe(false); // set up 后不再 on guard
    expect(r.state.guardWindow).toBeNull(); // 因此不打开敌方 on guard 打断窗口
    expect(r.state.activeOperativeId).toBe("a1");
    expect(r.hash).toBe(stateHash(r.state));
    expect(r.hash).not.toBe(beforeHash);

    const r2 = commit(s, tele, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.hash).toBe(r.hash);
  });

  it("非法原始状态（出发或目标 pad 上不止一人）不能传送", () => {
    const twoOnStart = padState({ a1: { x: 6, y: 11 }, a2: { x: 7, y: 11 } });
    expect(isOnTeleportPad(findOperative(twoOnStart, "a2")!, PAD_A)).toBe(true);
    expect(planTeleport(twoOnStart, "a1", PARAMS).ok).toBe(false);
    expect(commit(twoOnStart, tele, ctx).ok).toBe(false);

    const twoOnDest = padState({ a1: { x: 6, y: 11 }, a2: { x: 24, y: 11 }, b1: { x: 25, y: 11 } });
    expect(isOnTeleportPad(findOperative(twoOnDest, "a2")!, PAD_B)).toBe(true);
    expect(isOnTeleportPad(findOperative(twoOnDest, "b1")!, PAD_B)).toBe(true);
    expect(planTeleport(twoOnDest, "a1", PARAMS).ok).toBe(false);
    expect(commit(twoOnDest, tele, ctx).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 每激活限一次传送与重置
// ---------------------------------------------------------------------------

describe("传送限次与重置（[TW] p.5）", () => {
  const tele = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:limit", { teleport: true });

  it("同一激活不能传送两次；即使清空动作台账并允许重复动作，仍因限次被拒且状态不变", () => {
    const s = padState({ a1: { x: 6, y: 11 } });
    const first = mustCommit(s, tele);
    expect(findOperative(first, "a1")!.teleportedThisActivation).toBe(true);
    expect(planTeleport(first, "a1", PARAMS).ok).toBe(false);
    expect(tele.canExecute(first, ctx)).toBe(false);

    const rearmed: GameState = {
      ...first,
      operatives: first.operatives.map((o) =>
        o.id === "a1"
          ? {
              ...o,
              aplSpent: 0,
              actionsUsed: new Set<ActionKind>(),
              repeatExceptions: new Set<ActionKind>(["reposition"]),
            }
          : o,
      ),
    };
    const beforeHash = stateHash(rearmed);
    const rejected = commit(rearmed, tele, ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe("illegal");
      expect(rejected.hash).toBe(beforeHash);
    }
    expect(findOperative(rearmed, "a1")!.position).toEqual(PAD_B.position);
    expect(findOperative(rearmed, "a1")!.aplSpent).toBe(0);
  });

  it("endActivation 清除标记；下一次激活的 setOrder 清零并允许再次传送", () => {
    const first = mustCommit(padState({ a1: { x: 6, y: 11 } }), tele);
    expect(findOperative(first, "a1")!.teleportedThisActivation).toBe(true);

    const ended = mustCommit(first, endActivation("a1"));
    const endedA1 = findOperative(ended, "a1")!;
    expect(endedA1.activationState).toBe("expended");
    expect(endedA1.teleportedThisActivation).toBe(false);
    expect(ended.activeTeam).toBe("beta");

    // 下一新激活：a1 翻回 ready 且未选 order；故意保留 flag=true 验证 setOrder 清零
    const beforeOrder = padState(
      { a1: { x: 6, y: 11 } },
      {
        a1: {
          activationState: "ready",
          activationStarted: false,
          order: null,
          teleportedThisActivation: true,
          actionsUsed: new Set<ActionKind>(["reposition"]),
        },
      },
      { activeOperativeId: null, activeTeam: "alpha" },
    );
    const started = mustCommit(beforeOrder, setOrder("a1", "engage"));
    const startedA1 = findOperative(started, "a1")!;
    expect(startedA1.teleportedThisActivation).toBe(false);
    expect(startedA1.activationStarted).toBe(true);
    expect(startedA1.order).toBe("engage");
    expect(startedA1.actionsUsed.size).toBe(0);

    const again = commit(
      started,
      reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:limit-again", { teleport: true }),
      ctx,
    );
    expect(again.ok).toBe(true);
    if (again.ok) expect(findOperative(again.state, "a1")!.position).toEqual(PAD_B.position);
  });

  it("counteract 清除旧激活标记；1AP 反制中可传送一次（免费、不记 AP/动作台账，旧台账保留）", () => {
    const s = padState(
      { a1: { x: 6, y: 11 } },
      {
        a1: {
          activationState: "expended",
          activationStarted: false,
          order: "engage",
          onGuard: true,
          teleportedThisActivation: true,
          actionsUsed: new Set<ActionKind>(["shoot"]),
        },
        a2: { activationState: "expended", activationStarted: false, counteractedThisTp: true },
        b1: { activationState: "ready", activationStarted: false },
        b2: { activationState: "ready", activationStarted: false },
      },
      { activeOperativeId: null, activeTeam: "alpha" },
    );
    const started = mustCommit(s, counteract("a1"));
    expect(started.counteracting).toBe(true);
    expect(findOperative(started, "a1")!.teleportedThisActivation).toBe(false);

    const r = commit(
      started,
      reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:limit-counter", { teleport: true }),
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.cost.ap).toBe(1); // 回放步记录解析后的 1AP
    const a1 = findOperative(r.state, "a1")!;
    expect(a1.position).toEqual(PAD_B.position);
    expect(a1.teleportedThisActivation).toBe(true);
    expect(a1.counteractedThisTp).toBe(true);
    expect(a1.onGuard).toBe(false);
    expect(a1.aplSpent).toBe(0);
    // 反制不写入激活动作台账：旧激活留下的 shoot 记录保持原样，未追加 reposition
    expect([...a1.actionsUsed]).toEqual(["shoot"]);
    expect(r.state.counteracting).toBe(false);
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.activeTeam).toBe("beta");
  });

  it("新 TP 开始（enterTurningPoint）与 Strategy phase Ready step（chooseInitiative）都重置限次", () => {
    const first = mustCommit(padState({ a1: { x: 6, y: 11 } }), tele);
    expect(findOperative(first, "a1")!.teleportedThisActivation).toBe(true);

    const nextTp = cloneState(first);
    enterTurningPoint(nextTp, 3);
    expect(nextTp.tp).toBe(3);
    expect(findOperative(nextTp, "a1")!.teleportedThisActivation).toBe(false);

    const strategy: GameState = {
      ...first,
      tp: 3,
      subPhase: "strategy",
      strategyStep: "decide",
      initiativeDecider: "alpha",
      activeTeam: "alpha",
      activeOperativeId: null,
      operatives: first.operatives.map((o) =>
        o.id === "a1" ? { ...o, teleportedThisActivation: true } : o,
      ),
    };
    const chosen = mustCommit(strategy, chooseInitiative("alpha", "alpha", PARAMS));
    expect(chosen.tp).toBe(3);
    expect(chosen.subPhase).toBe("strategy");
    expect(findOperative(chosen, "a1")!.teleportedThisActivation).toBe(false);
  });
});



