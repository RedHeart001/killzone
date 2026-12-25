import { describe, expect, it } from "vitest";
import {
  DEFAULT_PITCH,
  DEFAULT_YAW,
  FALLBACK_HEIGHT,
  FALLBACK_WIDTH,
  FULL_FIT_HEIGHT_IN,
  FULL_FIT_MARGIN,
  MAX_DISTANCE,
  MAX_PITCH,
  MIN_DISTANCE,
  MIN_PITCH,
  arenaSignature,
  boardWorldCorners,
  buildDefaultRig,
  buildFocusRig,
  buildFullRig,
  cameraPositionForRig,
  clientToGroundInch,
  clientToNdc,
  fullDistanceForArena,
  groundPointFromNdc,
  inchToWorldPoint,
  normalizeAngle,
  normalizeWheelDelta,
  orbitRig,
  panRig,
  pickFocusPoint,
  polygonCentroid,
  polygonWorldVertices,
  projectWorldToNdc,
  shapePointToWorldXZ,
  shapePointsForOutline,
  worldToInchPoint,
  zoomRig,
} from "../src/ui/eliminationBoard3DMath";
import { createNeutralDuelArena } from "../src/data/duelArena";

const ARENA = createNeutralDuelArena();
const EXTENTS = { widthIn: ARENA.widthIn, depthIn: ARENA.depthIn };
const ASPECT = 900 / 660;

describe("英寸 ↔ Three 世界坐标", () => {
  it("中心与四角映射：x→右、y 英寸→朝近端(+Z)、高度→Y", () => {
    expect(inchToWorldPoint({ x: 15, y: 11 }, EXTENTS)).toEqual({ x: 0, y: 0, z: 0 });
    expect(inchToWorldPoint({ x: 0, y: 0 }, EXTENTS)).toEqual({ x: -15, y: 0, z: 11 });
    expect(inchToWorldPoint({ x: 30, y: 22 }, EXTENTS)).toEqual({ x: 15, y: 0, z: -11 });
    expect(inchToWorldPoint({ x: 22, y: 5 }, EXTENTS, 2.5)).toEqual({ x: 7, y: 2.5, z: 6 });
  });

  it("worldToInchPoint 是逆映射，任意点往返误差可忽略", () => {
    for (const p of [{ x: 0, y: 0 }, { x: 29.4, y: 3.25 }, { x: 12.7, y: 21.9 }, { x: 17.4, y: 10.6 }]) {
      const w = inchToWorldPoint(p, EXTENTS, 1.3);
      const back = worldToInchPoint(w, EXTENTS);
      expect(back.x).toBeCloseTo(p.x, 10);
      expect(back.y).toBeCloseTo(p.y, 10);
    }
  });

  it("boardWorldCorners 是四个棋盘角（世界坐标）", () => {
    const corners = boardWorldCorners(EXTENTS);
    expect(corners).toHaveLength(4);
    expect(corners[0]).toEqual({ x: -15, y: 0, z: 11 });
    expect(corners[2]).toEqual({ x: 15, y: 0, z: -11 });
  });
});

