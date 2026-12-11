import type { Point } from "../engine/types";

/**
 * 几何感知（v4 §4.4）。独立于引擎的纯模块，只回答四个问题：
 * 两枚模型多少英寸？目标有没有被遮挡？合法射击目标有哪些？这个点在不在部署区内？
 *
 * 全部以**英寸连续坐标**计算，不出现像素；几何里不含任何规则阈值——
 * 「多少可见算掩体」由调用方从 RuleParams 传进来。
 */

export interface Base {
  position: Point;
  baseRadius: number;
}

export type Obstacle =
  | { kind: "wall"; a: Point; b: Point }
  | { kind: "area"; center: Point; radius: number };

export type CoverGrade = "none" | "light" | "heavy";

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 基座边缘之间的距离。KT 量的是模型基座之间，不是圆心——用错这个值整局都会偏。 */
export function baseGap(a: Base, b: Base): number {
  return Math.max(0, distance(a.position, b.position) - a.baseRadius - b.baseRadius);
}

export function inRange(attacker: Base, target: Base, rangeIn: number): boolean {
  return baseGap(attacker, target) <= rangeIn;
}

export function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  return distance(p, { x: a.x + t * abx, y: a.y + t * aby });
}

const EPS = 1e-9;

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function onSegment(p: Point, a: Point, b: Point): boolean {
  return Math.abs(cross(a, b, p)) < EPS && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS;
}

export function segmentsIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (Math.abs(d1) < EPS && onSegment(p1, p3, p4)) return true;
  if (Math.abs(d2) < EPS && onSegment(p2, p3, p4)) return true;
  if (Math.abs(d3) < EPS && onSegment(p3, p1, p2)) return true;
  if (Math.abs(d4) < EPS && onSegment(p4, p1, p2)) return true;
  return false;
}

/** 边界上的点算作区内——部署贴边是合法操作，判成区外会造成假拒绝。 */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  if (poly.length < 3) throw new RangeError(`多边形至少 3 个顶点，收到 ${poly.length}`);
  for (let i = 0; i < poly.length; i++) {
    if (onSegment(p, poly[i]!, poly[(i + 1) % poly.length]!)) return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const straddles = a.y > p.y !== b.y > p.y;
    if (straddles && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * 整枚基座能不能放进这个区：圆心在区内，且每一段区界都离圆心足够远。
 * edgeBuffer 是规则给的边缘留距，来自 RuleParams。
 */
export function circleFitsInZone(base: Base, poly: Point[], edgeBuffer = 0): boolean {
  if (!pointInPolygon(base.position, poly)) return false;
  const need = base.baseRadius + edgeBuffer;
  for (let i = 0; i < poly.length; i++) {
    if (distancePointToSegment(base.position, poly[i]!, poly[(i + 1) % poly.length]!) < need - EPS) return false;
  }
  return true;
}

function rayBlocked(from: Point, to: Point, obstacles: Obstacle[]): boolean {
  for (const o of obstacles) {
    if (o.kind === "wall") {
      if (segmentsIntersect(from, to, o.a, o.b)) return true;
    } else {
      if (distancePointToSegment(o.center, from, to) < o.radius - EPS) return true;
    }
  }
  return false;
}

/**
 * 目标基座圆周上有多少比例的点能直接看到射击者。
 *
 * 取圆周采样而不是做精确的锥形求交：锥形几何在俯视图上本来就等价于「哪段弧露着」，
 * 而采样实现可控、可单测。samples 是精度旋钮，默认 32 对基座尺度足够。
 * 真正的阈值（多少算掩体）不在这里，在 RuleParams。
 */
export function visibilityRatio(shooter: Point, target: Base, obstacles: Obstacle[], samples = 32): number {
  if (obstacles.length === 0) return 1;
  let clear = 0;
  for (let i = 0; i < samples; i++) {
    const ang = (i / samples) * Math.PI * 2;
    const p: Point = {
      x: target.position.x + target.baseRadius * Math.cos(ang),
      y: target.position.y + target.baseRadius * Math.sin(ang),
    };
    if (!rayBlocked(shooter, p, obstacles)) clear++;
  }
  return clear / samples;
}

export function coverGrade(ratio: number, cover: { lightRatio: number; heavyRatio: number }): CoverGrade {
  if (ratio < cover.heavyRatio) return "heavy";
  if (ratio < cover.lightRatio) return "light";
  return "none";
}

/** 第三问：这批候选目标里哪些在射程内且没被完全挡住。 */
export function visibleTargets(
  attacker: Base,
  candidates: { id: string; base: Base }[],
  rangeIn: number,
  obstacles: Obstacle[],
): string[] {
  return candidates
    .filter((c) => inRange(attacker, c.base, rangeIn))
    .filter((c) => visibilityRatio(attacker.position, c.base, obstacles) > 0)
    .map((c) => c.id);
}
