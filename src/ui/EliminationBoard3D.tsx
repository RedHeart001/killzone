"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import * as THREE from "three";
import { useGameStore } from "./gameStore";
import { findOperativeAtPoint, type GameView } from "./viewModel";
import type { Point } from "./engineBridge";
import {
  FALLBACK_HEIGHT,
  FALLBACK_WIDTH,
  applyRigToCamera,
  applyPovToCamera,
  arenaSignature,
  buildDefaultRig,
  buildFocusRig,
  buildFullRig,
  buildPovView,
  clientToGroundInch,
  inchToWorldPoint,
  normalizeWheelDelta,
  orbitRig,
  panRig,
  pickFocusPoint,
  polygonCentroid,
  shapePointsForOutline,
  turnPov,
  zoomPov,
  zoomRig,
  type ArenaExtents,
  type OrbitRig,
  type PovView,
} from "./eliminationBoard3DMath";

/**
 * 全灭决斗的 Three.js 3D 棋盘（纯显示 + 输入翻译层）。
 *
 * 所有规则判定仍在 engine / gameStore 中：本组件只做「屏幕 → 地面英寸点」的拾取，
 * 并按 BoardCanvas 完全相同的语义调用 store 动作（measureAt / previewDeployAt / previewMoveAt /
 * boardClick / commit* / clear*）。不读规则、不判合法、不写视角到 store 或 URL。
 *
 * 鼠标：左键 = 棋盘操作（与 2D 相同）；右键拖动 = 旋转；中键或 Shift+左键 = 平移；滚轮 = 缩放。
 * 相机状态完全在组件本地。WebGLRenderer 只在 useEffect 中创建，SSR / jsdom 安全；
 * 无法创建 WebGL 时渲染 board-3d-fallback 文字提示而不抛错。
 */

type Status = "loading" | "ready" | "failed";
type CameraPreset = "full" | "focus" | "custom";
type Disposable = { dispose(): void };
type ArenaObstacle = NonNullable<
  GameView["session"]["state"]["eliminationArena"]
>["obstacles"][number];

interface GameDragState {
  mode: "deploy" | "move" | "measure" | null;
  pointerId: number | null;
  measureFrom: Point | null;
}

interface CameraDragState {
  kind: "orbit" | "pan";
  pointerId: number;
  lastX: number;
  lastY: number;
}

interface Board3DWorld {
  updateView(view: GameView): void;
  /** 进入头眼高度的本地观看视角；不合格时返回 false。null 退出并恢复原镜头。 */
  setPov(operativeId: string | null): boolean;
  full(): void;
  focus(): void;
  reset(): void;
  dispose(): void;
}

interface CreateBoardWorldOptions {
  host: HTMLDivElement;
  mount: HTMLDivElement;
  getView: () => GameView;
  onPreset: (preset: CameraPreset) => void;
  onPovChange: (operativeId: string | null) => void;
}

const MOVE_KIND_LABEL: Record<string, string> = {
  reposition: "重新部署",
  dash: "冲刺",
  fall_back: "后撤",
  charge: "冲锋",
  finish_move: "完成移动",
  onslaught_charge: "猛攻冲锋",
};

function moveKindLabel(kind: string): string {
  return MOVE_KIND_LABEL[kind] ?? kind;
}

function extentsFromView(view: GameView): ArenaExtents {
  const arena = view.session.state.eliminationArena;
  if (arena) return { widthIn: arena.widthIn, depthIn: arena.depthIn };
  return {
    widthIn: view.session.params.board.widthIn,
    depthIn: view.session.params.board.depthIn,
  };
}

function cursorForView(view: GameView): string {
  if (view.activeTool === "measure") return "crosshair";
  if (view.moveMode !== null) return "crosshair";
  if (
    view.session.state.phase === "deploy" &&
    Object.keys(view.session.state.dropZones).length > 0
  ) {
    return "copy";
  }
  return view.canInteractWithBoard ? "pointer" : "default";
}

function buildHudText(view: GameView): string {
  if (view.measure) return `测距 ${view.measure.label} · ${view.measure.statusText}`;
  if (view.deployPreview) {
    const p = view.deployPreview;
    return p.legal
      ? "部署预览：可以放置（松开左键提交）"
      : `部署预览：不可放置${p.reason ? ` — ${p.reason}` : ""}`;
  }
  if (view.movePreview) {
    const p = view.movePreview;
    const label = moveKindLabel(p.kind);
    return p.legal
      ? `移动预览：${label}（可以移动，松开左键提交）`
      : `移动预览：${label} 不可用${p.reason ? ` — ${p.reason}` : ""}`;
  }
  if (view.activeTool === "measure") return "测距：在地面按住左键拖出测量线";
  if (view.moveMode !== null) {
    return `移动：在地面按住左键拖动或点击落点（${moveKindLabel(view.moveMode)}）`;
  }
  if (view.session.state.phase === "deploy") {
    return Object.keys(view.session.state.dropZones).length === 0
      ? "部署：点击场地边缘选择部署区"
      : "部署：点击地面落点，或从干员卡拖到场地";
  }
  return "左键：选择 / 操作 · 右键拖动：旋转 · 滚轮：缩放 · 中键或 Shift+左键：平移";
}

function readHostSize(host: HTMLElement): { width: number; height: number } {
  const rect = host.getBoundingClientRect();
  let width = Math.round(host.clientWidth || rect.width || 0);
  let height = Math.round(host.clientHeight || rect.height || 0);
  if (!(width > 0)) width = FALLBACK_WIDTH;
  if (!(height > 0)) height = Math.round(width * (FALLBACK_HEIGHT / FALLBACK_WIDTH));
  return { width: Math.max(240, width), height: Math.max(240, height) };
}

function disposeOwned(items: Disposable[]): void {
  for (const item of items) {
    try {
      item.dispose();
    } catch {
      /* 忽略单个资源释放失败 */
    }
  }
}

