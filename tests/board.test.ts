import { describe, expect, it } from "vitest";
import {
  charge,
  dash,
  fallBack,
  finishMove,
  reposition,
} from "../src/engine/actions";
import { circleFitsOnBoard, pointOnBoard } from "../src/engine/board";
import { stateHash } from "../src/engine/canonical";
import { commit, findOperative } from "../src/engine/engine";
import { planTeleport } from "../src/engine/teleport";
import type { GameState, Point, TeleportPadFeature } from "../src/engine/types";
import { previewMove, pointOnBoard as uiPointOnBoard } from "../src/ui/engineBridge";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";

/**
 * Stage 17（M9 打磨）：引擎层棋盘边界统一（§18.6）。
 *
 * [LR] p.1：killzone 为 30" × 22" 棋盘。已部署/移动后的基座必须完全位于棋盘矩形内
 * （允许与棋盘边相切）。引擎动作与界面预览共用 src/engine/board.ts 的同一几何口径。
 */

function placed(
  positions: Record<string, Point>,
  over: Partial<GameState> = {},
): GameState {
  const base = makeDeployedState(over);
  return {
    ...base,
    operatives: base.operatives.map((o) =>
      positions[o.id] ? { ...o, position: { ...positions[o.id]! } } : o,
    ),
  };
}

describe("棋盘边界几何（[LR] p.1：30\" × 22\"）", () => {
  it("pointOnBoard：含边界、拒绝越界与非有限坐标；界面桥接重导出同一函数", () => {
    expect(pointOnBoard({ x: 0, y: 0 }, PARAMS)).toBe(true);
    expect(pointOnBoard({ x: 30, y: 22 }, PARAMS)).toBe(true);
    expect(pointOnBoard({ x: 15, y: 11 }, PARAMS)).toBe(true);
    expect(pointOnBoard({ x: -0.01, y: 0 }, PARAMS)).toBe(false);
    expect(pointOnBoard({ x: 30.01, y: 22 }, PARAMS)).toBe(false);
    expect(pointOnBoard({ x: 15, y: 22.01 }, PARAMS)).toBe(false);
    expect(pointOnBoard({ x: Number.NaN, y: 5 }, PARAMS)).toBe(false);
    expect(uiPointOnBoard({ x: 30, y: 22 }, PARAMS)).toBe(true);
    expect(uiPointOnBoard).toBe(pointOnBoard);
  });

  it("circleFitsOnBoard：四周允许相切、内侧 0.01 越界即拒绝，非法半径/坐标拒绝", () => {
    // 半径 1"：圆心允许范围 x ∈ [1, 29]、y ∈ [1, 21]
    expect(circleFitsOnBoard({ x: 1, y: 1 }, 1, PARAMS)).toBe(true);
    expect(circleFitsOnBoard({ x: 29, y: 21 }, 1, PARAMS)).toBe(true);
    expect(circleFitsOnBoard({ x: 15, y: 11 }, 1, PARAMS)).toBe(true);

    expect(circleFitsOnBoard({ x: 0.99, y: 1 }, 1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 29.01, y: 21 }, 1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 1, y: 0.99 }, 1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 29, y: 21.01 }, 1, PARAMS)).toBe(false);

    // 半径 0.5"：贴边 0.5" / 29.5"、21.5" 合法，再外一点拒绝
    expect(circleFitsOnBoard({ x: 0.5, y: 11 }, 0.5, PARAMS)).toBe(true);
    expect(circleFitsOnBoard({ x: 0.49, y: 11 }, 0.5, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 29.5, y: 21.5 }, 0.5, PARAMS)).toBe(true);
    expect(circleFitsOnBoard({ x: 0, y: 0 }, 0, PARAMS)).toBe(true);

    expect(circleFitsOnBoard({ x: Number.NaN, y: 11 }, 1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 15, y: Number.POSITIVE_INFINITY }, 1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 15, y: 11 }, -1, PARAMS)).toBe(false);
    expect(circleFitsOnBoard({ x: 15, y: 11 }, Number.NaN, PARAMS)).toBe(false);
  });
});

