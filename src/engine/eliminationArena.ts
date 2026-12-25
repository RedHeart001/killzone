import type {
  EliminationArenaObstacle,
  EliminationArenaState,
  Operative,
  Point,
} from "./types";
import type { RuleParams } from "./params";
import {
  baseGap,
  distancePointToSegment,
  pointInPolygon,
  segmentsIntersect,
  type Base,
} from "../geometry";

/** 单层实心轮廓版战场几何。这里不读 Three.js/像素，也不修改旧 open_play 的近似规则。 */
export const ARENA_VISIBILITY_SAMPLES = 32;
const GEOMETRY_EPS = 1e-7;
const LAYOUT_EPS = 1e-6;

function finitePoint(p: unknown): p is Point {
  if (!p || typeof p !== "object") return false;
  const q = p as Point;
  return Number.isFinite(q.x) && Number.isFinite(q.y);
}

function polygonArea(outline: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** 校验内嵌快照/外部创建入口；null = 合法，否则返回具体错误。旧模式没有 arena 不经此校验。 */
export function validateEliminationArena(value: unknown): string | null {
  if (!value || typeof value !== "object") return "决斗场必须是带版本的几何数据";
  const arena = value as Partial<EliminationArenaState>;
  if (arena.version !== 1) return `不支持的决斗场版本：${String(arena.version)}`;
  if (typeof arena.id !== "string" || arena.id.trim() === "") return "决斗场缺少 id";
  if (!Number.isFinite(arena.widthIn) || !Number.isFinite(arena.depthIn)) return "决斗场尺寸必须是有限数字";
  const width = arena.widthIn as number;
  const depth = arena.depthIn as number;
  if (width <= 0 || depth <= 0 || width > 100 || depth > 100) return "决斗场尺寸超出支持范围";
  if (!Array.isArray(arena.obstacles)) return "决斗场障碍必须是数组";
  const ids = new Set<string>();
  for (const raw of arena.obstacles as EliminationArenaObstacle[]) {
    if (!raw || typeof raw !== "object") return "决斗场障碍格式无效";
    if (typeof raw.id !== "string" || raw.id.trim() === "") return "决斗场障碍缺少 id";
    if (ids.has(raw.id)) return `决斗场障碍 id 重复：${raw.id}`;
    ids.add(raw.id);
    if (raw.kind !== "heavy" && raw.kind !== "blocking") return `障碍 ${raw.id} 的类型不在首版单层实心范围内`;
    if (!Number.isFinite(raw.heightIn) || raw.heightIn <= 0 || raw.heightIn > 12) return `障碍 ${raw.id} 的视觉高度无效`;
    if (!Array.isArray(raw.outline) || raw.outline.length < 3) return `障碍 ${raw.id} 至少需要三个轮廓顶点`;
    const outline = raw.outline;
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i];
      const q = outline[(i + 1) % outline.length];
      if (!finitePoint(p) || !finitePoint(q)) return `障碍 ${raw.id} 的轮廓含无效坐标`;
      if (p.x < -LAYOUT_EPS || p.y < -LAYOUT_EPS || p.x > width + LAYOUT_EPS || p.y > depth + LAYOUT_EPS) {
        return `障碍 ${raw.id} 超出决斗场边界`;
      }
      if (Math.hypot(p.x - q!.x, p.y - q!.y) <= LAYOUT_EPS) return `障碍 ${raw.id} 含零长度边`;
    }
    // 非相邻边相交意味着轮廓自交；相邻边共享端点不算。
    for (let i = 0; i < outline.length; i++) {
      for (let j = i + 1; j < outline.length; j++) {
        if (j === i + 1 || (i === 0 && j === outline.length - 1)) continue;
        if (segmentsIntersect(outline[i]!, outline[(i + 1) % outline.length]!, outline[j]!, outline[(j + 1) % outline.length]!)) {
          return `障碍 ${raw.id} 的轮廓自交`;
        }
      }
    }
    if (Math.abs(polygonArea(outline)) <= 0.01) return `障碍 ${raw.id} 轮廓面积无效`;
  }
  return null;
}

