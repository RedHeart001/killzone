import * as THREE from "three";
import type { Point } from "./engineBridge";

/** 3D 棋盘的纯数学层：英寸坐标 ↔ 世界坐标、相机轨道、射线拾取、轮廓转换。
 *  不读取 store、不写规则；可在 node / jsdom 下单独测试（不创建 WebGLRenderer）。 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ArenaExtents {
  widthIn: number;
  depthIn: number;
}

/** 相机绕 target 的轨道参数（全部是本地 UI 状态，不入 store / URL）。 */
export interface OrbitRig {
  target: Vec3;
  distance: number;
  yaw: number;
  pitch: number;
  fov: number;
}

/** 纯界面主视角：站在干员眼睛高度，原地转头；不参与规则视线或状态哈希。 */
export interface PovView {
  operativeId: string;
  yaw: number;
  pitch: number;
  fov: number;
}

export const POV_DEFAULT_FOV_DEG = 68;
export const POV_MIN_FOV_DEG = 32;
export const POV_MAX_FOV_DEG = 95;
export const POV_MIN_PITCH = -1.05;
export const POV_MAX_PITCH = 0.9;
export const POV_EYE_HEIGHT_IN = 1.56;

export function povYawForTeam(team: string): number {
  // alpha 在棋盘低侧，默认朝北看对面半场；beta 在高侧朝南。
  return team === "alpha" ? 0 : Math.PI;
}

export function buildPovView(operativeId: string, team: string): PovView {
  return {
    operativeId,
    yaw: povYawForTeam(team),
    pitch: -0.055,
    fov: POV_DEFAULT_FOV_DEG,
  };
}

