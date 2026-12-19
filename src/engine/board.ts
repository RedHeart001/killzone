import type { RuleParams } from "./params";
import type { Point } from "./types";

/**
 * Killzone 棋盘边界几何（[LR] p.1「a killzone – 30" x 22" game board」）。
 *
 * 引擎动作与界面落点预览共用这一处口径（§18.6 / M9 打磨）：
 * 已部署/移动后的基座必须完全位于棋盘矩形内，允许与棋盘边相切。
 */

const EPS = 1e-9;

/** 点是否在棋盘矩形内（含边界）。界面用于光标/选边判定，不要求基座半径。 */
export function pointOnBoard(point: Point, params: RuleParams): boolean {
  return (
    point.x >= 0 &&
    point.x <= params.board.widthIn &&
    point.y >= 0 &&
    point.y <= params.board.depthIn
  );
}

/** 整枚基座是否完全位于棋盘内（圆心到四边距离均不小于 baseRadius，允许相切）。 */
export function circleFitsOnBoard(point: Point, baseRadius: number, params: RuleParams): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (!Number.isFinite(baseRadius) || baseRadius < 0) return false;
  return (
    point.x >= baseRadius - EPS &&
    point.x <= params.board.widthIn - baseRadius + EPS &&
    point.y >= baseRadius - EPS &&
    point.y <= params.board.depthIn - baseRadius + EPS
  );
}