export function cloneEliminationArena(arena: EliminationArenaState): EliminationArenaState {
  return {
    id: arena.id,
    version: arena.version,
    widthIn: arena.widthIn,
    depthIn: arena.depthIn,
    obstacles: arena.obstacles.map((o) => ({ ...o, outline: o.outline.map((p) => ({ ...p })) })),
  };
}

/** 圆心到闭合多边形边界的最短距离；无论圆心在内外都返回非负数。 */
export function distancePointToOutline(p: Point, outline: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    best = Math.min(best, distancePointToSegment(p, outline[i]!, outline[(i + 1) % outline.length]!));
  }
  return best;
}

/** 基座边缘到障碍轮廓的间距；相交时视作 0。 */
export function baseToArenaObstacleGap(base: Base, obstacle: EliminationArenaObstacle): number {
  if (pointInPolygon(base.position, obstacle.outline)) return 0;
  return Math.max(0, distancePointToOutline(base.position, obstacle.outline) - base.baseRadius);
}

/** 单枚基座是否能放入这个封闭障碍的补集。边界相切合法，进入轮廓内部/重叠拒绝。 */
export function circleOverlapsArenaObstacle(center: Point, radius: number, obstacle: Pick<EliminationArenaObstacle, "outline">): boolean {
  if (pointInPolygon(center, obstacle.outline)) return true;
  return distancePointToOutline(center, obstacle.outline) < radius - GEOMETRY_EPS;
}

/** 部署、移动终点和 AI 候选共享的静态占位检查（干员基座互斥仍由引擎另查）。 */
export function eliminationPlacementValid(arena: EliminationArenaState, position: Point, radius: number): boolean {
  if (!Number.isFinite(radius) || radius < 0) return false;
  if (!finitePoint(position)) return false;
  if (position.x < radius - GEOMETRY_EPS || position.y < radius - GEOMETRY_EPS) return false;
  if (position.x > arena.widthIn - radius + GEOMETRY_EPS || position.y > arena.depthIn - radius + GEOMETRY_EPS) return false;
  return !arena.obstacles.some((o) => circleOverlapsArenaObstacle(position, radius, o));
}

function distanceSegmentToSegment(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    distancePointToSegment(a, c, d),
    distancePointToSegment(b, c, d),
    distancePointToSegment(c, a, b),
    distancePointToSegment(d, a, b),
  );
}

/** 整枚基座沿线段扫掠的胶囊是否始终在实心障碍外。无采样间隔，不会从窄角/墙边隧穿。 */
export function eliminationPathClear(arena: EliminationArenaState, from: Point, to: Point, radius: number): boolean {
  if (!eliminationPlacementValid(arena, from, radius) || !eliminationPlacementValid(arena, to, radius)) return false;
  for (const obstacle of arena.obstacles) {
    const outline = obstacle.outline;
    if (distancePointToOutline(from, outline) < radius - GEOMETRY_EPS) return false;
    if (distancePointToOutline(to, outline) < radius - GEOMETRY_EPS) return false;
    for (let i = 0; i < outline.length; i++) {
      if (distanceSegmentToSegment(from, to, outline[i]!, outline[(i + 1) % outline.length]!) < radius - GEOMETRY_EPS) return false;
    }
  }
  return true;
}

function rayCrossesPolygon(from: Point, to: Point, outline: readonly Point[]): boolean {
  if (pointInPolygon(from, [...outline]) || pointInPolygon(to, [...outline])) return true;
  for (let i = 0; i < outline.length; i++) {
    if (segmentsIntersect(from, to, outline[i]!, outline[(i + 1) % outline.length]!)) return true;
  }
  return false;
}

