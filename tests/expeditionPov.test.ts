import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyPovToCamera, buildPovView, povYawForTeam, turnPov, zoomPov, POV_DEFAULT_FOV_DEG, POV_EYE_HEIGHT_IN, POV_MAX_FOV_DEG, POV_MAX_PITCH, POV_MIN_FOV_DEG, POV_MIN_PITCH } from "../src/ui/eliminationBoard3DMath";
import { createInitialUiState, preparePovView, type UiState } from "../src/ui/gameController";
import { stateHash } from "../src/engine/canonical";
describe("第一人称观察镜头：原地转头，不改变任何 KT 规则状态", () => {
  it("眼睛贴在使用者基座坐标，alpha 默认望向对方半场（北）、beta 相反；FOV 有界", () => {
    expect(povYawForTeam("alpha")).toBe(0); expect(povYawForTeam("beta")).toBeCloseTo(Math.PI);
    expect(buildPovView("a-1", "alpha")).toMatchObject({ operativeId: "a-1", yaw: 0, fov: POV_DEFAULT_FOV_DEG });
    const eye = { x: 4, y: 3 }; const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    applyPovToCamera(camera, { ...buildPovView("a-1", "alpha"), fov: 999 }, { widthIn: 30, depthIn: 22 }, eye, 1.5);
    expect(camera.position.x).toBeCloseTo(4 - 15); expect(camera.position.y).toBeCloseTo(POV_EYE_HEIGHT_IN); expect(camera.position.z).toBeCloseTo(11 - 3); expect(POV_EYE_HEIGHT_IN).toBeGreaterThan(1);
    expect(camera.fov).toBe(POV_MAX_FOV_DEG); expect(camera.aspect).toBe(1.5);
    const aDir = new THREE.Vector3(); camera.getWorldDirection(aDir); expect(aDir.z).toBeLessThan(-0.9);
    applyPovToCamera(camera, buildPovView("b-1", "beta"), { widthIn: 30, depthIn: 22 }, { x: 26, y: 19 }, 1.5);
    const bDir = new THREE.Vector3(); camera.getWorldDirection(bDir); expect(bDir.z).toBeGreaterThan(0.9);
    expect(camera.position.x).toBeCloseTo(11); expect(camera.position.z).toBeCloseTo(-8);
  });
  it("拖动角度、视野限制生效且不修改旧镜头对象；没有移动或穿墙输入", () => {
    const original = buildPovView("a-1", "alpha"); const snapshot = { ...original };
    const turned = turnPov(original, 300, 500);
    expect(turned.pitch).toBe(POV_MIN_PITCH); expect(turned.yaw).toBeGreaterThanOrEqual(-Math.PI); expect(turned.yaw).toBeLessThanOrEqual(Math.PI);
    expect(turnPov(original, -300, -500).pitch).toBe(POV_MAX_PITCH);
    expect(original).toEqual(snapshot);
    expect(Number.isFinite(turnPov(original, 1e7, 1e7).yaw)).toBe(true);
    expect(zoomPov(original, 1e6).fov).toBe(POV_MAX_FOV_DEG); expect(zoomPov(original, -1e6).fov).toBe(POV_MIN_FOV_DEG); expect(zoomPov(original, 0)).toEqual(original);
    // 纯 UI 参数只有视角/视野；不存在主视角坐标、移动或战斗动作字段。
    expect(Object.keys(original).sort()).toEqual(["fov", "operativeId", "pitch", "yaw"]);
  });
  it("进入前只清理未提交预览与选择，原引擎引用、状态哈希、回放与日志完全不变", () => {
    const base = createInitialUiState("pov-immutable", { eliminationRules: { version: 1 } });
    const beforeHash = stateHash(base.session.state); const beforeReplay = base.session.replay;
    const dirty: UiState = { ...base, activeTool: "measure", selectedOperativeId: "alpha-1", selectedTargetId: "beta-1", moveMode: "dash", measureResult: { pretend: true } as any, deployPreview: { pretend: true } as any, movePreview: { pretend: true } as any, error: "旧错误", notice: "旧提示" };
    const clean = preparePovView(dirty);
    expect(clean.activeTool).toBe("select"); expect(clean.selectedOperativeId).toBeNull(); expect(clean.selectedTargetId).toBeNull(); expect(clean.moveMode).toBeNull(); expect(clean.measureResult).toBeNull(); expect(clean.deployPreview).toBeNull(); expect(clean.movePreview).toBeNull(); expect(clean.error).toBeNull(); expect(clean.notice).toBeNull();
    expect(clean.session).toBe(dirty.session); expect(clean.session.replay).toBe(beforeReplay); expect(stateHash(clean.session.state)).toBe(beforeHash); expect(clean.log).toBe(dirty.log);
    expect(dirty.selectedOperativeId).toBe("alpha-1"); expect(dirty.moveMode).toBe("dash");
  });
});