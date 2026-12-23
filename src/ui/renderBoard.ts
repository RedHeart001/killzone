import { SHOCKWAVE_TOKEN, type GameState, type Point, type RuleParams } from "./engineBridge";
import {
  COVER_COLORS,
  MOVE_KIND_COLORS,
  objectiveBoardLabel,
  teamColor,
  teamLabel,
  type GameView,
  type MoveTargetVM,
} from "./viewModel";

/**
 * Canvas 2D 棋盘渲染（M6，v4 §4.4 / §4.6）。
 *
 * - 引擎与状态里的坐标一律是英寸；只有这里换算成像素（`worldToCanvas` / `canvasToWorld`）。
 * - 渲染函数只消费 `GameView`（由 `viewModel.ts` 从只读桥接派生），不直接改状态、不执行动作。
 * - 纯函数式布局与绘制分离，布局换算可单测；`renderBoard` 接收已缩放的 2D context。
 */

export interface BoardLayout {
  cssWidth: number;
  cssHeight: number;
  margin: number;
  /** 每英寸对应多少 CSS 像素。 */
  scale: number;
  boardWidthPx: number;
  boardHeightPx: number;
}

export const BOARD_MARGIN_PX = 18;

export function computeBoardLayout(
  cssWidth: number,
  params: RuleParams,
  margin: number = BOARD_MARGIN_PX,
): BoardLayout {
  const width = Math.max(240, Math.round(cssWidth));
  const inner = Math.max(80, width - margin * 2);
  const scale = inner / params.board.widthIn;
  const boardWidthPx = params.board.widthIn * scale;
  const boardHeightPx = params.board.depthIn * scale;
  return {
    cssWidth: width,
    cssHeight: Math.ceil(boardHeightPx + margin * 2),
    margin,
    scale,
    boardWidthPx,
    boardHeightPx,
  };
}

/** 英寸世界坐标 → Canvas CSS 像素坐标。 */
export function worldToCanvas(layout: BoardLayout, p: Point): Point {
  return {
    x: layout.margin + p.x * layout.scale,
    y: layout.margin + p.y * layout.scale,
  };
}

/** Canvas CSS 像素坐标 → 英寸世界坐标。 */
export function canvasToWorld(layout: BoardLayout, x: number, y: number): Point {
  return {
    x: (x - layout.margin) / layout.scale,
    y: (y - layout.margin) / layout.scale,
  };
}

// ---------------------------------------------------------------------------
// 绘制辅助
// ---------------------------------------------------------------------------

const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif';
const COLOR_BG = "#0a101d";
const COLOR_BOARD = "#131d30";
const COLOR_BOARD_BORDER = "#3b4c66";
const COLOR_GRID = "rgba(148, 163, 184, 0.09)";
const COLOR_GRID_MAJOR = "rgba(148, 163, 184, 0.2)";
const COLOR_TEXT = "#e8eef7";
const COLOR_MUTED = "#9fb0c6";
const COLOR_OK = "#22c55e";
const COLOR_BAD = "#ef4444";
const COLOR_ACTIVE = "#fde047";
const COLOR_GUARD = "#22d3ee";

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return hex;
  const n = Number.parseInt(m[1]!, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function pathPolygon(
  ctx: CanvasRenderingContext2D,
  layout: BoardLayout,
  points: Point[],
): void {
  if (points.length === 0) return;
  ctx.beginPath();
  points.forEach((p, index) => {
    const c = worldToCanvas(layout, p);
    if (index === 0) ctx.moveTo(c.x, c.y);
    else ctx.lineTo(c.x, c.y);
  });
  ctx.closePath();
}

function polygonCentroidPx(layout: BoardLayout, points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(1, points.length);
  return worldToCanvas(layout, { x: x / n, y: y / n });
}

interface PillOptions {
  fontSize?: number;
  paddingX?: number;
  paddingY?: number;
  align?: "center" | "left";
  borderColor?: string;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bg: string,
  fg: string,
  options: PillOptions = {},
): number {
  const fontSize = options.fontSize ?? 11;
  const padX = options.paddingX ?? 6;
  const padY = options.paddingY ?? 3;
  ctx.save();
  ctx.font = `600 ${fontSize}px ${FONT_STACK}`;
  const textW = ctx.measureText(text).width;
  const boxW = textW + padX * 2;
  const boxH = fontSize + padY * 2 + 1;
  const boxX = options.align === "left" ? cx : cx - boxW / 2;
  const boxY = cy - boxH / 2;
  ctx.fillStyle = bg;
  ctx.fillRect(boxX, boxY, boxW, boxH);
  if (options.borderColor) {
    ctx.strokeStyle = options.borderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
  ctx.restore();
  return boxW;
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  font: string,
  maxWidth?: number,
): void {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(5, 10, 20, 0.85)";
  ctx.strokeText(text, x, y, maxWidth);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y, maxWidth);
  ctx.restore();
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, radius), 0, Math.PI * 2);
}