export function applyPovToCamera(
  camera: THREE.PerspectiveCamera,
  pov: PovView,
  extents: ArenaExtents,
  eye: Point,
  aspect: number,
): void {
  camera.fov = clamp(pov.fov, POV_MIN_FOV_DEG, POV_MAX_FOV_DEG);
  camera.aspect = aspect;
  camera.near = 0.05;
  camera.far = 2000;
  camera.up.set(0, 1, 0);
  camera.position.set(
    eye.x - extents.widthIn / 2,
    POV_EYE_HEIGHT_IN,
    extents.depthIn / 2 - eye.y,
  );
  const cp = Math.cos(pov.pitch);
  camera.lookAt(
    camera.position.x - Math.sin(pov.yaw) * cp,
    camera.position.y + Math.sin(pov.pitch),
    camera.position.z - Math.cos(pov.yaw) * cp,
  );
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** 拖动转头与滚轮视野仅改变本地 POV 参数，所有角度有界。 */
export function turnPov(pov: PovView, dxPx: number, dyPx: number): PovView {
  return {
    ...pov,
    yaw: normalizeAngle(pov.yaw - dxPx * 0.004),
    pitch: clamp(pov.pitch - dyPx * 0.003, POV_MIN_PITCH, POV_MAX_PITCH),
  };
}

export function zoomPov(pov: PovView, normalizedWheelDelta: number): PovView {
  return { ...pov, fov: clamp(pov.fov + normalizedWheelDelta * 0.035, POV_MIN_FOV_DEG, POV_MAX_FOV_DEG) };
}

export interface ClientRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NdcPoint {
  x: number;
  y: number;
}

export const DEFAULT_FOV_DEG = 42;
export const DEFAULT_YAW = 0;
/** 默认俯角（弧度，约 53°）：既能看到桌面，又能读出障碍高度与干员体积。 */
export const DEFAULT_PITCH = 0.92;
export const MIN_PITCH = 0.18;
export const MAX_PITCH = 1.5;
export const MIN_DISTANCE = 5;
export const MAX_DISTANCE = 110;
export const FALLBACK_WIDTH = 900;
export const FALLBACK_HEIGHT = 660;
export const FULL_FIT_MARGIN = 0.93;
/** 全桌取景时按该高度把棋盘包围盒顶角也纳入画面，保证障碍物不被裁切。 */
export const FULL_FIT_HEIGHT_IN = 3;
const YAW_SENSITIVITY = 0.007;
const PITCH_SENSITIVITY = 0.006;
const WHEEL_SENSITIVITY = 0.0012;
const PAN_MARGIN_IN = 2;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把角度折到 (-π, π]，避免旋转多圈后 yaw 无限增长。 */
export function normalizeAngle(angle: number): number {
  const turn = Math.PI * 2;
  let out = angle % turn;
  if (out > Math.PI) out -= turn;
  if (out <= -Math.PI) out += turn;
  return out;
}

/** 棋盘英寸坐标 → Three 世界坐标（世界 X 向右、Z 朝屏幕下方/近端、Y 向上）。 */
export function inchToWorldPoint(point: Point, extents: ArenaExtents, heightIn = 0): Vec3 {
  return {
    x: point.x - extents.widthIn / 2,
    y: heightIn,
    z: extents.depthIn / 2 - point.y,
  };
}

export function worldToInchPoint(point: Pick<Vec3, "x" | "z">, extents: ArenaExtents): Point {
  return {
    x: point.x + extents.widthIn / 2,
    y: extents.depthIn / 2 - point.z,
  };
}

export function boardWorldCorners(extents: ArenaExtents, heightIn = 0): Vec3[] {
  return [
    inchToWorldPoint({ x: 0, y: 0 }, extents, heightIn),
    inchToWorldPoint({ x: extents.widthIn, y: 0 }, extents, heightIn),
    inchToWorldPoint({ x: extents.widthIn, y: extents.depthIn }, extents, heightIn),
    inchToWorldPoint({ x: 0, y: extents.depthIn }, extents, heightIn),
  ];
}

export function cameraPositionForRig(rig: OrbitRig): Vec3 {
  const horizontal = rig.distance * Math.cos(rig.pitch);
  return {
    x: rig.target.x + horizontal * Math.sin(rig.yaw),
    y: rig.target.y + rig.distance * Math.sin(rig.pitch),
    z: rig.target.z + horizontal * Math.cos(rig.yaw),
  };
}

/** 把 rig 写到任意 THREE.PerspectiveCamera（供渲染与拾取共用同一套公式）。 */
export function applyRigToCamera(
  camera: THREE.PerspectiveCamera,
  rig: OrbitRig,
  aspect: number,
): void {
  camera.fov = rig.fov;
  camera.aspect = aspect;
  camera.near = 0.1;
  camera.far = 2000;
  camera.up.set(0, 1, 0);
  const p = cameraPositionForRig(rig);
  camera.position.set(p.x, p.y, p.z);
  camera.lookAt(rig.target.x, rig.target.y, rig.target.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

export function makeCameraForRig(rig: OrbitRig, aspect: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(rig.fov, aspect, 0.1, 2000);
  applyRigToCamera(camera, rig, aspect);
  return camera;
}

export function projectWorldToNdc(rig: OrbitRig, aspect: number, point: Vec3): Vec3 {
  const camera = makeCameraForRig(rig, aspect);
  const v = new THREE.Vector3(point.x, point.y, point.z).project(camera);
  return { x: v.x, y: v.y, z: v.z };
}

/** 全文取景：给定 yaw/pitch，用二分找能把整个棋盘包围盒放进 NDC 边距内的最小距离。 */
export function fullDistanceForArena(
  extents: ArenaExtents,
  aspect: number,
  yaw: number = DEFAULT_YAW,
  pitch: number = DEFAULT_PITCH,
  fov: number = DEFAULT_FOV_DEG,
  margin: number = FULL_FIT_MARGIN,
): number {
  const safeAspect = Math.max(0.2, aspect || 1);
  const rig: OrbitRig = { target: { x: 0, y: 0, z: 0 }, distance: 10, yaw, pitch, fov };
  const corners = [
    ...boardWorldCorners(extents, 0),
    ...boardWorldCorners(extents, FULL_FIT_HEIGHT_IN),
  ];
  const fits = (distance: number): boolean => {
    rig.distance = distance;
    for (const corner of corners) {
      const ndc = projectWorldToNdc(rig, safeAspect, corner);
      if (Math.abs(ndc.x) > margin || Math.abs(ndc.y) > margin) return false;
      if (ndc.z < -1 || ndc.z > 1) return false;
    }
    return true;
  };
  if (fits(MIN_DISTANCE)) return MIN_DISTANCE;
  if (!fits(MAX_DISTANCE)) return MAX_DISTANCE;
  let lo = MIN_DISTANCE;
  let hi = MAX_DISTANCE;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

export function buildDefaultRig(extents: ArenaExtents, aspect: number): OrbitRig {
  return {
    target: { x: 0, y: 0, z: 0 },
    distance: fullDistanceForArena(extents, aspect, DEFAULT_YAW, DEFAULT_PITCH, DEFAULT_FOV_DEG),
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    fov: DEFAULT_FOV_DEG,
  };
}

/** 全桌视角：保留当前 yaw/pitch（用户旋转后仍看全桌），回到棋盘中心并重新适配距离。 */
export function buildFullRig(
  extents: ArenaExtents,
  aspect: number,
  yaw: number = DEFAULT_YAW,
  pitch: number = DEFAULT_PITCH,
  fov: number = DEFAULT_FOV_DEG,
): OrbitRig {
  return {
    target: { x: 0, y: 0, z: 0 },
    distance: fullDistanceForArena(extents, aspect, yaw, pitch, fov),
    yaw,
    pitch,
    fov,
  };
}

export interface FocusViewLike {
  operatives: ReadonlyArray<{
    id: string;
    deployed: boolean;
    isActive: boolean;
    position: Point;
  }>;
  selectedOperativeId: string | null;
  highlights: { focusActorId: string | null };
}

/** 聚焦目标：当前选中（已部署）→ 当前激活 → 焦点干员；都没有则 null（退回全桌）。 */
export function pickFocusPoint(view: FocusViewLike): Point | null {
  const deployed = view.operatives.filter((op) => op.deployed);
  const findDeployed = (id: string | null) =>
    id === null ? undefined : deployed.find((op) => op.id === id);
  const selected = findDeployed(view.selectedOperativeId);
  if (selected) return { x: selected.position.x, y: selected.position.y };
  const active = deployed.find((op) => op.isActive);
  if (active) return { x: active.position.x, y: active.position.y };
  const focusActor = findDeployed(view.highlights.focusActorId);
  if (focusActor) return { x: focusActor.position.x, y: focusActor.position.y };
  return null;
}

/** 聚焦视角：target 移到聚焦点，距离收近但不超过全桌距离；保留当前朝向。 */
export function buildFocusRig(
  current: OrbitRig,
  extents: ArenaExtents,
  aspect: number,
  focusPointInch: Point | null,
): OrbitRig {
  if (focusPointInch === null) {
    return buildFullRig(extents, aspect, current.yaw, current.pitch, current.fov);
  }
  const full = fullDistanceForArena(extents, aspect, current.yaw, current.pitch, current.fov);
  const closeDistance = clamp(full * 0.46, 8, 18);
  return {
    ...current,
    target: inchToWorldPoint(focusPointInch, extents, 0),
    distance: Math.min(full, Math.max(MIN_DISTANCE, closeDistance)),
  };
}

export function orbitRig(rig: OrbitRig, dxPx: number, dyPx: number): OrbitRig {
  return {
    ...rig,
    yaw: normalizeAngle(rig.yaw - dxPx * YAW_SENSITIVITY),
    pitch: clamp(rig.pitch + dyPx * PITCH_SENSITIVITY, MIN_PITCH, MAX_PITCH),
  };
}

/** 屏幕拖动平移：画面跟手（drag right → target 左移），并限制在棋盘附近。 */
export function panRig(
  rig: OrbitRig,
  dxPx: number,
  dyPx: number,
  viewportHeight: number,
  extents: ArenaExtents,
): OrbitRig {
  const height = Math.max(1, viewportHeight || FALLBACK_HEIGHT);
  const worldPerPx =
    (2 * rig.distance * Math.tan((rig.fov * Math.PI) / 360)) / height;
  const rightX = Math.cos(rig.yaw);
  const rightZ = -Math.sin(rig.yaw);
  const fwdX = -Math.sin(rig.yaw);
  const fwdZ = -Math.cos(rig.yaw);
  const tx = rig.target.x - rightX * dxPx * worldPerPx + fwdX * dyPx * worldPerPx;
  const tz = rig.target.z - rightZ * dxPx * worldPerPx + fwdZ * dyPx * worldPerPx;
  const maxX = extents.widthIn / 2 + PAN_MARGIN_IN;
  const maxZ = extents.depthIn / 2 + PAN_MARGIN_IN;
  return { ...rig, target: { ...rig.target, x: clamp(tx, -maxX, maxX), z: clamp(tz, -maxZ, maxZ) } };
}

export function normalizeWheelDelta(deltaY: number, deltaMode: number): number {
  if (deltaMode === 1) return deltaY * 16;
  if (deltaMode === 2) return deltaY * 100;
  return deltaY;
}

export function zoomRig(rig: OrbitRig, deltaY: number): OrbitRig {
  const factor = Math.exp(clamp(deltaY, -3000, 3000) * WHEEL_SENSITIVITY);
  return { ...rig, distance: clamp(rig.distance * factor, MIN_DISTANCE, MAX_DISTANCE) };
}

/** 客户端坐标 → NDC；宽度为 0（jsdom / 尚未布局）时退回 900×660。 */
export function clientToNdc(
  clientX: number,
  clientY: number,
  rect: ClientRectLike,
  fallbackWidth: number = FALLBACK_WIDTH,
  fallbackHeight: number = FALLBACK_HEIGHT,
): { x: number; y: number; width: number; height: number; aspect: number } {
  const width = rect.width > 0 ? rect.width : fallbackWidth;
  const height = rect.height > 0 ? rect.height : fallbackHeight;
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  return {
    x: (px / width) * 2 - 1,
    y: 1 - (py / height) * 2,
    width,
    height,
    aspect: width / height,
  };
}

/** 视线与地面（y=0）求交；射线朝上或不命中时返回 null。 */
export function groundPointFromNdc(
  rig: OrbitRig,
  aspect: number,
  ndcX: number,
  ndcY: number,
  extents: ArenaExtents,
): Point | null {
  const camera = makeCameraForRig(rig, aspect);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const found = raycaster.ray.intersectPlane(ground, hit);
  if (found === null) return null;
  return worldToInchPoint(hit, extents);
}

/** 客户端坐标 → 地面英寸点（棋盘外也返回值，与 2D BoardCanvas 的语义一致）。 */
export function clientToGroundInch(
  clientX: number,
  clientY: number,
  rect: ClientRectLike,
  rig: OrbitRig,
  extents: ArenaExtents,
  fallbackWidth: number = FALLBACK_WIDTH,
  fallbackHeight: number = FALLBACK_HEIGHT,
): Point | null {
  const ndc = clientToNdc(clientX, clientY, rect, fallbackWidth, fallbackHeight);
  return groundPointFromNdc(rig, ndc.aspect, ndc.x, ndc.y, extents);
}

/** 障碍轮廓 → THREE.Shape 坐标（与 rotateX(-π/2) 后的世界 XZ 对齐）。 */
export function shapePointsForOutline(
  outline: readonly Point[],
  extents: ArenaExtents,
): Array<{ x: number; y: number }> {
  return outline.map((p) => ({ x: p.x - extents.widthIn / 2, y: p.y - extents.depthIn / 2 }));
}

/** Shape 平面坐标 → 世界 XZ：ExtrudeGeometry 绕 X 轴 -90° 后 (sx, sy) 落在 (sx, -sy)。 */
export function shapePointToWorldXZ(
  shapePoint: { x: number; y: number },
  extents: ArenaExtents,
): { x: number; z: number } {
  return { x: shapePoint.x, z: 0 - shapePoint.y };
}

export function polygonWorldVertices(
  outline: readonly Point[],
  extents: ArenaExtents,
  heightIn = 0,
): Vec3[] {
  return outline.map((p) => inchToWorldPoint(p, extents, heightIn));
}

export function polygonCentroid(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) < 1e-9) {
    const mean = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
    return { x: mean.x / points.length, y: mean.y / points.length };
  }
  return { x: cx / (3 * area2), y: cy / (3 * area2) };
}

export interface ArenaLike {
  widthIn: number;
  depthIn: number;
  obstacles: ReadonlyArray<{
    id: string;
    kind: string;
    heightIn: number;
    outline: readonly Point[];
  }>;
}

/** 竞技场内容签名：几何不变时静态层不重建。 */
export function arenaSignature(arena: ArenaLike | null | undefined): string {
  if (!arena) return "empty";
  return JSON.stringify({
    w: arena.widthIn,
    d: arena.depthIn,
    o: arena.obstacles.map((o) => [
      o.id,
      o.kind,
      o.heightIn,
      o.outline.map((p) => [p.x, p.y]),
    ]),
  });
}