describe("轨道相机", () => {
  const base = buildDefaultRig(EXTENTS, ASPECT);

  it("默认相机在棋盘上方、目标居中，距离足以看到全桌", () => {
    expect(base.target).toEqual({ x: 0, y: 0, z: 0 });
    expect(base.yaw).toBe(DEFAULT_YAW);
    expect(base.pitch).toBe(DEFAULT_PITCH);
    const pos = cameraPositionForRig(base);
    expect(pos.y).toBeGreaterThan(8);
    expect(pos.z).toBeGreaterThan(0);
    expect(pos.x).toBeCloseTo(0, 9);
  });

  it("cameraPositionForRig 随 yaw/pitch 改变，保持到 target 的距离", () => {
    const rig = { target: { x: 1, y: 0, z: 2 }, distance: 12, yaw: Math.PI / 2, pitch: Math.PI / 4, fov: 42 };
    const pos = cameraPositionForRig(rig);
    expect(pos.x).toBeCloseTo(1 + 12 * Math.cos(Math.PI / 4), 9);
    expect(pos.y).toBeCloseTo(12 * Math.sin(Math.PI / 4), 9);
    expect(pos.z).toBeCloseTo(2, 9);
    const d = Math.hypot(pos.x - rig.target.x, pos.y - rig.target.y, pos.z - rig.target.z);
    expect(d).toBeCloseTo(rig.distance, 9);
  });

  it("默认全桌取景：地面角与障碍最高顶角都落在 NDC 边距内", () => {
    for (const corner of [...boardWorldCorners(EXTENTS, 0), ...boardWorldCorners(EXTENTS, FULL_FIT_HEIGHT_IN)]) {
      const ndc = projectWorldToNdc(base, ASPECT, corner);
      expect(Math.abs(ndc.x)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
      expect(Math.abs(ndc.y)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
    }
  });

  it("fullDistanceForArena 给出能容纳全桌的最小距离（缩小一点就超边距）", () => {
    const fitted = fullDistanceForArena(EXTENTS, ASPECT);
    expect(fitted).toBeCloseTo(base.distance, 9);
    expect(fitted).toBeGreaterThan(MIN_DISTANCE);
    expect(fitted).toBeLessThan(MAX_DISTANCE);
    const tighter = fullDistanceForArena(EXTENTS, ASPECT, DEFAULT_YAW, DEFAULT_PITCH, 42, FULL_FIT_MARGIN * 0.8);
    expect(tighter).toBeGreaterThan(fitted);
  });

  it("竖屏窄画布会自动拉远以容纳全桌", () => {
    const wide = buildDefaultRig(EXTENTS, 16 / 9);
    const narrow = buildDefaultRig(EXTENTS, 3 / 4);
    expect(narrow.distance).toBeGreaterThan(wide.distance);
    for (const corner of boardWorldCorners(EXTENTS, FULL_FIT_HEIGHT_IN)) {
      const ndc = projectWorldToNdc(narrow, 3 / 4, corner);
      expect(Math.abs(ndc.x)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
      expect(Math.abs(ndc.y)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
    }
  });

  it("buildFullRig 保留用户朝向并重新适配距离", () => {
    const rig = buildFullRig(EXTENTS, ASPECT, 0.6, 0.75);
    expect(rig.target).toEqual({ x: 0, y: 0, z: 0 });
    expect(rig.yaw).toBe(0.6);
    expect(rig.pitch).toBe(0.75);
    for (const corner of boardWorldCorners(EXTENTS, FULL_FIT_HEIGHT_IN)) {
      const ndc = projectWorldToNdc(rig, ASPECT, corner);
      expect(Math.abs(ndc.x)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
      expect(Math.abs(ndc.y)).toBeLessThanOrEqual(FULL_FIT_MARGIN + 1e-6);
    }
  });

  it("orbitRig：左右拖改 yaw，上下拖改 pitch，pitch 被夹在安全俯角内", () => {
    const yawed = orbitRig(base, 100, 0);
    expect(yawed.yaw).toBeLessThan(base.yaw);
    expect(yawed.pitch).toBe(base.pitch);
    expect(yawed.distance).toBe(base.distance);
    expect(orbitRig(base, 0, 50).pitch).toBeGreaterThan(base.pitch);
    expect(orbitRig(base, 0, -100000).pitch).toBe(MIN_PITCH);
    expect(orbitRig(base, 0, 100000).pitch).toBe(MAX_PITCH);
    for (const dx of [1e5, -1e5, 3e6, -7e9]) {
      expect(Math.abs(orbitRig(base, dx, 0).yaw)).toBeLessThanOrEqual(Math.PI);
    }
  });

  it("normalizeAngle 折到 (-π, π]", () => {
    expect(normalizeAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(2 * Math.PI + 0.1)).toBeCloseTo(0.1, 12);
    expect(normalizeAngle(-2 * Math.PI - 0.1)).toBeCloseTo(-0.1, 12);
    expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
  });

  it("zoomRig：滚轮放大/缩小，夹在距离上下限；deltaMode 归一化", () => {
    expect(zoomRig(base, 0).distance).toBeCloseTo(base.distance, 12);
    expect(zoomRig(base, 100).distance).toBeGreaterThan(base.distance);
    expect(zoomRig(base, -100).distance).toBeLessThan(base.distance);
    expect(zoomRig(base, 1e8).distance).toBe(MAX_DISTANCE);
    expect(zoomRig(base, -1e8).distance).toBe(MIN_DISTANCE);
    expect(normalizeWheelDelta(3, 1)).toBe(48);
    expect(normalizeWheelDelta(2, 2)).toBe(200);
    expect(normalizeWheelDelta(100, 0)).toBe(100);
  });

  it("panRig：画面跟手（拖右→target 左移；拖下→target 朝远端）且限制在棋盘附近", () => {
    const tiny = panRig(base, 10, 0, 660, EXTENTS);
    const expected = (10 * 2 * base.distance * Math.tan((base.fov * Math.PI) / 360)) / 660;
    expect(tiny.target.x).toBeCloseTo(-expected, 9);
    expect(tiny.target.z).toBe(0);
    expect(tiny.target.y).toBe(0);
    const down = panRig(base, 0, 10, 660, EXTENTS);
    expect(down.target.z).toBeLessThan(0);
    expect(down.target.x).toBe(0);
    expect(panRig(base, 1e7, 0, 660, EXTENTS).target.x).toBeCloseTo(-(EXTENTS.widthIn / 2 + 2), 9);
    expect(panRig(base, 0, 1e7, 660, EXTENTS).target.z).toBeCloseTo(-(EXTENTS.depthIn / 2 + 2), 9);
    expect(panRig(base, -1e7, -1e7, 660, EXTENTS).target.x).toBeCloseTo(EXTENTS.widthIn / 2 + 2, 9);
  });
});

describe("射线拾取：屏幕 → 地面英寸", () => {
  const rig = buildDefaultRig(EXTENTS, ASPECT);

  it("视线中心正对棋盘中心", () => {
    const center = groundPointFromNdc(rig, ASPECT, 0, 0, EXTENTS);
    expect(center).not.toBeNull();
    expect(center!.x).toBeCloseTo(15, 4);
    expect(center!.y).toBeCloseTo(11, 4);
  });

  it("屏幕上/下对应远端/近端", () => {
    const top = groundPointFromNdc(rig, ASPECT, 0, 0.8, EXTENTS)!;
    const bottom = groundPointFromNdc(rig, ASPECT, 0, -0.8, EXTENTS)!;
    expect(top.y).toBeGreaterThan(11);
    expect(bottom.y).toBeLessThan(11);
    expect(top.x).toBeCloseTo(15, 4);
    expect(bottom.x).toBeCloseTo(15, 4);
  });

  it("任意地面点投影到 NDC 后再拾取，能回到原英寸点", () => {
    for (const p of [{ x: 15, y: 11 }, { x: 22, y: 5 }, { x: 3.2, y: 19.7 }, { x: 0, y: 22 }]) {
      const ndc = projectWorldToNdc(rig, ASPECT, inchToWorldPoint(p, EXTENTS));
      const back = groundPointFromNdc(rig, ASPECT, ndc.x, ndc.y, EXTENTS)!;
      expect(back.x).toBeCloseTo(p.x, 3);
      expect(back.y).toBeCloseTo(p.y, 3);
    }
  });

  it("棋盘外的地面也会被命中（同 2D 语义，由引擎判断合法性）", () => {
    const outside = groundPointFromNdc(rig, ASPECT, 0.99, -0.2, EXTENTS);
    expect(outside).not.toBeNull();
    expect(outside!.x > EXTENTS.widthIn || outside!.y < 0).toBe(true);
  });

  it("clientToNdc 用 rect 计算 NDC；rect 为零时退回 900×660", () => {
    const rect = { left: 100, top: 50, width: 900, height: 660 };
    const center = clientToNdc(550, 380, rect);
    expect(center.x).toBeCloseTo(0, 12);
    expect(center.y).toBeCloseTo(0, 12);
    expect(center.aspect).toBeCloseTo(900 / 660, 12);
    expect(clientToNdc(100, 50, rect).x).toBeCloseTo(-1, 12);
    expect(clientToNdc(100, 50, rect).y).toBeCloseTo(1, 12);
    const zero = clientToNdc(450, 330, { left: 0, top: 0, width: 0, height: 0 });
    expect(zero.x).toBeCloseTo(0, 12);
    expect(zero.y).toBeCloseTo(0, 12);
    expect(zero.width).toBe(FALLBACK_WIDTH);
    expect(zero.height).toBe(FALLBACK_HEIGHT);
  });

  it("clientToGroundInch 与 NDC 版本一致，并在零尺寸 rect 下工作", () => {
    const rect = { left: 40, top: 20, width: 900, height: 660 };
    const a = clientToGroundInch(490, 350, rect, rig, EXTENTS)!;
    const b = groundPointFromNdc(rig, 900 / 660, 0, 0, EXTENTS)!;
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    const zeroRect = clientToGroundInch(450, 330, { left: 0, top: 0, width: 0, height: 0 }, rig, EXTENTS)!;
    expect(zeroRect.x).toBeCloseTo(15, 4);
    expect(zeroRect.y).toBeCloseTo(11, 4);
  });
});

describe("焦点视角与选中优先级", () => {
  const rig = buildDefaultRig(EXTENTS, ASPECT);
  const op = (id: string, deployed: boolean, isActive: boolean, x: number, y: number) => ({
    id,
    deployed,
    isActive,
    position: { x, y },
  });

  it("pickFocusPoint：已部署的选中 → 激活 → focusActor → null", () => {
    const base = {
      operatives: [op("a", true, false, 5, 6), op("b", true, true, 10, 11), op("c", true, false, 20, 16)],
      selectedOperativeId: "a" as string | null,
      highlights: { focusActorId: "c" as string | null },
    };
    const noActive = base.operatives.map((o) => ({ ...o, isActive: false }));
    expect(pickFocusPoint(base)).toEqual({ x: 5, y: 6 });
    expect(pickFocusPoint({ ...base, selectedOperativeId: null })).toEqual({ x: 10, y: 11 });
    expect(pickFocusPoint({ ...base, selectedOperativeId: null, operatives: noActive })).toEqual({
      x: 20,
      y: 16,
    });
    expect(
      pickFocusPoint({
        ...base,
        selectedOperativeId: null,
        highlights: { focusActorId: null },
        operatives: noActive,
      }),
    ).toBeNull();
  });

  it("未部署的选中不参与聚焦，会回退到已部署的激活干员", () => {
    const view = {
      operatives: [op("bench", false, false, 0, 0), op("b", true, true, 10, 11)],
      selectedOperativeId: "bench",
      highlights: { focusActorId: null },
    };
    expect(pickFocusPoint(view)).toEqual({ x: 10, y: 11 });
  });

  it("buildFocusRig 把 target 移到聚焦点并拉近，保留朝向；无焦点时回退全桌", () => {
    const focus = buildFocusRig(rig, EXTENTS, ASPECT, { x: 10, y: 11 });
    expect(focus.target).toEqual({ x: -5, y: 0, z: 0 });
    expect(focus.distance).toBeLessThan(rig.distance);
    expect(focus.distance).toBeGreaterThanOrEqual(MIN_DISTANCE);
    expect(focus.yaw).toBe(rig.yaw);
    expect(focus.pitch).toBe(rig.pitch);
    const centered = projectWorldToNdc(focus, ASPECT, focus.target);
    expect(centered.x).toBeCloseTo(0, 6);
    expect(centered.y).toBeCloseTo(0, 6);
    const fallback = buildFocusRig(rig, EXTENTS, ASPECT, null);
    expect(fallback.target).toEqual({ x: 0, y: 0, z: 0 });
    expect(fallback.distance).toBeCloseTo(rig.distance, 9);
  });
});

describe("障碍轮廓 → 几何坐标", () => {
  it("shapePointsForOutline 把英寸中心原点平移到 Three Shape 坐标", () => {
    const shape = shapePointsForOutline([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 22 }, { x: 0, y: 22 }], EXTENTS);
    expect(shape).toEqual([{ x: -15, y: -11 }, { x: 15, y: -11 }, { x: 15, y: 11 }, { x: -15, y: 11 }]);
  });

  it("Shape 坐标经 rotateX(-π/2) 后与 inchToWorldPoint 的 XZ 一致", () => {
    const outline = [{ x: 5, y: 5 }, { x: 8.8, y: 5 }, { x: 6.6, y: 8.5 }];
    const shape = shapePointsForOutline(outline, EXTENTS);
    const world = polygonWorldVertices(outline, EXTENTS, 0);
    for (let i = 0; i < outline.length; i++) {
      expect(shapePointToWorldXZ(shape[i], EXTENTS)).toEqual({ x: world[i].x, z: world[i].z });
    }
    expect(shapePointToWorldXZ(shape[0], EXTENTS)).toEqual({ x: -10, z: 6 });
  });

  it("真实竞技场：7 个障碍，全部轮廓落在 30×22 场地内，转换与英寸坐标一致", () => {
    expect(ARENA.id).toBe("echo-foundry-neutral-v1");
    expect(ARENA.obstacles).toHaveLength(7);
    expect(ARENA.obstacles.filter((o) => o.kind === "heavy")).toHaveLength(5);
    expect(ARENA.obstacles.filter((o) => o.kind === "blocking")).toHaveLength(2);
    for (const obstacle of ARENA.obstacles) {
      expect(obstacle.outline.length).toBeGreaterThanOrEqual(3);
      expect(obstacle.heightIn).toBeGreaterThan(0);
      const shape = shapePointsForOutline(obstacle.outline, EXTENTS);
      obstacle.outline.forEach((p, i) => {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(ARENA.widthIn);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(ARENA.depthIn);
        const w = inchToWorldPoint(p, EXTENTS, obstacle.heightIn);
        expect(shape[i].x).toBeCloseTo(w.x, 12);
        expect(shape[i].y).toBeCloseTo(-w.z, 12);
      });
    }
  });

  it("polygonCentroid：正方形居中、三角形重心正确；退化输入不 NaN", () => {
    expect(polygonCentroid([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 22 }, { x: 0, y: 22 }])).toEqual({ x: 15, y: 11 });
    const c = polygonCentroid([{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 0, y: 6 }]);
    expect(c.x).toBeCloseTo(2, 9);
    expect(c.y).toBeCloseTo(2, 9);
    expect(polygonCentroid([])).toEqual({ x: 0, y: 0 });
    expect(polygonCentroid([{ x: 1, y: 1 }, { x: 3, y: 3 }])).toEqual({ x: 2, y: 2 });
  });

  it("arenaSignature 只依赖几何内容：相同内容稳定、改高度/无场地会变化", () => {
    const a = createNeutralDuelArena();
    const b = createNeutralDuelArena();
    expect(arenaSignature(a)).toBe(arenaSignature(b));
    expect(arenaSignature(null)).toBe("empty");
    expect(arenaSignature(undefined)).toBe("empty");
    const changed = createNeutralDuelArena();
    changed.obstacles[0].heightIn += 0.5;
    expect(arenaSignature(changed)).not.toBe(arenaSignature(a));
  });
});
