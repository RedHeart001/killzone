import { distancePointToSegment } from "../geometry";
import type { AccessPointFeature, GameState, Operative, Point } from "./types";

/**
 * Hatchway / breach point 的纯几何助手（Close Quarters，[TW] p.3–4, p.7）。
 *
 * 规则给出的几处「接近 access point」没有在免费 PDF 里统一成精确几何定义，
 * 本模块采用确定性口径（同时记入 rules-notes §10.4 / §12）：
 * - 「access point 在 control range 内」= 基座边缘到 access point 线段 ≤ controlRangeIn（不另判可见性）；
 * - 「基座贴着 access point」= 基座圆与 access point 线段相交/相切；
 * - 「距 access point x" 内」= 基座边缘到线段 ≤ x；
 * - 「另一侧」= 两枚干员圆心位于 access point 所在直线的严格异侧（圆心恰在线上不算）。
 */

const EPS = 1e-9;
const TOUCH_EPS = 1e-6;

export function findAccessPoint(state: GameState, id: string): AccessPointFeature | undefined {
  return state.accessPoints.find((ap) => ap.id === id);
}

/**
 * 该 access point 对视线/掩体贡献的墙线：
 * - 两侧墙始终存在（开放时规则要求用两侧墙判定 cover/obscured，[TW] p.3–4 Exposed）；
 * - 关闭时 access point（连同 hatch / breach wall）是 Heavy + Wall（[TW] p.3–4），也作为墙线；
 * - 打开时 access point 是 Accessible + Insignificant + Exposed，不是墙。
 */
export function accessPointWalls(ap: AccessPointFeature): { a: Point; b: Point }[] {
  const walls = [...(ap.sideWalls ?? [])];
  if (ap.status === "closed") walls.push(ap.accessPoint);
  return walls;
}

/** 基座边缘到 access point 线段的最短距离（圆心距减半径，下限 0）。 */
export function accessPointBaseGap(op: Pick<Operative, "position" | "baseRadius">, ap: AccessPointFeature): number {
  const d = distancePointToSegment(op.position, ap.accessPoint.a, ap.accessPoint.b);
  return Math.max(0, d - op.baseRadius);
}

/** access point 是否在干员 control range 内。 */
export function isAccessPointInControlRange(op: Operative, ap: AccessPointFeature, controlRangeIn: number): boolean {
  return accessPointBaseGap(op, ap) <= controlRangeIn + EPS;
}

/** 基座是否贴着 access point（基座圆与线段相交或相切）。 */
export function baseTouchesAccessPoint(op: Operative, ap: AccessPointFeature): boolean {
  return distancePointToSegment(op.position, ap.accessPoint.a, ap.accessPoint.b) <= op.baseRadius + TOUCH_EPS;
}

/** 是否距 access point ≤ distanceIn（按基座边缘量）。 */
export function isWithinDistanceOfAccessPoint(
  op: Operative,
  ap: AccessPointFeature,
  distanceIn: number,
): boolean {
  return accessPointBaseGap(op, ap) <= distanceIn + EPS;
}

/** 点位于 access point 所在直线的哪一侧：1 / -1；恰在直线上为 0。 */
export function sideOfAccessPoint(ap: AccessPointFeature, p: Point): -1 | 0 | 1 {
  const { a, b } = ap.accessPoint;
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) <= EPS) return 0;
  return cross > 0 ? 1 : -1;
}

/** 两点是否严格位于 access point 的两侧（[TW] p.7 Hatchway Fight 的「on the other side of」）。 */
export function isOnOtherSideOfAccessPoint(ap: AccessPointFeature, from: Point, to: Point): boolean {
  const s1 = sideOfAccessPoint(ap, from);
  const s2 = sideOfAccessPoint(ap, to);
  return s1 !== 0 && s2 !== 0 && s1 !== s2;
}

/** 某干员基座正贴着的开放 access point（hatchway 或 breach point）。 */
export function touchingOpenAccessPoints(state: GameState, op: Operative): AccessPointFeature[] {
  return state.accessPoints.filter((ap) => ap.status === "open" && baseTouchesAccessPoint(op, ap));
}
