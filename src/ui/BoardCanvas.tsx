"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from "react";
import { useGameStore } from "./gameStore";
import { canvasToWorld, computeBoardLayout, renderBoard } from "./renderBoard";
import { findOperativeAtPoint, type GameView } from "./viewModel";
import type { Point } from "./engineBridge";

interface DragState {
  mode: "deploy" | "move" | "measure" | null;
  pointerId: number | null;
  moved: boolean;
  measureFrom: Point | null;
}

export interface BoardCanvasProps {
  view: GameView;
}

/**
 * Canvas 2D 棋盘交互组件（M6）。
 * - 选择模式：点击干员/目标/部署边/落点，全部转成语义调用（engineBridge 预览或 Action）。
 * - 部署/移动模式：按住拖动或鼠标悬停实时预览合法性，松开提交；非法时显示原因不提交。
 * - 测距模式：按住拖出一条线，实时显示英寸距离与射程/视线颜色。
 */
export function BoardCanvas({ view }: BoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState>({ mode: null, pointerId: null, moved: false, measureFrom: null });
  const [cssWidth, setCssWidth] = useState(900);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setCssWidth(Math.max(320, Math.min(1200, w)));
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const layout = useMemo(
    () => computeBoardLayout(cssWidth, view.session.params),
    [cssWidth, view.session.params],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const pixelW = Math.round(layout.cssWidth * dpr);
    const pixelH = Math.round(layout.cssHeight * dpr);
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderBoard({ ctx, view, layout });
  }, [view, layout]);

  const clientToWorld = (clientX: number, clientY: number): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cssX =
      rect.width > 0 ? ((clientX - rect.left) / rect.width) * layout.cssWidth : clientX - rect.left;
    const cssY =
      rect.height > 0 ? ((clientY - rect.top) / rect.height) * layout.cssHeight : clientY - rect.top;
    return canvasToWorld(layout, cssX, cssY);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const point = clientToWorld(e.clientX, e.clientY);
    if (!point) return;
    const s = useGameStore.getState();
    const state = view.session.state;

    if (view.activeTool === "measure") {
      dragRef.current = { mode: "measure", pointerId: e.pointerId, moved: false, measureFrom: point };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* jsdom / 不支持 pointer capture 的环境忽略 */
      }
      s.measureAt(point, point);
      return;
    }

    if (state.phase === "deploy") {
      if (Object.keys(state.dropZones).length === 0) {
        s.boardClick(point);
        return;
      }
      dragRef.current = { mode: "deploy", pointerId: e.pointerId, moved: false, measureFrom: null };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      s.previewDeployAt(point);
      return;
    }

    if (state.phase === "turning_point" && state.subPhase === "firefight") {
      if (view.moveMode === "onslaught_charge" && view.highlights.focusActorId !== null) {
        const hit = findOperativeAtPoint(view, point);
        const onslaughtTarget =
          hit !== null &&
          view.highlights.targets.some(
            (t) => t.targetId === hit.id && t.kinds.includes("onslaught_charge"),
          );
        if (hit && onslaughtTarget) {
          s.boardClick(point);
          return;
        }
      }
      if (view.moveMode !== null && view.highlights.focusActorId !== null) {
        dragRef.current = { mode: "move", pointerId: e.pointerId, moved: false, measureFrom: null };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        s.previewMoveAt(point);
        return;
      }
      s.boardClick(point);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const point = clientToWorld(e.clientX, e.clientY);
    if (!point) return;
    const s = useGameStore.getState();
    const drag = dragRef.current;
    const state = view.session.state;

    if (drag.mode === "measure" && drag.measureFrom) {
      drag.moved = true;
      s.measureAt(drag.measureFrom, point);
      return;
    }
    if (drag.mode === "deploy") {
      drag.moved = true;
      s.previewDeployAt(point);
      return;
    }
    if (drag.mode === "move") {
      drag.moved = true;
      s.previewMoveAt(point);
      return;
    }

    // 未按下时的悬停实时预览
    if (view.activeTool !== "select") return;
    if (state.phase === "deploy" && Object.keys(state.dropZones).length > 0) {
      s.previewDeployAt(point);
      return;
    }
    if (
      state.phase === "turning_point" &&
      state.subPhase === "firefight" &&
      view.moveMode !== null &&
      view.highlights.focusActorId !== null
    ) {
      s.previewMoveAt(point);
    }
  };

  const finishDrag = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag.mode === null) return;
    if (drag.pointerId !== null && drag.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    const mode = drag.mode;
    dragRef.current = { mode: null, pointerId: null, moved: false, measureFrom: null };
    const s = useGameStore.getState();
    if (mode === "deploy") {
      if (s.deployPreview) s.commitDeployPreview();
      else s.clearDeployPreview();
    } else if (mode === "move") {
      if (s.movePreview) s.commitMovePreview();
      else s.clearMovePreview();
    }
    // measure 保留最后一条测距线
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    dragRef.current = { mode: null, pointerId: null, moved: false, measureFrom: null };
  };

  const handlePointerLeave = () => {
    if (dragRef.current.mode !== null) return;
    const s = useGameStore.getState();
    if (s.deployPreview) s.clearDeployPreview();
    if (s.movePreview) s.clearMovePreview();
  };

  const handleDragOver = (e: ReactDragEvent<HTMLCanvasElement>) => {
    if (view.session.state.phase !== "deploy") return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const point = clientToWorld(e.clientX, e.clientY);
    if (point) useGameStore.getState().previewDeployAt(point);
  };

  const handleDrop = (e: ReactDragEvent<HTMLCanvasElement>) => {
    if (view.session.state.phase !== "deploy") return;
    e.preventDefault();
    const point = clientToWorld(e.clientX, e.clientY);
    if (!point) return;
    const s = useGameStore.getState();
    s.previewDeployAt(point);
    const after = useGameStore.getState();
    if (after.deployPreview) after.commitDeployPreview();
  };

  const cursor =
    view.activeTool === "measure"
      ? "crosshair"
      : view.moveMode !== null
        ? "crosshair"
        : view.session.state.phase === "deploy" &&
            Object.keys(view.session.state.dropZones).length > 0
          ? "copy"
          : view.canInteractWithBoard
            ? "pointer"
            : "default";

  return (
    <div ref={containerRef} className="board-wrap" data-testid="board-wrap">
      <canvas
        ref={canvasRef}
        className="board-canvas"
        data-testid="board-canvas"
        aria-label="Kill Team 棋盘（30×22 英寸）"
        style={{ width: layout.cssWidth, height: layout.cssHeight, cursor, touchAction: "none" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      />
    </div>
  );
}