describe("引擎动作统一执行棋盘边界（previously 仅界面 previewMove 拦截）", () => {
  it("Reposition：出界落点 canExecute=false 且不改状态/不扣 AP；贴边相切合法", () => {
    const s = placed({ a1: { x: 2, y: 11 } });
    const before = stateHash(s);

    const bad = reposition("a1", { x: 0.5, y: 11 }, PARAMS);
    expect(bad.canExecute(s, ctx)).toBe(false);
    const rBad = commit(s, bad, ctx);
    expect(rBad.ok).toBe(false);
    if (!rBad.ok) expect(rBad.reason).toBe("illegal");
    expect(stateHash(s)).toBe(before);
    expect(findOperative(s, "a1")!.aplSpent).toBe(0);

    const good = reposition("a1", { x: 1, y: 11 }, PARAMS);
    expect(good.canExecute(s, ctx)).toBe(true);
    const rGood = commit(s, good, ctx);
    expect(rGood.ok).toBe(true);
    if (rGood.ok) {
      expect(findOperative(rGood.state, "a1")!.position).toEqual({ x: 1, y: 11 });
      expect(rGood.step.cost.ap).toBe(1);
    }
  });

  it("Reposition 纵向边界：底部 y=22 同样拒绝基座越界（圆心 21.5 半径 1）", () => {
    const s = placed({ a1: { x: 15, y: 19 } });
    expect(reposition("a1", { x: 15, y: 21.5 }, PARAMS).canExecute(s, ctx)).toBe(false);
    expect(commit(s, reposition("a1", { x: 15, y: 21.5 }, PARAMS), ctx).ok).toBe(false);
    const good = reposition("a1", { x: 15, y: 21 }, PARAMS);
    expect(good.canExecute(s, ctx)).toBe(true);
    expect(commit(s, good, ctx).ok).toBe(true);
  });

  it("Dash：出界拒绝，相切合法", () => {
    const s = placed({ a1: { x: 2, y: 11 } });
    expect(dash("a1", { x: 0.5, y: 11 }, PARAMS).canExecute(s, ctx)).toBe(false);
    expect(commit(s, dash("a1", { x: 0.5, y: 11 }, PARAMS), ctx).ok).toBe(false);
    const good = dash("a1", { x: 1, y: 11 }, PARAMS);
    expect(good.canExecute(s, ctx)).toBe(true);
    const r = commit(s, good, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(findOperative(r.state, "a1")!.position).toEqual({ x: 1, y: 11 });
  });

  it("Fall Back：出界拒绝（即使已脱离敌方 control range），相切合法", () => {
    // a1(2,11) 与 b1(2,14) 基座间距 1" → a1 起始在敌方 control range 内
    const s = placed({ a1: { x: 2, y: 11 }, b1: { x: 2, y: 14 } });

    const bad = fallBack("a1", { x: 0.5, y: 11 }, PARAMS);
    expect(bad.canExecute(s, ctx)).toBe(false);
    expect(commit(s, bad, ctx).ok).toBe(false);

    const good = fallBack("a1", { x: 1, y: 11 }, PARAMS);
    expect(good.canExecute(s, ctx)).toBe(true);
    const r = commit(s, good, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(findOperative(r.state, "a1")!.position).toEqual({ x: 1, y: 11 });
  });

  it("Charge：出界落点拒绝（即使满足距离且能进入敌方 control range），相切合法", () => {
    // a1(3,11) 起始距 b1(0.5,13.8) 约 3.75"（> 3"，不在 control range 内）
    // 落点 (0.5,11) 距 b1 2.8"（基座间距 0.8" ≤ 1"），但圆心 x=0.5 使基座超出棋盘。
    // 相切落点 (1,11) 距 b1 约 2.84"（基座间距 0.84" ≤ 1"）合法。
    const s = placed({ a1: { x: 3, y: 11 }, b1: { x: 0.5, y: 13.8 } });

    const bad = charge("a1", { x: 0.5, y: 11 }, PARAMS);
    expect(bad.canExecute(s, ctx)).toBe(false);
    expect(commit(s, bad, ctx).ok).toBe(false);

    const good = charge("a1", { x: 1, y: 11 }, PARAMS);
    expect(good.canExecute(s, ctx)).toBe(true);
    const r = commit(s, good, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(findOperative(r.state, "a1")!.position).toEqual({ x: 1, y: 11 });
  });

  it("finish_move：剩余移动同样受棋盘边界约束，出界拒绝、相切合法", () => {
    const s = placed({ a1: { x: 2, y: 11 } });
    const pending: GameState = {
      ...s,
      pendingMove: { actorId: "a1", kind: "reposition", allowanceIn: 6, movedIn: 2 },
    };
    const before = stateHash(pending);

    const bad = finishMove("a1", { x: 0.5, y: 11 });
    const rBad = commit(pending, bad, ctx);
    expect(rBad.ok).toBe(false);
    if (!rBad.ok) expect(rBad.reason).toBe("illegal");
    // 拒绝后 pendingMove 仍在、原状态哈希不变
    expect(pending.pendingMove).not.toBeNull();
    expect(stateHash(pending)).toBe(before);

    const good = finishMove("a1", { x: 1, y: 11 });
    const r = commit(pending, good, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(findOperative(r.state, "a1")!.position).toEqual({ x: 1, y: 11 });
      expect(r.state.pendingMove).toBeNull();
    }
  });

  it("Teleport：目标 pad 圆心使基座越界时 planTeleport 与传送动作拒绝；贴边相切允许", () => {
    const sourcePad: TeleportPadFeature = {
      id: "src",
      position: { x: 6, y: 11 },
      radiusIn: 2,
    };
    const edgePad: TeleportPadFeature = {
      id: "edge",
      position: { x: 0.5, y: 11 },
      radiusIn: 2,
    };
    const tangentPad: TeleportPadFeature = {
      id: "edge",
      position: { x: 1, y: 11 },
      radiusIn: 2,
    };

    const bad = placed(
      { a1: { x: 6, y: 11 } },
      { tp: 2, teleportPads: [sourcePad, edgePad] },
    );
    const plan = planTeleport(bad, "a1", PARAMS);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toMatch(/超出棋盘边界/);
    const tpBad = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:bad", { teleport: true });
    expect(tpBad.canExecute(bad, ctx)).toBe(false);
    const rBad = commit(bad, tpBad, ctx);
    expect(rBad.ok).toBe(false);
    if (!rBad.ok) expect(rBad.reason).toBe("illegal");
    expect(findOperative(bad, "a1")!.position).toEqual({ x: 6, y: 11 });

    const good = placed(
      { a1: { x: 6, y: 11 } },
      { tp: 2, teleportPads: [sourcePad, tangentPad] },
    );
    const planOk = planTeleport(good, "a1", PARAMS);
    expect(planOk.ok).toBe(true);
    if (planOk.ok) expect(planOk.actorDestination).toEqual({ x: 1, y: 11 });
    const tpGood = reposition("a1", { x: 0, y: 0 }, PARAMS, "tp:good", { teleport: true });
    const rGood = commit(good, tpGood, ctx);
    expect(rGood.ok).toBe(true);
    if (rGood.ok) {
      expect(findOperative(rGood.state, "a1")!.position).toEqual({ x: 1, y: 11 });
    }
  });

  it("界面 previewMove 与引擎动作口径一致：出界原因相同、都不合法；贴边都合法", () => {
    const s = placed({ a1: { x: 2, y: 11 } });
    const badPreview = previewMove(s, "a1", "reposition", { x: 0.5, y: 11 }, PARAMS);
    expect(badPreview.legal).toBe(false);
    expect(badPreview.reason).toBe("基座超出棋盘边界");
    expect(badPreview.action).toBeNull();
    expect(reposition("a1", { x: 0.5, y: 11 }, PARAMS).canExecute(s, ctx)).toBe(false);

    const goodPreview = previewMove(s, "a1", "reposition", { x: 1, y: 11 }, PARAMS);
    expect(goodPreview.legal).toBe(true);
    expect(goodPreview.action).not.toBeNull();
    expect(reposition("a1", { x: 1, y: 11 }, PARAMS).canExecute(s, ctx)).toBe(true);
  });
});
