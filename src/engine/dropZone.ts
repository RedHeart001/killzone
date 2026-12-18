import type { RuleParams } from "./params";
import type { Point } from "./types";

/**
 * 无任务开放对战的部署区几何（[LR] p.1）：
 * 「If you're not playing a mission, the player with initiative selects one edge of the
 * killzone to be theirs; the opposite edge is their opponent's. Each player's drop zone is
 * within 3" of their killzone edge.」
 *
 * 坐标均为英寸；edge 指棋盘边（top = y 小的一边，left = x 小的一边）。
 */
export type BoardEdge = "top" | "bottom" | "left" | "right";

export const BOARD_EDGES: readonly BoardEdge[] = ["top", "bottom", "left", "right"];

export function isBoardEdge(value: string): value is BoardEdge {
  return (BOARD_EDGES as readonly string[]).includes(value);
}

export function oppositeEdge(edge: BoardEdge): BoardEdge {
  switch (edge) {
    case "top":
      return "bottom";
    case "bottom":
      return "top";
    case "left":
      return "right";
    case "right":
      return "left";
  }
}

/** 距指定 killzone 边 `dropZoneDepthIn` 英寸以内的带状多边形。 */
export function dropZonePolygon(edge: BoardEdge, params: RuleParams): Point[] {
  const { widthIn: w, depthIn: h } = params.board;
  const d = params.dropZoneDepthIn;
  if (!(d > 0) || d * 2 > Math.min(w, h)) {
    throw new RangeError(`部署区宽度 ${d}" 与棋盘 ${w}"×${h}" 不相容`);
  }
  switch (edge) {
    case "top":
      return [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: d },
        { x: 0, y: d },
      ];
    case "bottom":
      return [
        { x: 0, y: h - d },
        { x: w, y: h - d },
        { x: w, y: h },
        { x: 0, y: h },
      ];
    case "left":
      return [
        { x: 0, y: 0 },
        { x: d, y: 0 },
        { x: d, y: h },
        { x: 0, y: h },
      ];
    case "right":
      return [
        { x: w - d, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: w - d, y: h },
      ];
  }
}
