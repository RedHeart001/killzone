import { describe, expect, it } from "vitest";
import { validateMissionDefinition, type MissionDefinition } from "../src/data/mission";
import { dropZonePolygon } from "../src/engine/dropZone";
import {
  boardEdgeSegment,
  hasInterveningHeavyTerrainToEdge,
  hasInterveningLightOrHeavyTerrainToEdge,
  neutralKillzoneEdges,
} from "../src/engine/missionGeometry";
import { KT3_PARAMS } from "../src/engine/params";
import type { Operative, TerrainFeature } from "../src/engine/types";

// ---------------------------------------------------------------------------
// Stage 31a：任务几何工具（[HG] p.2 Facing the Firing / TP3 工程近似口径，§35）
// ---------------------------------------------------------------------------

function terrain(id: string, kind: TerrainFeature["kind"], x1: number, y1: number, x2: number, y2: number): TerrainFeature {
  return {
    id,
    kind,
    outline: [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ],
  };
}

const OP: Pick<Operative, "position" | "baseRadius"> = { position: { x: 5, y: 5 }, baseRadius: 1 };

describe("任务几何：中性 killzone edge 与 TP3 intervening terrain（Stage 31a）", () => {
  it("boardEdgeSegment 给出四条 killzone edge 的端点", () => {
    expect(boardEdgeSegment("top", KT3_PARAMS)).toEqual({ a: { x: 0, y: 0 }, b: { x: 30, y: 0 } });
    expect(boardEdgeSegment("bottom", KT3_PARAMS)).toEqual({ a: { x: 0, y: 22 }, b: { x: 30, y: 22 } });
    expect(boardEdgeSegment("left", KT3_PARAMS)).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 22 } });
    expect(boardEdgeSegment("right", KT3_PARAMS)).toEqual({ a: { x: 30, y: 0 }, b: { x: 30, y: 22 } });
  });

  it("neutralKillzoneEdges 从 dropZones 推导不属于任何一方的棋盘边", () => {
    expect(
      neutralKillzoneEdges(
        {
          alpha: dropZonePolygon("top", KT3_PARAMS),
          beta: dropZonePolygon("bottom", KT3_PARAMS),
        },
        KT3_PARAMS,
      ),
    ).toEqual(["left", "right"]);
    expect(
      neutralKillzoneEdges(
        {
          alpha: dropZonePolygon("left", KT3_PARAMS),
          beta: dropZonePolygon("right", KT3_PARAMS),
        },
        KT3_PARAMS,
      ),
    ).toEqual(["top", "bottom"]);
    expect(neutralKillzoneEdges({}, KT3_PARAMS)).toEqual(["top", "bottom", "left", "right"]);
  });

  it("Heavy terrain 在 control range 内且朝 edge 方向 ⇒ intervening Heavy / LightOrHeavy 都为真", () => {
    const heavy = terrain("heavy", "heavy", 4.5, 3.8, 5.5, 4.4);
    expect(hasInterveningHeavyTerrainToEdge(OP, "top", [heavy], KT3_PARAMS)).toBe(true);
    expect(hasInterveningLightOrHeavyTerrainToEdge(OP, "top", [heavy], KT3_PARAMS)).toBe(true);
  });

  it("Light terrain 只算 LightOrHeavy，不算 Heavy；朝相反方向或超出 control range 不算", () => {
    const light = terrain("light", "light", 4.5, 3.8, 5.5, 4.4);
    expect(hasInterveningHeavyTerrainToEdge(OP, "top", [light], KT3_PARAMS)).toBe(false);
    expect(hasInterveningLightOrHeavyTerrainToEdge(OP, "top", [light], KT3_PARAMS)).toBe(true);

    // 在 operative 另一侧（远离 top edge）
    const behind = terrain("behind", "heavy", 4.5, 5.6, 5.5, 6.2);
    expect(hasInterveningHeavyTerrainToEdge(OP, "top", [behind], KT3_PARAMS)).toBe(false);
    expect(hasInterveningLightOrHeavyTerrainToEdge(OP, "top", [behind], KT3_PARAMS)).toBe(false);

    // 在朝 top 方向但超出 control range（baseRadius 1 + controlRange 1 = 2"）
    const distant = terrain("distant", "heavy", 4.5, 2.4, 5.5, 2.6);
    expect(hasInterveningHeavyTerrainToEdge(OP, "top", [distant], KT3_PARAMS)).toBe(false);
    expect(hasInterveningLightOrHeavyTerrainToEdge(OP, "top", [distant], KT3_PARAMS)).toBe(false);
  });

  it("任务定义/快照地形类型接受 Light（新增 TerrainKind）", () => {
    const mission: MissionDefinition = {
      id: "geo_light_fixture",
      name: "Geometry Light Fixture",
      source: "synthetic",
      dropZones: [
        { slot: "alpha", polygon: dropZonePolygon("top", KT3_PARAMS) },
        { slot: "beta", polygon: dropZonePolygon("bottom", KT3_PARAMS) },
      ],
      objectives: [],
      terrain: [terrain("light", "light", 4.5, 3.8, 5.5, 4.4)],
    };
    expect(validateMissionDefinition(mission)).toEqual([]);
    const bad = { ...mission, terrain: [{ ...mission.terrain[0]!, kind: "lava" }] };
    expect(validateMissionDefinition(bad as unknown as MissionDefinition).join("\n")).toMatch(/kind 非法：lava/);
  });
});