// ---------------------------------------------------------------------------
// 各层绘制
// ---------------------------------------------------------------------------

function drawBoardBase(ctx: CanvasRenderingContext2D, layout: BoardLayout, params: RuleParams): void {
  ctx.fillStyle = COLOR_BG;
  ctx.fillRect(0, 0, layout.cssWidth, layout.cssHeight);

  const origin = worldToCanvas(layout, { x: 0, y: 0 });
  ctx.fillStyle = COLOR_BOARD;
  ctx.fillRect(origin.x, origin.y, layout.boardWidthPx, layout.boardHeightPx);

  // 1" 细网格与 6" 主网格
  ctx.save();
  ctx.beginPath();
  ctx.rect(origin.x, origin.y, layout.boardWidthPx, layout.boardHeightPx);
  ctx.clip();
  for (let inch = 0; inch <= params.board.widthIn; inch++) {
    const major = inch % 6 === 0;
    ctx.strokeStyle = major ? COLOR_GRID_MAJOR : COLOR_GRID;
    ctx.lineWidth = major ? 1.2 : 0.7;
    const x = origin.x + inch * layout.scale;
    ctx.beginPath();
    ctx.moveTo(x, origin.y);
    ctx.lineTo(x, origin.y + layout.boardHeightPx);
    ctx.stroke();
  }
  for (let inch = 0; inch <= params.board.depthIn; inch++) {
    const major = inch % 6 === 0;
    ctx.strokeStyle = major ? COLOR_GRID_MAJOR : COLOR_GRID;
    ctx.lineWidth = major ? 1.2 : 0.7;
    const y = origin.y + inch * layout.scale;
    ctx.beginPath();
    ctx.moveTo(origin.x, y);
    ctx.lineTo(origin.x + layout.boardWidthPx, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = COLOR_BOARD_BORDER;
  ctx.lineWidth = 2;
  ctx.strokeRect(origin.x, origin.y, layout.boardWidthPx, layout.boardHeightPx);

  // 坐标刻度（每 5"）
  ctx.save();
  ctx.fillStyle = COLOR_MUTED;
  ctx.font = `10px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (let inch = 5; inch < params.board.widthIn; inch += 5) {
    const p = worldToCanvas(layout, { x: inch, y: 0 });
    ctx.fillText(`${inch}″`, p.x, origin.y - 4);
  }
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let inch = 5; inch < params.board.depthIn; inch += 5) {
    const p = worldToCanvas(layout, { x: 0, y: inch });
    ctx.fillText(`${inch}″`, origin.x - 5, p.y);
  }
  ctx.restore();
}

function drawZones(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const { highlights } = view;
  for (const zone of highlights.dropZones) {
    pathPolygon(ctx, layout, zone.polygon);
    ctx.fillStyle = hexToRgba(zone.color, zone.active ? 0.2 : 0.1);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = hexToRgba(zone.color, zone.active ? 0.95 : 0.55);
    ctx.lineWidth = zone.active ? 2.4 : 1.4;
    if (zone.active) ctx.setLineDash([8, 4]);
    ctx.stroke();
    ctx.restore();
    const center = polygonCentroidPx(layout, zone.polygon);
    drawPill(
      ctx,
      `${zone.label} 部署区${zone.active ? " · 当前部署" : ""}`,
      center.x,
      center.y - 8,
      hexToRgba(zone.color, 0.26),
      COLOR_TEXT,
      { fontSize: 11, borderColor: hexToRgba(zone.color, 0.7) },
    );
  }

  for (const option of highlights.edgeOptions) {
    pathPolygon(ctx, layout, option.polygon);
    ctx.fillStyle = hexToRgba(option.color, 0.16);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = hexToRgba(option.color, 0.9);
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 4]);
    ctx.stroke();
    ctx.restore();
    const center = polygonCentroidPx(layout, option.polygon);
    // 四条边的文字不要互相盖住：横向边文字放在带中心，纵向边旋转不需要，直接放中心。
    drawPill(
      ctx,
      option.label,
      center.x,
      center.y,
      hexToRgba(option.color, 0.28),
      COLOR_TEXT,
      { fontSize: 12, borderColor: hexToRgba(option.color, 0.8) },
    );
  }
}

function drawFeatures(ctx: CanvasRenderingContext2D, layout: BoardLayout, state: GameState): void {
  for (const terrain of state.terrain) {
    pathPolygon(ctx, layout, terrain.outline);
    const color =
      terrain.kind === "blocking"
        ? "#64748b"
        : terrain.kind === "heavy"
          ? "#94a3b8"
          : terrain.kind === "light"
            ? "#fbbf24"
            : terrain.kind === "vantage"
              ? "#c084fc"
              : "#38bdf8";
    ctx.fillStyle = hexToRgba(color, terrain.kind === "blocking" ? 0.45 : 0.2);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = terrain.kind === "blocking" ? 2 : 1.2;
    if (terrain.kind !== "blocking") ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();
  }

  for (const objective of state.objectives) {
    pathPolygon(ctx, layout, objective.zone);
    ctx.fillStyle = "rgba(245, 158, 11, 0.16)";
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
    const center = polygonCentroidPx(layout, objective.zone);
    drawPill(
      ctx,
      state.approvedOps
        ? `合成目标 ${objective.id === "ao-centre" ? "中央" : objective.id === "ao-alpha" ? "Alpha 主场" : objective.id === "ao-beta" ? "Beta 主场" : objective.id}${objective.controller ? ` · ${teamLabel(objective.controller)}` : " · 中立/争夺"}`
        : objectiveBoardLabel(objective),
      center.x,
      center.y,
      "rgba(120, 53, 15, 0.85)",
      "#fde68a",
      { fontSize: 11, borderColor: "rgba(245, 158, 11, 0.8)" },
    );
  }

  for (const ap of state.accessPoints) {
    const a = worldToCanvas(layout, ap.accessPoint.a);
    const b = worldToCanvas(layout, ap.accessPoint.b);
    ctx.save();
    ctx.strokeStyle = ap.status === "closed" ? "#fb7185" : "#34d399";
    ctx.lineWidth = 4;
    if (ap.status === "open") ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    drawPill(
      ctx,
      `${ap.kind === "hatchway" ? "舱门" : "破障点"} ${ap.id}（${ap.status === "open" ? "开" : "关"}）`,
      mid.x,
      mid.y - 10,
      "rgba(15, 23, 42, 0.85)",
      COLOR_TEXT,
      { fontSize: 10 },
    );
  }

  for (const pad of state.teleportPads) {
    const c = worldToCanvas(layout, pad.position);
    ctx.save();
    drawCircle(ctx, c.x, c.y, pad.radiusIn * layout.scale);
    ctx.fillStyle = "rgba(192, 132, 252, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "#c084fc";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.restore();
  }
}

function drawMeasure(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const measure = view.measure;
  if (!measure) return;
  const from = worldToCanvas(layout, measure.from);
  const to = worldToCanvas(layout, measure.to);
  ctx.save();
  ctx.strokeStyle = measure.color;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  for (const end of [from, to]) {
    drawCircle(ctx, end.x, end.y, 4.5);
    ctx.fillStyle = measure.color;
    ctx.fill();
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();

  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  drawPill(ctx, measure.label, midX, midY - 12, measure.color, "#0b1220", {
    fontSize: 12,
    borderColor: "#0b1220",
  });
  if (measure.statusText) {
    drawPill(
      ctx,
      measure.statusText,
      midX,
      midY + 14,
      "rgba(8, 15, 28, 0.88)",
      COLOR_TEXT,
      { fontSize: 10, paddingX: 6, paddingY: 3, borderColor: hexToRgba(measure.color, 0.75) },
    );
  }
}

function drawMoveRings(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  if (view.highlights.moveRings.length === 0) return;
  const focus = view.operatives.find((o) => o.id === view.highlights.focusActorId);
  if (!focus) return;
  const center = worldToCanvas(layout, focus.position);
  ctx.save();
  for (const ring of view.highlights.moveRings) {
    drawCircle(ctx, center.x, center.y, ring.radiusIn * layout.scale);
    ctx.strokeStyle = hexToRgba(ring.color, 0.85);
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 5]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMoveTargets(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const focus = view.operatives.find((o) => o.id === view.highlights.focusActorId);
  const targets: MoveTargetVM[] = view.highlights.moveTargets;
  if (targets.length === 0) return;
  const filtered =
    view.moveMode === null
      ? targets.filter((t) => t.kind !== "finish_move")
      : targets.filter((t) => t.kind === view.moveMode);
  ctx.save();
  for (const target of filtered) {
    const p = worldToCanvas(layout, target.point);
    if (focus && Math.hypot(target.point.x - focus.position.x, target.point.y - focus.position.y) < 0.05) {
      continue; // 原地 finish_move 用面板按钮表达，避免与干员棋子重叠。
    }
    const active = view.moveMode !== null;
    drawCircle(ctx, p.x, p.y, active ? 4.2 : 2.3);
    ctx.fillStyle = hexToRgba(target.color, active ? 0.95 : 0.55);
    ctx.fill();
    if (active) {
      ctx.strokeStyle = "rgba(8, 15, 28, 0.8)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDeployHighlights(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const deploy = view.highlights.deploy;
  if (!deploy.opId) return;
  const color = teamColor(
    view.operatives.find((o) => o.id === deploy.opId)?.team ?? view.session.state.activeTeam ?? "alpha",
  );
  ctx.save();
  for (const candidate of deploy.points) {
    const p = worldToCanvas(layout, candidate.point);
    drawCircle(ctx, p.x, p.y, 2.6);
    ctx.fillStyle = hexToRgba(color, 0.8);
    ctx.fill();
  }
  ctx.restore();

  if (view.deployPreview) {
    drawPointPreview(
      ctx,
      layout,
      view.deployPreview.point,
      deploy.baseRadius,
      view.deployPreview.legal,
      view.deployPreview.legal ? "可放置" : (view.deployPreview.reason ?? "不可放置"),
      view.deployPreview.legal ? COLOR_OK : COLOR_BAD,
    );
  }
}

function drawPointPreview(
  ctx: CanvasRenderingContext2D,
  layout: BoardLayout,
  point: Point,
  baseRadius: number,
  legal: boolean,
  text: string,
  color: string,
): void {
  const p = worldToCanvas(layout, point);
  const r = baseRadius * layout.scale;
  ctx.save();
  drawCircle(ctx, p.x, p.y, r);
  ctx.fillStyle = hexToRgba(color, 0.24);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.setLineDash([5, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  drawCircle(ctx, p.x, p.y, Math.min(4, r));
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  drawPill(ctx, text, p.x, Math.max(14, p.y - r - 12), "rgba(8, 15, 28, 0.9)", color, {
    fontSize: 11,
    borderColor: color,
    paddingX: 5,
  });
  void legal;
}

function drawMovePreview(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const preview = view.movePreview;
  if (!preview) return;
  const actor = view.operatives.find((o) => o.id === view.highlights.focusActorId);
  const color = preview.legal ? COLOR_OK : COLOR_BAD;
  if (actor) {
    const from = worldToCanvas(layout, actor.position);
    const to = worldToCanvas(layout, preview.point);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
    const dist = Math.hypot(preview.point.x - actor.position.x, preview.point.y - actor.position.y);
    drawPill(
      ctx,
      `${dist.toFixed(2)}″`,
      (from.x + to.x) / 2,
      (from.y + to.y) / 2 - 10,
      "rgba(8, 15, 28, 0.9)",
      color,
      { fontSize: 11, borderColor: color },
    );
  }
  drawPointPreview(
    ctx,
    layout,
    preview.point,
    actor?.baseRadius ?? 1,
    preview.legal,
    preview.legal ? "可移动" : (preview.reason ?? "不可移动"),
    color,
  );
}

function drawTargets(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  for (const target of view.highlights.targets) {
    const p = worldToCanvas(layout, target.position);
    const r = target.baseRadius * layout.scale + 5;
    const selected = view.selectedTargetId === target.targetId;
    ctx.save();
    drawCircle(ctx, p.x, p.y, r);
    ctx.strokeStyle = target.color;
    ctx.lineWidth = selected ? 4 : 3;
    if (!selected) ctx.setLineDash([7, 4]);
    ctx.stroke();
    if (selected) {
      ctx.setLineDash([]);
      drawCircle(ctx, p.x, p.y, r + 5);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
    const coverText = target.cover?.label ?? "掩体未知";
    drawPill(
      ctx,
      `${target.label} · ${coverText}`,
      p.x,
      Math.max(12, p.y - r - 11),
      "rgba(8, 15, 28, 0.9)",
      COVER_COLORS[target.cover?.grade ?? "none"],
      { fontSize: 10, borderColor: target.color, paddingX: 4 },
    );
  }
}

function drawOperatives(ctx: CanvasRenderingContext2D, layout: BoardLayout, view: GameView): void {
  const onGuardIds = new Set(view.operatives.filter((o) => o.onGuard).map((o) => o.id));
  for (const op of view.operatives) {
    if (!op.deployed || !op.alive) continue;
    const p = worldToCanvas(layout, op.position);
    const r = op.baseRadius * layout.scale;
    const ready = op.activationState === "ready";

    // 外圈状态环
    ctx.save();
    if (onGuardIds.has(op.id)) {
      drawCircle(ctx, p.x, p.y, r + 7);
      ctx.strokeStyle = COLOR_GUARD;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (op.isActive) {
      drawCircle(ctx, p.x, p.y, r + 3.5);
      ctx.strokeStyle = op.isCounteracting ? "#f472b6" : COLOR_ACTIVE;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (view.selectedOperativeId === op.id) {
      drawCircle(ctx, p.x, p.y, r + 6);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (op.statuses.includes(SHOCKWAVE_TOKEN)) {
      // Shockwave token：琥珀色点划线外环（§36/§38）
      drawCircle(ctx, p.x, p.y, r + 10);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // 棋子本体
    ctx.save();
    if (!ready) ctx.globalAlpha = 0.58;
    drawCircle(ctx, p.x, p.y, r);
    ctx.fillStyle = op.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(6, 12, 24, 0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // 顶部高光
    ctx.beginPath();
    ctx.arc(p.x - r * 0.28, p.y - r * 0.32, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.fill();
    ctx.restore();

    // Order 徽标（E / C / ?）
    const badgeX = p.x + r * 0.72;
    const badgeY = p.y - r * 0.72;
    const badgeR = Math.max(8, r * 0.34);
    ctx.save();
    drawCircle(ctx, badgeX, badgeY, badgeR);
    ctx.fillStyle = op.order === "engage" ? "#f97316" : op.order === "conceal" ? "#0ea5e9" : "#64748b";
    ctx.fill();
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(badgeR * 1.15)}px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(op.order === "engage" ? "E" : op.order === "conceal" ? "C" : "?", badgeX, badgeY + 0.5);
    ctx.restore();

    // 伤口条
    const barW = r * 1.8;
    const barH = 4;
    const barX = p.x - barW / 2;
    const barY = p.y + r + 3;
    const ratio = op.woundsMax > 0 ? Math.max(0, Math.min(1, op.woundsCurrent / op.woundsMax)) : 0;
    ctx.save();
    ctx.fillStyle = "rgba(8, 15, 28, 0.85)";
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = ratio > 0.5 ? "#4ade80" : ratio > 0.25 ? "#fbbf24" : "#f87171";
    ctx.fillRect(barX, barY, barW * ratio, barH);
    ctx.restore();

    // 名字
    drawOutlinedText(
      ctx,
      op.label,
      p.x,
      barY + barH + 8,
      ready ? COLOR_TEXT : COLOR_MUTED,
      `600 ${r >= 22 ? 10 : 9}px ${FONT_STACK}`,
      Math.max(64, layout.scale * 3.6),
    );
  }
}

export interface RenderBoardOptions {
  ctx: CanvasRenderingContext2D;
  view: GameView;
  layout: BoardLayout;
}

/** 画出整张棋盘（所有层）。调用方负责按 devicePixelRatio 设置 ctx transform。 */
export function renderBoard(options: RenderBoardOptions): void {
  const { ctx, view, layout } = options;
  const params = view.session.params;
  ctx.save();
  ctx.clearRect(0, 0, layout.cssWidth, layout.cssHeight);
  drawBoardBase(ctx, layout, params);
  drawZones(ctx, layout, view);
  drawFeatures(ctx, layout, view.session.state);
  drawMoveRings(ctx, layout, view);
  drawDeployHighlights(ctx, layout, view);
  drawMoveTargets(ctx, layout, view);
  drawTargets(ctx, layout, view);
  drawOperatives(ctx, layout, view);
  drawMovePreview(ctx, layout, view);
  drawMeasure(ctx, layout, view);
  ctx.restore();
}
