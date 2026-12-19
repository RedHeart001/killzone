import { distance, pointInPolygon, segmentsIntersect } from "../geometry";
import type { BoardEdge } from "./dropZone";
import type { RuleParams } from "./params";
import type { Operative, Point, TerrainFeature, TerrainKind } from "./types";

/**
 * 任务规则几何工具（Stage 31，§35）：
 * - Facing the Firing：从 dropZones 推导「中立 killzone edge」；
 * - TP3 Devastating Report：判定 operative 的 control range 内、朝向
 *   Massif Ballistus killzone edge 的方向上是否有 intervening terrain。
 *
 * 纪律：TP3 的几何口径是**工程近似**（非官方精确三维 targeting lines）：
 * 从 operative 中心向指定 killzone edge 均匀取样若干目标点，沿每条射线只检查
 * `baseRadius + controlRangeIn` 距离以内（即 operative 的 control range 范围）是否
 * 与指定类型地形轮廓相交/落入其中；只要任一采样方向满足即视为有 intervening terrain。
 * 该近似在 rules-notes §35 显式标注，不伪装成官方规则。
 */

export interface EdgeSegment {
  a: Point;
  b: Point;
}

export function boardEdgeSegment(edge: BoardEdge, params: RuleParams): EdgeSegment {
  const { widthIn: w, depthIn: h } = params.board;
  switch (edge) {
    case "top":
      return { a: { x: 0, y: 0 }, b: { x: w, y: 0 } };
    case "bottom":
      return { a: { x: 0, y: h }, b: { x: w, y: h } };
    case "left":
      return { a: { x: 0, y: 0 }, b: { x: 0, y: h } };
    case "right":
      return { a: { x: w, y: 0 }, b: { x: w, y: h } };
  }
}

function edgeMidpoint(edge: BoardEdge, params: RuleParams): Point {
  const { widthIn: w, depthIn: h } = params.board;
  switch (edge) {
    case "top":
      return { x: w / 2, y: 0 };
    case "bottom":
      return { x: w / 2, y: h };
    case "left":
      return { x: 0, y: h / 2 };
    case "right":
      return { x: w, y: h / 2 };
  }
}

/** 部署区多边形是否占据某条棋盘边（中包含边中点，或有至少半条边长的共线边）。 */
function polygonOccupiesEdge(polygon: readonly Point[], edge: BoardEdge, params: RuleParams): boolean {
  if (polygon.length < 3) return false;
  if (pointInPolygon(edgeMidpoint(edge, params), polygon as Point[])) return true;
  const seg = boardEdgeSegment(edge, params);
  const edgeLength = distance(seg.a, seg.b);
  const eps = 1e-6;
  const onEdge = (p: Point): boolean => {
    switch (edge) {
      case "top":
      case "bottom":
        return Math.abs(p.y - seg.a.y) < eps && p.x >= Math.min(seg.a.x, seg.b.x) - eps && p.x <= Math.max(seg.a.x, seg.b.x) + eps;
      case "left":
      case "right":
        return Math.abs(p.x - seg.a.x) < eps && p.y >= Math.min(seg.a.y, seg.b.y) - eps && p.y <= Math.max(seg.a.y, seg.b.y) + eps;
    }
  };
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    if (onEdge(p) && onEdge(q) && distance(p, q) >= edgeLength / 2 - eps) return true;
  }
  return false;
}

/**
 * 推导中立 killzone edge：不属于任何一方 drop zone 的棋盘边。
 * 标准 30×22 棋盘上，top/bottom 部署区 ⇒ 中立边为 left/right（反之亦然）。
 */
export function neutralKillzoneEdges(
  dropZones: Readonly<Record<string, readonly Point[]>>,
  params: RuleParams,
): BoardEdge[] {
  const all: BoardEdge[] = ["top", "bottom", "left", "right"];
  const polygons = Object.values(dropZones);
  return all.filter(
    (edge) => !polygons.some((polygon) => polygonOccupiesEdge(polygon, edge, params)),
  );
}

function pointAlong(from: Point, to: Point, distanceIn: number): Point {
  const total = distance(from, to);
  if (total <= 0 || total <= distanceIn) return { x: to.x, y: to.y };
  const ratio = distanceIn / total;
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
}

function terrainIntersectsSegment(feature: TerrainFeature, from: Point, to: Point): boolean {
  if (pointInPolygon(from, feature.outline) || pointInPolygon(to, feature.outline)) return true;
  for (let i = 0; i < feature.outline.length; i++) {
    const a = feature.outline[i]!;
    const b = feature.outline[(i + 1) % feature.outline.length]!;
    if (segmentsIntersect(from, to, a, b)) return true;
  }
  return false;
}

/**
 * operative 的 control range 内、朝向指定 killzone edge 方向是否存在指定类型地形。
 * 采样目标点覆盖整条棋盘边（默认 33 个点）；射线在 `baseRadius + controlRangeIn` 处截断。
 */
export function hasInterveningTerrainToEdge(
  op: Pick<Operative, "position" | "baseRadius">,
  edge: BoardEdge,
  terrain: readonly TerrainFeature[],
  kinds: readonly TerrainKind[],
  params: RuleParams,
  samples = 33,
): boolean {
  const relevant = terrain.filter((feature) => kinds.includes(feature.kind));
  if (relevant.length === 0) return false;
  const seg = boardEdgeSegment(edge, params);
  const reach = op.baseRadius + params.controlRangeIn;
  for (let i = 0; i < samples; i++) {
    const t = samples === 1 ? 0.5 : i / (samples - 1);
    const target: Point = {
      x: seg.a.x + (seg.b.x - seg.a.x) * t,
      y: seg.a.y + (seg.b.y - seg.a.y) * t,
    };
    const probe = pointAlong(op.position, target, reach);
    if (distance(op.position, probe) <= 1e-9) continue;
    for (const feature of relevant) {
      if (terrainIntersectsSegment(feature, op.position, probe)) return true;
    }
  }
  return false;
}

/** TP3 第一条：没有 intervening Heavy terrain within its control range between it and the edge。 */
export function hasInterveningHeavyTerrainToEdge(
  op: Pick<Operative, "position" | "baseRadius">,
  edge: BoardEdge,
  terrain: readonly TerrainFeature[],
  params: RuleParams,
): boolean {
  return hasInterveningTerrainToEdge(op, edge, terrain, ["heavy"], params);
}

/** TP3 第二条：没有 intervening Light or Heavy terrain within its control range between it and the edge。 */
export function hasInterveningLightOrHeavyTerrainToEdge(
  op: Pick<Operative, "position" | "baseRadius">,
  edge: BoardEdge,
  terrain: readonly TerrainFeature[],
  params: RuleParams,
): boolean {
  return hasInterveningTerrainToEdge(op, edge, terrain, ["light", "heavy"], params);
}