function blockedSamplesByObstacle(from: Point, target: Base, obstacle: EliminationArenaObstacle, samples = ARENA_VISIBILITY_SAMPLES): number {
  let blocked = 0;
  for (let i = 0; i < samples; i++) {
    const angle = (i / samples) * Math.PI * 2;
    const p = {
      x: target.position.x + target.baseRadius * Math.cos(angle),
      y: target.position.y + target.baseRadius * Math.sin(angle),
    };
    if (rayCrossesPolygon(from, p, obstacle.outline)) blocked++;
  }
  return blocked;
}

/** 固定 32 个基座圆周采样点：从射击者头部朝向目标任一可见部分画线。 */
export function eliminationVisibilityRatio(arena: EliminationArenaState, from: Base, to: Base, samples = ARENA_VISIBILITY_SAMPLES): number {
  if (!finitePoint(from.position) || !finitePoint(to.position)) return 0;
  let clear = 0;
  for (let i = 0; i < samples; i++) {
    const angle = (i / samples) * Math.PI * 2;
    const p = { x: to.position.x + to.baseRadius * Math.cos(angle), y: to.position.y + to.baseRadius * Math.sin(angle) };
    const blocked = arena.obstacles.some((o) => rayCrossesPolygon(from.position, p, o.outline));
    if (!blocked) clear++;
  }
  return clear / samples;
}

export function eliminationIsVisible(arena: EliminationArenaState, from: Pick<Operative, "position">, to: Pick<Operative, "position" | "baseRadius">): boolean {
  const fromBase = { position: from.position, baseRadius: 0 };
  const target = { position: to.position, baseRadius: to.baseRadius };
  return eliminationVisibilityRatio(arena, fromBase, target) > 0;
}

export interface EliminationCoverProfile {
  inCover: boolean;
  light: boolean;
  heavy: boolean;
}

/** 首版只有 Heavy/Blocking 实心来源：须靠近目标（control range）且遮到至少一条基座采样射线。 */
export function eliminationCoverProfile(arena: EliminationArenaState, from: Pick<Operative, "position" | "baseRadius">, target: Pick<Operative, "position" | "baseRadius">, params: RuleParams): EliminationCoverProfile {
  if (baseGap(from, target) <= params.coverExemptIn + GEOMETRY_EPS) return { inCover: false, light: false, heavy: false };
  const targetBase = { position: target.position, baseRadius: target.baseRadius };
  const heavy = arena.obstacles.some((o) => {
    if (baseToArenaObstacleGap(targetBase, o) > params.controlRangeIn + GEOMETRY_EPS) return false;
    return blockedSamplesByObstacle(from.position, targetBase, o) > 0;
  });
  return { inCover: heavy, light: false, heavy };
}

/** 遮蔽使用整块实心轮廓：目标近旁 1" 的同一特征优先保掩体而不再遮敝，远处特征距双方都 >1" 才遮蔽。 */
export function eliminationIsObscured(arena: EliminationArenaState, attacker: Pick<Operative, "position" | "baseRadius">, target: Pick<Operative, "position" | "baseRadius">, params: RuleParams): boolean {
  const targetBase = { position: target.position, baseRadius: target.baseRadius };
  const coverPossible = baseGap(attacker, target) > params.coverExemptIn + GEOMETRY_EPS;
  for (const obstacle of arena.obstacles) {
    const gapFromAttacker = baseToArenaObstacleGap(attacker, obstacle);
    const gapFromTarget = baseToArenaObstacleGap(targetBase, obstacle);
    const nearTarget = gapFromTarget <= params.obscuredExemptIn + GEOMETRY_EPS;
    const farFromBoth = gapFromAttacker > params.obscuredExemptIn + GEOMETRY_EPS && gapFromTarget > params.obscuredExemptIn + GEOMETRY_EPS;
    if (!farFromBoth || (nearTarget && coverPossible)) continue;
    if (blockedSamplesByObstacle(attacker.position, targetBase, obstacle) > 0) return true;
  }
  return false;
}

