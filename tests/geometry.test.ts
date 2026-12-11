import { describe, expect, it } from "vitest";
import {
  baseGap,
  circleFitsInZone,
  coverGrade,
  distance,
  distancePointToSegment,
  pointInPolygon,
  segmentsIntersect,
  visibleTargets,
  visibilityRatio,
} from "../src/geometry";
import { TEST_PARAMS } from "../src/engine/params";
import type { Point } from "../src/engine/types";

const S: Point = { x: 0, y: 0 };
const T = (x: number, y: number) => ({ position: { x, y }, baseRadius: 1 });

describe("距离与基座间隙", () => {
  it("量的是基座边缘之间，不是圆心之间", () => {
    expect(distance(S, { x: 5, y: 0 })).toBeCloseTo(5);
    expect(baseGap(T(0, 0), T(5, 0))).toBeCloseTo(3); // 5 - 1 - 1
  });

  it("相切时间隙为 0，重叠时不出现负数", () => {
    expect(baseGap(T(0, 0), T(2, 0))).toBeCloseTo(0);
    expect(baseGap(T(0, 0), T(1, 0))).toBe(0);
  });

  it("点到线段：垂足在线段外时取端点", () => {
    expect(distancePointToSegment({ x: 0, y: 3 }, { x: -1, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(3);
    expect(distancePointToSegment({ x: 5, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(3);
  });
});

describe("部署区判定", () => {
  const zone: Point[] = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 12 },
    { x: 0, y: 12 },
  ];

  it("内部为真，外部为假", () => {
    expect(pointInPolygon({ x: 6, y: 6 }, zone)).toBe(true);
    expect(pointInPolygon({ x: 20, y: 20 }, zone)).toBe(false);
  });

  it("贴边与顶点算作区内——判成区外会造成假拒绝", () => {
    expect(pointInPolygon({ x: 0, y: 0 }, zone)).toBe(true);
    expect(pointInPolygon({ x: 6, y: 0 }, zone)).toBe(true);
    expect(pointInPolygon({ x: 12, y: 6 }, zone)).toBe(true);
  });

  it("整枚基座进得去才算放得下：贴边但半径溢出 → 拒绝", () => {
    expect(circleFitsInZone(T(6, 6), zone)).toBe(true);
    expect(circleFitsInZone(T(0.5, 6), zone)).toBe(false); // 距左边 0.5 < 半径 1
    expect(circleFitsInZone({ position: { x: 0.5, y: 6 }, baseRadius: 0.4 }, zone)).toBe(true);
  });

  it("边缘留距走参数，不写死", () => {
    expect(circleFitsInZone(T(2, 6), zone, 0)).toBe(true);
    expect(circleFitsInZone(T(2, 6), zone, 1.5)).toBe(false); // 需要 2.5 的净空，实际只有 2
  });

  it("顶点不足 3 个直接报错，不静默返回 false", () => {
    expect(() => pointInPolygon({ x: 1, y: 1 }, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toThrow(RangeError);
  });
});

describe("遮挡比例（锥形几何的采样等价形式）", () => {
  const target = T(10, 0);

  it("情况一：无障碍 → 完全可见", () => {
    expect(visibilityRatio(S, target, [])).toBe(1);
    expect(visibilityRatio(S, target, [{ kind: "wall", a: { x: 20, y: -5 }, b: { x: 20, y: 5 } }])).toBe(1);
  });

  it("情况二：一截矮墙横在中间 → 部分可见（严格介于 0 与 1）", () => {
    const ratio = visibilityRatio(S, target, [{ kind: "wall", a: { x: 5, y: -0.3 }, b: { x: 5, y: 0.3 } }]);
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThan(1);
  });

  it("情况三：目标被封闭四面墙包起来 → 完全不可见", () => {
    const box = [
      { kind: "wall", a: { x: 8, y: -2 }, b: { x: 12, y: -2 } },
      { kind: "wall", a: { x: 12, y: -2 }, b: { x: 12, y: 2 } },
      { kind: "wall", a: { x: 12, y: 2 }, b: { x: 8, y: 2 } },
      { kind: "wall", a: { x: 8, y: 2 }, b: { x: 8, y: -2 } },
    ] as const;
    expect(visibilityRatio(S, target, [...box])).toBe(0);
  });

  it("圆形障碍按到线段的距离判定，不是按圆心距离", () => {
    const blocked = visibilityRatio(S, target, [{ kind: "area", center: { x: 5, y: 0 }, radius: 1.2 }]);
    const clear = visibilityRatio(S, target, [{ kind: "area", center: { x: 5, y: 8 }, radius: 1 }]);
    expect(blocked).toBeLessThan(1);
    expect(clear).toBe(1);
  });

  it("掩体等级由阈值决定，阈值属于规则不是几何", () => {
    const { cover } = TEST_PARAMS;
    expect(coverGrade(1, cover)).toBe("none");
    expect(coverGrade(0, cover)).toBe("heavy");
    expect(coverGrade((cover.lightRatio + cover.heavyRatio) / 2, cover)).toBe("light");
    expect(coverGrade(cover.heavyRatio, cover)).toBe("light"); // 阈值本身是开区间下界
  });
});

describe("合法目标枚举", () => {
  const attacker = T(0, 0);
  const candidates = [
    { id: "near", base: T(5, 0) },
    { id: "far", base: T(40, 0) },
    { id: "hidden", base: T(5, 6) },
  ];

  it("射程外的直接筛掉", () => {
    expect(visibleTargets(attacker, candidates, 10, [])).toEqual(["near", "hidden"]);
  });

  it("完全被围住的筛掉，射程内没被围住的保留", () => {
    const box = [
      { kind: "wall", a: { x: 3, y: 4 }, b: { x: 7, y: 4 } },
      { kind: "wall", a: { x: 7, y: 4 }, b: { x: 7, y: 8 } },
      { kind: "wall", a: { x: 7, y: 8 }, b: { x: 3, y: 8 } },
      { kind: "wall", a: { x: 3, y: 8 }, b: { x: 3, y: 4 } },
    ] as const;
    const ids = visibleTargets(attacker, candidates, 50, [...box]);
    expect(ids).toEqual(["near", "far"]);
  });
});

describe("线段相交", () => {
  it("十字相交为真，平行与错开为假，共线相接为真", () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: -1 }, { x: 2, y: 1 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 5, y: -1 }, { x: 5, y: 1 })).toBe(false);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 })).toBe(true);
  });
});