interface ResourceCache {
  geom(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry;
  mat(key: string, make: () => THREE.Material): THREE.Material;
  dispose(): void;
}

function createResourceCache(): ResourceCache {
  const geometries = new Map<string, THREE.BufferGeometry>();
  const materials = new Map<string, THREE.Material>();
  return {
    geom(key, make) {
      const existing = geometries.get(key);
      if (existing) return existing;
      const created = make();
      geometries.set(key, created);
      return created;
    },
    mat(key, make) {
      const existing = materials.get(key);
      if (existing) return existing;
      const created = make();
      materials.set(key, created);
      return created;
    },
    dispose() {
      for (const geometry of geometries.values()) geometry.dispose();
      for (const material of materials.values()) material.dispose();
      geometries.clear();
      materials.clear();
    },
  };
}

function mixWithWhite(color: string, amount: number): string {
  const mixed = new THREE.Color(color);
  mixed.lerp(new THREE.Color("#ffffff"), amount);
  return `#${mixed.getHexString()}`;
}

// ---------------------------------------------------------------------------
// CanvasTexture 文字牌：在 3D 场景内随相机移动（depthTest 关闭，永远可读）。
// ---------------------------------------------------------------------------

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

interface SpriteBundle {
  sprite: THREE.Sprite;
  disposables: Disposable[];
}

function createTextSprite(text: string, accent: string): SpriteBundle | null {
  if (typeof document === "undefined") return null;
  const rows = text.split("\n").filter((row) => row.trim().length > 0);
  if (rows.length === 0) return null;
  const canvas = document.createElement("canvas");
  const measureCtx = canvas.getContext("2d");
  if (!measureCtx) return null;
  const fontPx = 32;
  const padX = 20;
  const padY = 12;
  const gap = 8;
  const font = `600 ${fontPx}px "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif`;
  measureCtx.font = font;
  let textWidth = 0;
  for (const row of rows) textWidth = Math.max(textWidth, measureCtx.measureText(row).width);
  const lineHeight = fontPx + gap;
  const cssWidth = Math.max(40, Math.ceil(textWidth + padX * 2));
  const cssHeight = Math.ceil(rows.length * lineHeight - gap + padY * 2);
  const dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
  canvas.width = Math.ceil(cssWidth * dpr);
  canvas.height = Math.ceil(cssHeight * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  roundRectPath(ctx, 1.5, 1.5, cssWidth - 3, cssHeight - 3, 14);
  ctx.fillStyle = "rgba(4, 9, 18, 0.9)";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#f1f5f9";
  rows.forEach((row, index) => {
    ctx.fillText(row, padX, padY + fontPx / 2 + index * lineHeight);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(material);
  const heightIn = rows.length <= 1 ? 0.82 : rows.length === 2 ? 1.42 : 0.72 * rows.length;
  sprite.scale.set(heightIn * (cssWidth / cssHeight), heightIn, 1);
  sprite.renderOrder = 999;
  return { sprite, disposables: [texture, material] };
}

// ---------------------------------------------------------------------------
// Three.js 世界（仅在浏览器 effect 中调用）
// ---------------------------------------------------------------------------

function createBoardWorld(options: CreateBoardWorldOptions): Board3DWorld {
  const { host, mount, getView, onPreset, onPovChange } = options;
  let extents = extentsFromView(getView());
  let size = readHostSize(host);
  let aspect = size.width / size.height;
  let rig: OrbitRig = buildDefaultRig(extents, aspect);
  let preset: CameraPreset = "full";
  let staticGroup: THREE.Group | null = null;
  let staticOwned: Disposable[] = [];
  let staticSignature: string | null = null;
  let dynamicGroup: THREE.Group | null = null;
  let dynamicOwned: Disposable[] = [];
  let disposed = false;
  // 主视角只是本地渲染镜头：不写入 store、回放或快照。
  let pov: PovView | null = null;
  let savedRig: OrbitRig | null = null;
  let savedPreset: CameraPreset = "full";
  let povDrag: { pointerId: number; lastX: number; lastY: number } | null = null;

  // --- Renderer：只在 effect 内调用；构造失败（无 WebGL）会抛出，由组件捕获显示 fallback ---
  const canvas = document.createElement("canvas");
  canvas.setAttribute("data-testid", "board-3d-canvas");
  canvas.setAttribute("aria-label", "3D 决斗场棋盘画布：左键操作，右键拖动旋转，滚轮缩放");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none;";
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  try {
    renderer.setPixelRatio(
      Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2),
    );
    renderer.setSize(size.width, size.height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    mount.appendChild(canvas);
  } catch (error) {
    renderer.dispose();
    throw error;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060a13);
  const camera = new THREE.PerspectiveCamera(rig.fov, aspect, 0.1, 2000);
  applyRigToCamera(camera, rig, aspect);

  scene.add(new THREE.HemisphereLight(0xbcd7ff, 0x1a2130, 1.35));
  scene.add(new THREE.AmbientLight(0xffffff, 0.22));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.8);
  sun.position.set(14, 30, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -26;
  sun.shadow.camera.right = 26;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -26;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  const resources = createResourceCache();

  const standardMaterial = (
    key: string,
    params: THREE.MeshStandardMaterialParameters,
  ): THREE.MeshStandardMaterial =>
    resources.mat(`std|${key}`, () => new THREE.MeshStandardMaterial(params)) as THREE.MeshStandardMaterial;
  const basicMaterial = (
    color: string,
    opacity: number,
    depthTest = true,
  ): THREE.MeshBasicMaterial =>
    resources.mat(
      `basic|${color}|${opacity}|${depthTest}` ,
      () =>
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          depthTest,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
    ) as THREE.MeshBasicMaterial;
  const lineMaterial = (color: string, opacity: number): THREE.LineBasicMaterial =>
    resources.mat(
      `line|${color}|${opacity}`,
      () =>
        new THREE.LineBasicMaterial({
          color,
          transparent: opacity < 1,
          opacity,
          depthWrite: false,
          toneMapped: false,
        }),
    ) as THREE.LineBasicMaterial;

  const unitGeo = {
    unitDisc: resources.geom("unitDisc", () => new THREE.CylinderGeometry(1, 1, 1, 36)),
    unitBody: resources.geom("unitBody", () => new THREE.CylinderGeometry(0.62, 1, 1, 20)),
    unitHead: resources.geom("unitHead", () => new THREE.SphereGeometry(1, 18, 12)),
    unitCloak: resources.geom("unitCloak", () => new THREE.ConeGeometry(0.72, 1, 12)),
    unitRing: resources.geom("unitRing", () => {
      const g = new THREE.RingGeometry(0.88, 1, 56);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    unitMarker: resources.geom("unitMarker", () => {
      const g = new THREE.RingGeometry(0.68, 1, 24);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    unitDot: resources.geom("unitDot", () => {
      const g = new THREE.CircleGeometry(1, 28);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    unitDiamond: resources.geom("unitDiamond", () => new THREE.OctahedronGeometry(1, 0)),
    unitBox: resources.geom("unitBox", () => new THREE.BoxGeometry(1, 1, 1)),
    unitPlane: resources.geom("unitPlane", () => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.rotateX(-Math.PI / 2);
      return g;
    }),
    unitLine: resources.geom("unitLine", () => new THREE.CylinderGeometry(1, 1, 1, 8)),
    unitMote: resources.geom("unitMote", () => new THREE.SphereGeometry(1, 12, 8)),
  };

  // 常用材料（缓存；按队伍颜色再动态创建）
  const matSlab = standardMaterial("slab", { color: 0x0b1524, roughness: 0.72, metalness: 0.36 });
  const matPlay = standardMaterial("play-surface", {
    color: 0x152740,
    roughness: 0.92,
    metalness: 0.1,
  });
  const matOuter = standardMaterial("outer-ground", { color: 0x040810, roughness: 1, metalness: 0 });
  const matDeadBase = standardMaterial("dead-base", { color: 0x3b4658, roughness: 0.85, metalness: 0.1 });
  const matHead = standardMaterial("head", { color: 0xd7deea, roughness: 0.45, metalness: 0.25 });
  const matHeavy: THREE.Material[] = [
    standardMaterial("heavy-cap", {
      color: "#7c88f2",
      roughness: 0.42,
      metalness: 0.24,
      emissive: "#1c2060",
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    }),
    standardMaterial("heavy-side", {
      color: "#4c58be",
      roughness: 0.55,
      metalness: 0.3,
      side: THREE.DoubleSide,
    }),
  ];
  const matBlocking: THREE.Material[] = [
    standardMaterial("blocking-cap", {
      color: "#f3b35b",
      roughness: 0.46,
      metalness: 0.14,
      emissive: "#432607",
      emissiveIntensity: 0.4,
      side: THREE.DoubleSide,
    }),
    standardMaterial("blocking-side", {
      color: "#b4772a",
      roughness: 0.58,
      metalness: 0.16,
      side: THREE.DoubleSide,
    }),
  ];

  let rafId: number | null = null;
  function requestRender(): void {
    if (disposed || rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (disposed) return;
      try {
        renderer.render(scene, camera);
      } catch (error) {
        console.error("[EliminationBoard3D] 渲染失败", error);
      }
    });
  }

  function setRig(next: OrbitRig, nextPreset?: CameraPreset): void {
    rig = next;
    applyRigToCamera(camera, rig, aspect);
    if (nextPreset) {
      preset = nextPreset;
      onPreset(nextPreset);
    }
    requestRender();
  }

  function applyFull(): void {
    setRig(buildFullRig(extents, aspect, rig.yaw, rig.pitch, rig.fov), "full");
  }
  function applyFocus(): void {
    const point = pickFocusPoint(getView());
    setRig(buildFocusRig(rig, extents, aspect, point), point === null ? "full" : "focus");
  }
  function applyReset(): void {
    setRig(buildDefaultRig(extents, aspect), "full");
  }

  function eligiblePovOperative(view: GameView, id: string | null) {
    if (id === null || view.session.state.phase === "game_end") return undefined;
    const op = view.operatives.find((item) => item.id === id);
    return op && op.deployed && op.alive ? op : undefined;
  }

  function applyPovCamera(view: GameView = getView()): boolean {
    if (!pov) return false;
    const op = eligiblePovOperative(view, pov.operativeId);
    if (!op) return false;
    applyPovToCamera(camera, pov, extents, op.position, aspect);
    return true;
  }

  /** 退出只看镜头层：恢复进入前的旋转参数与预设，不改规则状态。 */
  function leavePov(restore: boolean): void {
    if (!pov) return;
    pov = null;
    povDrag = null;
    if (restore && savedRig) {
      rig = savedRig;
      preset = savedPreset;
      applyRigToCamera(camera, rig, aspect);
      onPreset(savedPreset);
      requestRender();
    }
    savedRig = null;
  }

  function setPov(operativeId: string | null): boolean {
    if (disposed) return false;
    if (operativeId === null) {
      if (pov) {
        leavePov(true);
        updateView(getView());
      }
      return true;
    }
    if (!eligiblePovOperative(getView(), operativeId)) return false;
    if (!pov) {
      savedRig = { ...rig, target: { ...rig.target } };
      savedPreset = preset;
    }
    const op = eligiblePovOperative(getView(), operativeId)!;
    pov = buildPovView(operativeId, op.team);
    drag = { mode: null, pointerId: null, measureFrom: null };
    cameraDrag = null;
    applyPovCamera();
    updateView(getView());
    return true;
  }

  function handleResize(): void {
    if (disposed) return;
    const next = readHostSize(host);
    if (next.width === size.width && next.height === size.height) return;
    size = next;
    aspect = size.width / size.height;
    renderer.setSize(size.width, size.height, false);
    if (pov) {
      applyPovCamera();
      requestRender();
      return;
    }
    if (preset === "full") {
      rig = buildFullRig(extents, aspect, rig.yaw, rig.pitch, rig.fov);
    } else if (preset === "focus") {
      rig = buildFocusRig(rig, extents, aspect, pickFocusPoint(getView()));
    }
    applyRigToCamera(camera, rig, aspect);
    requestRender();
  }

  // -------------------------------------------------------------------------
  // 静态层：台面、1 英寸网格、障碍体（与规则同一份 outline 英寸几何）
  // -------------------------------------------------------------------------

  function rebuildStatic(obstacles: readonly ArenaObstacle[]): void {
    if (staticGroup) scene.remove(staticGroup);
    disposeOwned(staticOwned);
    staticOwned = [];
    const group = new THREE.Group();
    group.name = "board-3d-static";
    const w = extents.widthIn;
    const d = extents.depthIn;

    const outer = new THREE.Mesh(unitGeo.unitPlane, matOuter);
    outer.scale.set(w * 6, 1, d * 6);
    outer.position.y = -0.62;
    group.add(outer);

    const slab = new THREE.Mesh(unitGeo.unitBox, matSlab);
    slab.scale.set(w + 1.1, 0.56, d + 1.1);
    slab.position.y = -0.28;
    slab.receiveShadow = true;
    group.add(slab);

    const play = new THREE.Mesh(unitGeo.unitPlane, matPlay);
    play.scale.set(w, 1, d);
    play.position.y = 0.002;
    play.receiveShadow = true;
    group.add(play);

    const addLineSegments = (points: number[], color: string, opacity: number): void => {
      if (points.length === 0) return;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
      staticOwned.push(geometry);
      group.add(new THREE.LineSegments(geometry, lineMaterial(color, opacity)));
    };

    // 1 英寸网格（每 5 英寸加亮）
    const minor: number[] = [];
    const major: number[] = [];
    const gridW = Math.round(w);
    const gridD = Math.round(d);
    for (let i = 0; i <= gridW; i++) {
      const x = i - w / 2;
      const target = i % 5 === 0 ? major : minor;
      target.push(x, 0.012, -d / 2, x, 0.012, d / 2);
    }
    for (let j = 0; j <= gridD; j++) {
      const z = d / 2 - j;
      const target = j % 5 === 0 ? major : minor;
      target.push(-w / 2, 0.012, z, w / 2, 0.012, z);
    }
    addLineSegments(minor, "#3b5878", 0.38);
    addLineSegments(major, "#6f93b8", 0.52);

    const borderGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-w / 2, 0.03, d / 2),
      new THREE.Vector3(w / 2, 0.03, d / 2),
      new THREE.Vector3(w / 2, 0.03, -d / 2),
      new THREE.Vector3(-w / 2, 0.03, -d / 2),
    ]);
    staticOwned.push(borderGeometry);
    group.add(new THREE.LineLoop(borderGeometry, lineMaterial("#9dc4ea", 0.9)));

    // 障碍：同一份 outline → Shape → ExtrudeGeometry（与规则几何完全同源）
    obstacles.forEach((obstacle, index) => {
      const shapePoints = shapePointsForOutline(obstacle.outline, extents);
      if (shapePoints.length < 3) return;
      const shape = new THREE.Shape(shapePoints.map((p) => new THREE.Vector2(p.x, p.y)));
      const depth = Math.max(0.2, obstacle.heightIn);
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        steps: 1,
        curveSegments: 1,
      });
      geometry.rotateX(-Math.PI / 2);
      staticOwned.push(geometry);
      const mesh = new THREE.Mesh(geometry, obstacle.kind === "blocking" ? matBlocking : matHeavy);
      mesh.name = `obstacle-${obstacle.id || index}`;
      mesh.position.y = 0.012;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      const edges = new THREE.EdgesGeometry(geometry, 24);
      staticOwned.push(edges);
      const edgeColor = obstacle.kind === "blocking" ? "#ffe4b0" : "#d7dcff";
      const edgeMesh = new THREE.LineSegments(edges, lineMaterial(edgeColor, 0.62));
      edgeMesh.position.y = 0.012;
      group.add(edgeMesh);
    });

    staticGroup = group;
    scene.add(group);
  }

  function removeDynamic(): void {
    if (dynamicGroup) scene.remove(dynamicGroup);
    disposeOwned(dynamicOwned);
    dynamicGroup = null;
    dynamicOwned = [];
  }

  // -------------------------------------------------------------------------
  // 动态层：范围、部署/移动提示、干员、预览、测距线与 3D 文字牌
  // -------------------------------------------------------------------------

  function buildDynamicLayer(
    view: GameView,
    povOperativeId: string | null,
  ): { group: THREE.Group; owned: Disposable[] } {
    const owned: Disposable[] = [];
    const group = new THREE.Group();
    group.name = "board-3d-dynamic";
    const highlights = view.highlights;
    const operatives = view.operatives;

    const addRing = (
      x: number,
      z: number,
      radius: number,
      color: string,
      opacity: number,
      y: number,
      renderOrder: number,
      shared: "ring" | "marker" = "ring",
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        shared === "ring" ? unitGeo.unitRing : unitGeo.unitMarker,
        basicMaterial(color, opacity),
      );
      mesh.position.set(x, y, z);
      mesh.scale.set(radius, 1, radius);
      mesh.renderOrder = renderOrder;
      group.add(mesh);
      return mesh;
    };

    const addDisc = (
      x: number,
      z: number,
      radius: number,
      color: string,
      opacity: number,
      y: number,
      renderOrder: number,
    ): void => {
      const mesh = new THREE.Mesh(unitGeo.unitDot, basicMaterial(color, opacity));
      mesh.position.set(x, y, z);
      mesh.scale.set(radius, 1, radius);
      mesh.renderOrder = renderOrder;
      group.add(mesh);
    };

    const addLabel = (text: string, accent: string, x: number, y: number, z: number): void => {
      const bundle = createTextSprite(text, accent);
      if (!bundle) return;
      bundle.sprite.position.set(x, y, z);
      group.add(bundle.sprite);
      for (const item of bundle.disposables) owned.push(item);
    };

    const addArea = (
      polygon: readonly Point[],
      color: string,
      fillOpacity: number,
      strokeOpacity: number,
      renderOrder: number,
    ): void => {
      if (polygon.length < 3) return;
      const shape = new THREE.Shape(
        shapePointsForOutline(polygon, extents).map((p) => new THREE.Vector2(p.x, p.y)),
      );
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateX(-Math.PI / 2);
      owned.push(geometry);
      const fill = new THREE.Mesh(geometry, basicMaterial(color, fillOpacity));
      fill.position.y = 0.014;
      fill.renderOrder = renderOrder;
      group.add(fill);
      const loopPoints = polygon.map((p) => {
        const wpt = inchToWorldPoint(p, extents, 0.03);
        return new THREE.Vector3(wpt.x, wpt.y, wpt.z);
      });
      const loopGeometry = new THREE.BufferGeometry().setFromPoints(loopPoints);
      owned.push(loopGeometry);
      const loop = new THREE.LineLoop(loopGeometry, lineMaterial(color, strokeOpacity));
      loop.renderOrder = renderOrder + 1;
      group.add(loop);
    };

    // 主视角只保留其他干员的立体轮廓；隐藏自己、所有高亮、范围、骰子牌与预览线。
    if (povOperativeId !== null) {
      for (const op of operatives) {
        if (!op.deployed || op.id === povOperativeId) continue;
        const wpt = inchToWorldPoint(op.position, extents, 0);
        const r = Math.max(0.22, op.baseRadius);
        const base = new THREE.Mesh(
          unitGeo.unitDisc,
          op.alive ? standardMaterial(`pov-base|${op.color}`, { color: op.color, roughness: 0.5, metalness: 0.2 }) : matDeadBase,
        );
        base.position.set(wpt.x, 0.066, wpt.z);
        base.scale.set(r, 0.12, r);
        group.add(base);
        if (op.alive) {
          const bodyHeight = 1.15;
          const body = new THREE.Mesh(
            unitGeo.unitBody,
            standardMaterial(`pov-body|${op.color}`, {
              color: mixWithWhite(op.color, 0.24),
              roughness: 0.42,
              metalness: 0.22,
              emissive: op.color,
              emissiveIntensity: 0.12,
            }),
          );
          body.position.set(wpt.x, 0.126 + bodyHeight / 2, wpt.z);
          body.scale.set(r * 0.55, bodyHeight, r * 0.55);
          group.add(body);
          const headRadius = Math.max(0.16, r * 0.33);
          const head = new THREE.Mesh(unitGeo.unitHead, matHead);
          head.position.set(wpt.x, 0.126 + bodyHeight + headRadius * 0.72, wpt.z);
          head.scale.setScalar(headRadius);
          group.add(head);
        } else {
          const xMaterial = basicMaterial("#ff5a5a", 0.96);
          for (const angle of [Math.PI / 4, -Math.PI / 4]) {
            const arm = new THREE.Mesh(unitGeo.unitBox, xMaterial);
            arm.position.set(wpt.x, 0.15, wpt.z);
            arm.scale.set(r * 1.25, 0.04, 0.11);
            arm.rotation.y = angle;
            group.add(arm);
          }
        }
      }
      return { group, owned };
    }

    // --- 1. 部署区 / 边选择区域（多边形用同一份英寸 outline） ---
    for (const zone of highlights.dropZones) {
      addArea(zone.polygon, zone.color, zone.active ? 0.2 : 0.09, zone.active ? 0.88 : 0.4, 1);
      const c = polygonCentroid(zone.polygon);
      const wpt = inchToWorldPoint(c, extents, 0);
      addLabel(zone.label, zone.color, wpt.x, 0.72, wpt.z);
    }
    for (const option of highlights.edgeOptions) {
      addArea(option.polygon, option.color, 0.16, 0.8, 1);
      const c = polygonCentroid(option.polygon);
      const wpt = inchToWorldPoint(c, extents, 0);
      addLabel(option.label, option.color, wpt.x, 0.72, wpt.z);
    }

    // --- 2. 移动范围圈（以 focusActor 位置为圆心，半径来自 VM） ---
    const focusActor =
      highlights.focusActorId === null
        ? undefined
        : operatives.find((op) => op.id === highlights.focusActorId);
    if (focusActor?.deployed) {
      const fw = inchToWorldPoint(focusActor.position, extents, 0);
      for (const range of highlights.moveRings) {
        if (!(range.radiusIn > 0)) continue;
        addDisc(fw.x, fw.z, range.radiusIn, range.color, 0.06, 0.02, 1);
        addRing(fw.x, fw.z, range.radiusIn, range.color, 0.6, 0.03, 2);
      }
    }

    // --- 3. 可攻击/可选目标环 ---
    for (const target of highlights.targets) {
      const wpt = inchToWorldPoint(target.position, extents, 0);
      const selected = view.selectedTargetId === target.targetId;
      addRing(
        wpt.x,
        wpt.z,
        target.baseRadius + (selected ? 0.36 : 0.25),
        target.color,
        selected ? 1 : 0.82,
        0.042,
        selected ? 7 : 5,
      );
      if (selected) {
        addRing(wpt.x, wpt.z, target.baseRadius + 0.52, target.color, 0.45, 0.04, 6);
      }
    }

    // --- 4. 部署落点（InstancedMesh，小圆环；颜色 = 当前部署干员队伍色） ---
    if (highlights.deploy.points.length > 0) {
      const teamColor =
        (highlights.deploy.opId
          ? operatives.find((op) => op.id === highlights.deploy.opId)?.color
          : undefined) ??
        highlights.dropZones.find((zone) => zone.active)?.color ??
        "#7dd3fc";
      const mesh = new THREE.InstancedMesh(
        unitGeo.unitMarker,
        basicMaterial("#ffffff", 0.96),
        highlights.deploy.points.length,
      );
      const dummy = new THREE.Object3D();
      const color = new THREE.Color(teamColor);
      highlights.deploy.points.forEach((point, index) => {
        const wpt = inchToWorldPoint(point.point, extents, 0);
        const radius = Math.max(0.14, Math.min(0.26, point.baseRadius * 0.42));
        dummy.position.set(wpt.x, 0.038, wpt.z);
        dummy.scale.set(radius, 1, radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      group.add(mesh);
    }

    // --- 5. 移动落点（InstancedMesh；颜色来自每个 VM 落点） ---
    if (highlights.moveTargets.length > 0) {
      const mesh = new THREE.InstancedMesh(
        unitGeo.unitMarker,
        basicMaterial("#ffffff", 0.96),
        highlights.moveTargets.length,
      );
      const dummy = new THREE.Object3D();
      highlights.moveTargets.forEach((target, index) => {
        const wpt = inchToWorldPoint(target.point, extents, 0);
        const radius = Math.max(0.14, Math.min(0.3, target.baseRadius * 0.4));
        dummy.position.set(wpt.x, 0.038, wpt.z);
        dummy.scale.set(radius, 1, radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, new THREE.Color(target.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      group.add(mesh);
    }

    // --- 6. 干员：圆基座 + 队伍色身体 + 头 + 状态环 / 失能红 X ---
    for (const op of operatives) {
      if (!op.deployed) continue;
      const wpt = inchToWorldPoint(op.position, extents, 0);
      const r = Math.max(0.22, op.baseRadius);
      const baseMat = op.alive
        ? standardMaterial(`team-base|${op.color}`, {
            color: op.color,
            roughness: 0.4,
            metalness: 0.28,
            emissive: op.color,
            emissiveIntensity: 0.1,
          })
        : matDeadBase;
      const base = new THREE.Mesh(unitGeo.unitDisc, baseMat);
      base.position.set(wpt.x, 0.066, wpt.z);
      base.scale.set(r, 0.12, r);
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      if (op.alive) {
        addRing(wpt.x, wpt.z, r, mixWithWhite(op.color, 0.45), 0.9, 0.13, 3);
        // 远征动力甲只是低模外观：甲型/涂装不改变基座、体积判定、射线或任何规则数值。
        const expeditionCampaign = view.session.state.campaign;
        const armor = expeditionCampaign?.armor[op.id] as "tacticus" | "phobos" | "gravis" | undefined;
        const paint = expeditionCampaign?.paint ?? "ultramarine";
        const paintColors: Record<string, [string, string]> = {
          ultramarine: ["#2c63c7", "#e1b858"], blood_angel: ["#98263a", "#e3c77a"],
          raven: ["#28303c", "#d5dce8"], salamander: ["#2c7650", "#e2b658"],
        };
        const [armorColor, trimColor] = paintColors[paint] ?? paintColors.ultramarine;
        const bodyHeight = armor === "gravis" ? 1.27 : armor === "phobos" ? 1.2 : 1.15;
        const bodyWidth = armor === "gravis" ? 0.73 : armor === "phobos" ? 0.43 : armor ? 0.56 : 0.55;
        const headRadius = Math.max(0.16, r * (armor === "gravis" ? 0.29 : armor === "phobos" ? 0.3 : 0.33));
        const body = new THREE.Mesh(
          unitGeo.unitBody,
          standardMaterial(armor ? `exp-body|${paint}|${armor}` : `team-body|${op.color}`, {
            color: armor ? armorColor : mixWithWhite(op.color, 0.24),
            roughness: 0.42,
            metalness: armor ? 0.38 : 0.22,
            emissive: armor ? armorColor : op.color,
            emissiveIntensity: armor ? 0.06 : 0.12,
          }),
        );
        body.position.set(wpt.x, 0.126 + bodyHeight / 2, wpt.z);
        body.scale.set(r * bodyWidth, bodyHeight, r * bodyWidth);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);
        const trimMaterial = standardMaterial(`exp-trim|${paint}|${armor}`, { color: trimColor, roughness: 0.32, metalness: 0.62 });
        if (armor === "phobos") {
          const cloak = new THREE.Mesh(unitGeo.unitCloak, standardMaterial(`exp-cloak|${paint}`, { color: mixWithWhite(armorColor, 0.12), roughness: 0.8, metalness: 0.05 }));
          cloak.position.set(wpt.x, 0.126 + 0.44, wpt.z);
          cloak.scale.set(r * 0.67, 0.88, r * 0.67);
          cloak.castShadow = true;
          group.add(cloak);
        }
        if (armor) {
          const pad = armor === "gravis" ? [r * 0.35, r * 0.27, r * 0.46] : armor === "phobos" ? [r * 0.2, r * 0.17, r * 0.3] : [r * 0.28, r * 0.21, r * 0.34];
          const spread = armor === "gravis" ? r * 0.69 : armor === "phobos" ? r * 0.43 : r * 0.55;
          const padY = 0.126 + (armor === "gravis" ? bodyHeight * 0.83 : bodyHeight * 0.84);
          for (const sign of [-1, 1]) {
            const shoulder = new THREE.Mesh(unitGeo.unitHead, trimMaterial);
            shoulder.position.set(wpt.x + sign * spread, padY, wpt.z);
            shoulder.scale.set(pad[0]!, pad[1]!, pad[2]!);
            shoulder.castShadow = true;
            group.add(shoulder);
          }
          const torsoMark = new THREE.Mesh(unitGeo.unitBox, trimMaterial);
          torsoMark.position.set(wpt.x, 0.126 + bodyHeight * 0.55, wpt.z + r * bodyWidth * 0.9);
          torsoMark.scale.set(r * (armor === "gravis" ? 0.28 : 0.18), r * 0.13, 0.035);
          group.add(torsoMark);
        }
        const headMaterial = armor ? standardMaterial(`exp-helmet|${paint}|${armor}`, { color: mixWithWhite(trimColor, 0.36), roughness: 0.35, metalness: 0.5 }) : matHead;
        const head = new THREE.Mesh(unitGeo.unitHead, headMaterial);
        head.position.set(wpt.x, 0.126 + bodyHeight + headRadius * 0.72, wpt.z);
        head.scale.setScalar(headRadius);
        head.castShadow = true;
        group.add(head);
        if (op.order === "engage" || op.order === "conceal") {
          const pipColor = op.order === "engage" ? "#fb923c" : "#60a5fa";
          const pip = new THREE.Mesh(unitGeo.unitDiamond, basicMaterial(pipColor, 0.96));
          pip.position.set(wpt.x, 0.126 + bodyHeight + headRadius * 2 + 0.2, wpt.z);
          pip.scale.setScalar(0.13);
          pip.rotation.y = Math.PI / 4;
          pip.renderOrder = 8;
          group.add(pip);
        }
      } else {
        // 失能：灰色基座 + 红色 X（无身体）
        const xMaterial = basicMaterial("#ff5a5a", 0.96);
        for (const angle of [Math.PI / 4, -Math.PI / 4]) {
          const arm = new THREE.Mesh(unitGeo.unitBox, xMaterial);
          arm.position.set(wpt.x, 0.15, wpt.z);
          arm.scale.set(r * 1.25, 0.04, 0.11);
          arm.rotation.y = angle;
          arm.renderOrder = 8;
          group.add(arm);
        }
      }

      if (view.selectedOperativeId === op.id) {
        addRing(wpt.x, wpt.z, r + 0.28, "#22d3ee", 1, 0.045, 7);
        addRing(wpt.x, wpt.z, r + 0.42, "#67e8f9", 0.45, 0.04, 7);
      }
      if (op.isActive || highlights.focusActorId === op.id) {
        addRing(wpt.x, wpt.z, r + 0.55, "#fde047", 0.8, 0.036, 6);
      }
    }

    // --- 7. 部署 / 移动预览（合法绿、非法红；半径来自 VM） ---
    const drawPreview = (point: Point, radius: number, legal: boolean): void => {
      const wpt = inchToWorldPoint(point, extents, 0);
      const color = legal ? "#22c55e" : "#ef4444";
      addDisc(wpt.x, wpt.z, radius, color, 0.16, 0.05, 8);
      addRing(wpt.x, wpt.z, radius, color, 0.96, 0.055, 9);
    };
    if (view.deployPreview) {
      let radius = highlights.deploy.baseRadius;
      if (!(radius > 0) && highlights.deploy.opId) {
        radius = operatives.find((op) => op.id === highlights.deploy.opId)?.baseRadius ?? 0;
      }
      drawPreview(view.deployPreview.point, radius > 0 ? radius : 0.6, view.deployPreview.legal);
    }
    if (view.movePreview) {
      const actorId = view.movePreview.action?.actorId ?? highlights.focusActorId;
      const actor = actorId === null ? undefined : operatives.find((op) => op.id === actorId);
      drawPreview(view.movePreview.point, actor?.baseRadius ?? 0.6, view.movePreview.legal);
    }

    // --- 8. 测距线：3D 圆柱 + 端点球 + CanvasTexture 文字牌（随相机） ---
    const measure = view.measure;
    if (measure) {
      const from = inchToWorldPoint(measure.from, extents, 0.1);
      const to = inchToWorldPoint(measure.to, extents, 0.1);
      const direction = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z);
      const length = direction.length();
      if (length > 0.001) {
        const midpoint = new THREE.Vector3(
          (from.x + to.x) / 2,
          (from.y + to.y) / 2,
          (from.z + to.z) / 2,
        );
        const cylinder = new THREE.Mesh(
          unitGeo.unitLine,
          basicMaterial(measure.color, 0.98, false),
        );
        cylinder.position.copy(midpoint);
        cylinder.scale.set(0.055, length, 0.055);
        cylinder.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          direction.clone().normalize(),
        );
        cylinder.renderOrder = 20;
        group.add(cylinder);
      }
      const endpointMaterial = basicMaterial(measure.color, 0.98, false);
      for (const [px, py, pz] of [
        [from.x, from.y, from.z],
        [to.x, to.y, to.z],
      ]) {
        const mote = new THREE.Mesh(unitGeo.unitMote, endpointMaterial);
        mote.position.set(px, py, pz);
        mote.scale.setScalar(0.16);
        mote.renderOrder = 21;
        group.add(mote);
      }
      const midX = (from.x + to.x) / 2;
      const midZ = (from.z + to.z) / 2;
      addLabel(`${measure.label}\n${measure.statusText}`, measure.color, midX, 1.15, midZ);
    }

    return { group, owned };
  }

  function updateView(view: GameView): void {
    if (disposed) return;
    const arena = view.session.state.eliminationArena;
    const signature = arenaSignature(arena ?? null);
    if (signature !== staticSignature) {
      if (pov) {
        leavePov(false);
        onPovChange(null);
      }
      staticSignature = signature;
      extents = extentsFromView(view);
      rebuildStatic(arena?.obstacles ?? []);
      rig = buildDefaultRig(extents, aspect);
      preset = "full";
      onPreset("full");
      applyRigToCamera(camera, rig, aspect);
    }
    if (pov) {
      if (!applyPovCamera(view)) {
        leavePov(true);
        onPovChange(null);
      }
    }
    removeDynamic();
    const built = buildDynamicLayer(view, pov?.operativeId ?? null);
    dynamicGroup = built.group;
    dynamicOwned = built.owned;
    scene.add(dynamicGroup);
    canvas.style.cursor = pov ? "grab" : cursorForView(view);
    requestRender();
  }

  // -------------------------------------------------------------------------
  // 输入：与 BoardCanvas 完全相同的 store 语义；相机手势不与 store 交互
  // -------------------------------------------------------------------------

  let drag: GameDragState = { mode: null, pointerId: null, measureFrom: null };
  let cameraDrag: CameraDragState | null = null;

  function capturePointer(pointerId: number): void {
    try {
      canvas.setPointerCapture(pointerId);
    } catch {
      /* jsdom / 不支持 pointer capture 的环境忽略 */
    }
  }
  function releasePointer(pointerId: number): void {
    try {
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
  }
  function pointFromEvent(event: { clientX: number; clientY: number }): Point | null {
    const rect = canvas.getBoundingClientRect();
    return clientToGroundInch(event.clientX, event.clientY, rect, rig, extents, size.width, size.height);
  }

  function onPointerDown(event: PointerEvent): void {
    if (pov) {
      // 主视角独占所有鼠标键/触摸：只转头，绝不触发选点、部署或移动。
      event.preventDefault();
      povDrag = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
      capturePointer(event.pointerId);
      canvas.style.cursor = "grabbing";
      return;
    }
    if (event.pointerType === "mouse") {
      if (event.button === 2) {
        event.preventDefault();
        cameraDrag = { kind: "orbit", pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
        capturePointer(event.pointerId);
        return;
      }
      if (event.button === 1 || (event.button === 0 && event.shiftKey)) {
        event.preventDefault();
        cameraDrag = { kind: "pan", pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
        capturePointer(event.pointerId);
        return;
      }
      if (event.button !== 0) return;
    }

    const point = pointFromEvent(event);
    if (!point) return;
    const view = getView();
    const s = useGameStore.getState();
    const state = view.session.state;

    if (view.activeTool === "measure") {
      drag = { mode: "measure", pointerId: event.pointerId, measureFrom: point };
      capturePointer(event.pointerId);
      s.measureAt(point, point);
      return;
    }

    if (state.phase === "deploy") {
      if (Object.keys(state.dropZones).length === 0) {
        s.boardClick(point);
        return;
      }
      drag = { mode: "deploy", pointerId: event.pointerId, measureFrom: null };
      capturePointer(event.pointerId);
      s.previewDeployAt(point);
      return;
    }

    if (state.phase === "turning_point" && state.subPhase === "firefight") {
      if (view.moveMode === "onslaught_charge" && view.highlights.focusActorId !== null) {
        const hit = findOperativeAtPoint(view, point);
        const onslaughtTarget =
          hit !== null &&
          view.highlights.targets.some(
            (target) => target.targetId === hit.id && target.kinds.includes("onslaught_charge"),
          );
        if (hit && onslaughtTarget) {
          s.boardClick(point);
          return;
        }
      }
      if (view.moveMode !== null && view.highlights.focusActorId !== null) {
        drag = { mode: "move", pointerId: event.pointerId, measureFrom: null };
        capturePointer(event.pointerId);
        s.previewMoveAt(point);
        return;
      }
      s.boardClick(point);
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (pov) {
      if (povDrag && povDrag.pointerId === event.pointerId) {
        const dx = event.clientX - povDrag.lastX;
        const dy = event.clientY - povDrag.lastY;
        povDrag.lastX = event.clientX;
        povDrag.lastY = event.clientY;
        if (dx !== 0 || dy !== 0) {
          pov = turnPov(pov, dx, dy);
          applyPovCamera();
          requestRender();
        }
      }
      return;
    }
    if (cameraDrag && cameraDrag.pointerId === event.pointerId) {
      const dx = event.clientX - cameraDrag.lastX;
      const dy = event.clientY - cameraDrag.lastY;
      cameraDrag.lastX = event.clientX;
      cameraDrag.lastY = event.clientY;
      if (dx === 0 && dy === 0) return;
      if (cameraDrag.kind === "orbit") setRig(orbitRig(rig, dx, dy), "custom");
      else setRig(panRig(rig, dx, dy, size.height, extents), "custom");
      return;
    }

    const point = pointFromEvent(event);
    if (!point) return;
    const s = useGameStore.getState();
    const view = getView();
    const state = view.session.state;

    if (drag.mode === "measure" && drag.measureFrom) {
      s.measureAt(drag.measureFrom, point);
      return;
    }
    if (drag.mode === "deploy") {
      s.previewDeployAt(point);
      return;
    }
    if (drag.mode === "move") {
      s.previewMoveAt(point);
      return;
    }

    // 未按下时的悬停实时预览（与 BoardCanvas 一致）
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
  }

  function finishGameDrag(event: PointerEvent): void {
    const current = drag;
    if (current.mode === null) return;
    if (current.pointerId !== null && current.pointerId !== event.pointerId) return;
    releasePointer(event.pointerId);
    const mode = current.mode;
    drag = { mode: null, pointerId: null, measureFrom: null };
    const s = useGameStore.getState();
    if (mode === "deploy") {
      if (s.deployPreview) s.commitDeployPreview();
      else s.clearDeployPreview();
    } else if (mode === "move") {
      if (s.movePreview) s.commitMovePreview();
      else s.clearMovePreview();
    }
    // measure 保留最后一条测距线
  }

  function onPointerUp(event: PointerEvent): void {
    if (pov) {
      if (povDrag && povDrag.pointerId === event.pointerId) {
        releasePointer(event.pointerId);
        povDrag = null;
        canvas.style.cursor = "grab";
      }
      return;
    }
    if (cameraDrag && cameraDrag.pointerId === event.pointerId) {
      releasePointer(event.pointerId);
      cameraDrag = null;
      return;
    }
    finishGameDrag(event);
  }

  function onPointerCancel(event: PointerEvent): void {
    if (pov) {
      if (povDrag && povDrag.pointerId === event.pointerId) {
        releasePointer(event.pointerId);
        povDrag = null;
        canvas.style.cursor = "grab";
      }
      return;
    }
    if (cameraDrag && cameraDrag.pointerId === event.pointerId) cameraDrag = null;
    releasePointer(event.pointerId);
    drag = { mode: null, pointerId: null, measureFrom: null };
  }

  function onPointerLeave(): void {
    if (pov) return;
    if (drag.mode !== null || cameraDrag !== null) return;
    const s = useGameStore.getState();
    if (s.deployPreview) s.clearDeployPreview();
    if (s.movePreview) s.clearMovePreview();
  }

  function onContextMenu(event: Event): void {
    event.preventDefault();
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const delta = normalizeWheelDelta(event.deltaY, event.deltaMode);
    if (pov) {
      pov = zoomPov(pov, delta);
      applyPovCamera();
      requestRender();
      return;
    }
    const next = zoomRig(rig, delta);
    if (next.distance !== rig.distance) setRig(next, "custom");
  }

  function onDragOver(event: DragEvent): void {
    if (pov) return;
    if (getView().session.state.phase !== "deploy") return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const point = pointFromEvent(event);
    if (point) useGameStore.getState().previewDeployAt(point);
  }

  function onDrop(event: DragEvent): void {
    if (pov) return;
    if (getView().session.state.phase !== "deploy") return;
    event.preventDefault();
    const point = pointFromEvent(event);
    if (!point) return;
    const s = useGameStore.getState();
    s.previewDeployAt(point);
    const after = useGameStore.getState();
    if (after.deployPreview) after.commitDeployPreview();
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("dragover", onDragOver);
  canvas.addEventListener("drop", onDrop);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(host);
  }
  if (typeof window !== "undefined") window.addEventListener("resize", handleResize);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    resizeObserver?.disconnect();
    if (typeof window !== "undefined") window.removeEventListener("resize", handleResize);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("contextmenu", onContextMenu);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("dragover", onDragOver);
    canvas.removeEventListener("drop", onDrop);
    if (cameraDrag) {
      releasePointer(cameraDrag.pointerId);
      cameraDrag = null;
    }
    if (drag.pointerId !== null) releasePointer(drag.pointerId);
    povDrag = null;
    pov = null;
    drag = { mode: null, pointerId: null, measureFrom: null };
    removeDynamic();
    if (staticGroup) scene.remove(staticGroup);
    disposeOwned(staticOwned);
    staticOwned = [];
    staticGroup = null;
    resources.dispose();
    renderer.dispose();
    if (canvas.parentNode === mount) mount.removeChild(canvas);
  }

  return {
    updateView,
    setPov,
    full: applyFull,
    focus: applyFocus,
    reset: applyReset,
    dispose,
  };
}

// ---------------------------------------------------------------------------
// React 组件
// ---------------------------------------------------------------------------

const BUTTON_BASE: CSSProperties = {
  appearance: "none",
  border: "1px solid #35537a",
  borderRadius: 999,
  padding: "5px 12px",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "#dbeafe",
  background: "rgba(7, 16, 30, 0.82)",
  cursor: "pointer",
};

const BUTTON_ACTIVE: CSSProperties = {
  borderColor: "#67e8f9",
  color: "#06121f",
  background: "#67e8f9",
};

const OVERLAY: CSSProperties = {
  position: "absolute",
  zIndex: 3,
  pointerEvents: "none",
};

export function EliminationBoard3D({ view }: { view: GameView }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const worldRef = useRef<Board3DWorld | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [preset, setPreset] = useState<CameraPreset>("full");
  const [povId, setPovId] = useState<string | null>(null);
  const [povHint, setPovHint] = useState<string | null>(null);

  const arena = view.session.state.eliminationArena;
  const widthIn = arena?.widthIn ?? view.session.params.board.widthIn;
  const depthIn = arena?.depthIn ?? view.session.params.board.depthIn;

  useEffect(() => {
    const host = hostRef.current;
    const mount = mountRef.current;
    if (!host || !mount) return;
    let world: Board3DWorld | null = null;
    try {
      world = createBoardWorld({
        host,
        mount,
        getView: () => viewRef.current,
        onPreset: setPreset,
        onPovChange: (id) => {
          setPovId(id);
          if (id === null) setPovHint(null);
        },
      });
    } catch (error) {
      console.warn("[EliminationBoard3D] 3D 棋盘不可用，已显示 fallback。", error);
      setStatus("failed");
      return;
    }
    worldRef.current = world;
    setStatus("ready");
    return () => {
      world?.dispose();
      if (worldRef.current === world) worldRef.current = null;
    };
  }, []);

  useEffect(() => {
    worldRef.current?.updateView(view);
  }, [view]);

  const ready = status === "ready";
  const handleFull = () => {
    worldRef.current?.full();
  };
  const handleFocus = () => {
    worldRef.current?.focus();
  };
  const handleReset = () => {
    worldRef.current?.reset();
  };

  const povCandidates = view.operatives.filter((op) => op.deployed && op.alive);
  const canEnterPov = ready && view.session.state.phase !== "game_end";
  const povOperative = povId ? view.operatives.find((op) => op.id === povId) : undefined;

  const handlePovExit = () => {
    worldRef.current?.setPov(null);
    setPovId(null);
    setPovHint(null);
  };
  const handlePovEnter = (id: string | null) => {
    if (id === null || !povCandidates.some((op) => op.id === id)) {
      setPovHint("请先在战场上选择一名已部署且存活的干员，或从下拉列表指定。");
      return;
    }
    useGameStore.getState().preparePovView();
    if (worldRef.current?.setPov(id)) {
      setPovId(id);
      setPovHint(null);
    } else {
      setPovHint("当前不能进入该干员的主视角。");
    }
  };

  useEffect(() => {
    if (!povId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handlePovExit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [povId]);

  const hudText = buildHudText(view);

  return (
    <div
      ref={hostRef}
      className="board-3d"
      data-testid="board-3d"
      data-status={status}
      role="region"
      aria-label={`3D 决斗场棋盘（${widthIn}×${depthIn} 英寸，可旋转）`}
      style={{
        position: "relative",
        width: "100%",
        height: "clamp(420px, 62vh, 760px)",
        minHeight: 420,
        borderRadius: 14,
        overflow: "hidden",
        border: "1px solid #263a55",
        background: "radial-gradient(circle at 50% 36%, #14233b 0%, #070c18 72%)",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <div ref={mountRef} data-testid="board-3d-mount" style={{ position: "absolute", inset: 0 }} />

      {status === "loading" && (
        <div
          data-testid="board-3d-loading"
          style={{
            ...OVERLAY,
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#9fb3c8",
            fontSize: 14,
          }}
        >
          正在准备 3D 棋盘…
        </div>
      )}

      {status === "failed" && (
        <div
          data-testid="board-3d-fallback"
          role="status"
          style={{
            ...OVERLAY,
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: 24,
            textAlign: "center",
            color: "#cbd5e1",
            fontSize: 13,
            lineHeight: 1.7,
            background: "rgba(5, 10, 19, 0.72)",
          }}
        >
          <strong style={{ fontSize: 17, color: "#e2e8f0" }}>3D 棋盘不可用</strong>
          <span>
            当前环境无法创建 WebGL 画布（已被禁用或不受支持）。
            <br />
            仍可使用周围的操作面板完成选择、部署与命令。
          </span>
        </div>
      )}

      <div
        data-testid="board-3d-toolbar"
        role="toolbar"
        aria-label="3D 视角控制"
        style={{
          ...OVERLAY,
          top: 10,
          left: 10,
          display: "flex",
          alignItems: "center",
          gap: 6,
          pointerEvents: "auto",
          flexWrap: "wrap",
          maxWidth: "calc(100% - 24px)",
        }}
      >
        <button
          type="button"
          data-testid="camera-full"
          aria-label="全桌视角"
          aria-pressed={preset === "full"}
          title="全桌视角（适配整个棋盘）"
          disabled={!ready || povId !== null}
          onClick={handleFull}
          style={{
            ...BUTTON_BASE,
            ...(preset === "full" ? BUTTON_ACTIVE : null),
            opacity: ready && !povId ? 1 : 0.4,
          }}
        >
          全桌
        </button>
        <button
          type="button"
          data-testid="camera-focus"
          aria-label="聚焦当前干员"
          aria-pressed={preset === "focus"}
          title="聚焦当前选中或激活干员"
          disabled={!ready || povId !== null}
          onClick={handleFocus}
          style={{
            ...BUTTON_BASE,
            ...(preset === "focus" ? BUTTON_ACTIVE : null),
            opacity: ready && !povId ? 1 : 0.4,
          }}
        >
          聚焦
        </button>
        <button
          type="button"
          data-testid="camera-reset"
          aria-label="重置视角"
          title="重置视角（默认俯视全桌）"
          disabled={!ready || povId !== null}
          onClick={handleReset}
          style={{ ...BUTTON_BASE, opacity: ready ? 1 : 0.4 }}
        >
          重置
        </button>
        <button
          type="button"
          data-testid="pov-enter"
          aria-label={povId ? "退出干员主视角" : "进入所选干员主视角"}
          aria-pressed={povId !== null}
          title={povId ? "回到进入主视角前的俯视镜头" : "站在所选干员眼睛高度观察对面；不是规则视线判定"}
          disabled={!ready || (!povId && !canEnterPov)}
          onClick={() => (povId ? handlePovExit() : handlePovEnter(view.selectedOperativeId))}
          style={{
            ...BUTTON_BASE,
            ...(povId ? BUTTON_ACTIVE : null),
            opacity: ready ? 1 : 0.4,
          }}
        >
          {povId ? "退出主视角" : "干员主视角"}
        </button>
        <select
          data-testid="pov-select"
          aria-label="选择主视角干员"
          title="选择任一已部署且存活的干员，立即进入其主视角"
          disabled={!ready || povCandidates.length === 0}
          value={povId ?? ""}
          onChange={(event) => {
            const id = event.target.value;
            if (!id) handlePovExit();
            else handlePovEnter(id);
          }}
          style={{ ...BUTTON_BASE, maxWidth: 190, opacity: ready ? 1 : 0.4 }}
        >
          <option value="">{povCandidates.length === 0 ? "暂无可用干员" : "选择干员主视角…"}</option>
          {povCandidates.map((op) => (
            <option key={op.id} value={op.id}>
              {op.teamLabel} · {op.label}
            </option>
          ))}
        </select>
      </div>

      {povHint && (
        <div
          data-testid="pov-hint"
          role="status"
          style={{
            ...OVERLAY,
            top: 54,
            left: 12,
            maxWidth: "min(520px, calc(100% - 24px))",
            padding: "6px 10px",
            borderRadius: 8,
            pointerEvents: "auto",
            background: "rgba(6, 15, 28, 0.94)",
            border: "1px solid #48698f",
            color: "#fde68a",
            fontSize: 12,
          }}
        >
          {povHint}
        </div>
      )}

      {!povId && <div
        data-testid="board-3d-legend"
        aria-hidden="true"
        style={{
          ...OVERLAY,
          top: 12,
          right: 12,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          gap: "4px 10px",
          maxWidth: "55%",
          fontSize: 11,
          color: "#b6c7db",
          textShadow: "0 1px 2px #000",
        }}
      >
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, marginRight: 4, borderRadius: 2, background: "#7c88f2" }} />
          重型掩体
        </span>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, marginRight: 4, borderRadius: 2, background: "#f3b35b" }} />
          完全阻挡
        </span>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, marginRight: 4, borderRadius: 999, background: "#22d3ee" }} />
          选中
        </span>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, marginRight: 4, borderRadius: 999, background: "#fde047" }} />
          激活
        </span>
      </div>}

      <div
        data-testid="board-3d-hud"
        style={{
          ...OVERLAY,
          left: 12,
          right: 12,
          bottom: 10,
          display: "flex",
          justifyContent: "flex-start",
        }}
      >
        <span
          style={{
            maxWidth: "100%",
            padding: "6px 12px",
            borderRadius: 10,
            background: "rgba(4, 9, 18, 0.82)",
            border: "1px solid #2b4563",
            color: "#dbeafe",
            fontSize: 12,
            lineHeight: 1.55,
            overflowWrap: "anywhere",
          }}
        >
          {povId
            ? `主视角：${povOperative ? povOperative.label : "干员"} · 拖动转头，滚轮变焦，Esc 或「退出主视角」恢复原镜头（模型遮挡不等于规则视线）`
            : hudText}
        </span>
      </div>
    </div>
  );
}
