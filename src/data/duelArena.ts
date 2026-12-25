import type { EliminationArenaState } from "../engine/types";

/**
 * 原创中立决斗场「回声工场」。只使用兵种编号、尺寸与抽象工业废墟造型；
 * 不是 Hivesprawl、Approved Ops 或官方地图的重绘。
 *
 * 所有障碍是封闭、无窗、无门的单层实心轮廓；首版不能攀爬或穿越。
 * heightIn 只控制 Three.js 造型，规则上每个轮廓都阻挡视线、移动与穿越。
 * 布局按 180° 旋转对称，四条边内 3 英寸留作合法部署带。
 */
export function createNeutralDuelArena(): EliminationArenaState {
  return {
    id: "echo-foundry-neutral-v1",
    version: 1,
    widthIn: 30,
    depthIn: 22,
    obstacles: [
      { id: "west-bastion", kind: "heavy", heightIn: 2.1, outline: [
        { x: 5, y: 5 }, { x: 8.8, y: 5 }, { x: 8.8, y: 8.5 },
        { x: 6.6, y: 8.5 }, { x: 6.6, y: 6.8 }, { x: 5, y: 6.8 },
      ] },
      { id: "east-bastion", kind: "heavy", heightIn: 2.1, outline: [
        { x: 25, y: 17 }, { x: 21.2, y: 17 }, { x: 21.2, y: 13.5 },
        { x: 23.4, y: 13.5 }, { x: 23.4, y: 15.2 }, { x: 25, y: 15.2 },
      ] },
      { id: "west-screen", kind: "heavy", heightIn: 1.8, outline: [
        { x: 3.8, y: 10 }, { x: 6.2, y: 10 }, { x: 6.2, y: 12.3 }, { x: 3.8, y: 12.3 },
      ] },
      { id: "east-screen", kind: "heavy", heightIn: 1.8, outline: [
        { x: 23.8, y: 9.7 }, { x: 26.2, y: 9.7 }, { x: 26.2, y: 12 }, { x: 23.8, y: 12 },
      ] },
      { id: "central-relay", kind: "heavy", heightIn: 2.5, outline: [
        { x: 13.4, y: 9.9 }, { x: 16.6, y: 9.9 }, { x: 17.3, y: 10.6 }, { x: 17.3, y: 11.4 },
        { x: 16.6, y: 12.1 }, { x: 13.4, y: 12.1 }, { x: 12.7, y: 11.4 }, { x: 12.7, y: 10.6 },
      ] },
      { id: "south-cache", kind: "blocking", heightIn: 1.5, outline: [
        { x: 10.5, y: 4.8 }, { x: 13, y: 4.8 }, { x: 13, y: 6.4 }, { x: 10.5, y: 6.4 },
      ] },
      { id: "north-cache", kind: "blocking", heightIn: 1.5, outline: [
        { x: 17, y: 15.6 }, { x: 19.5, y: 15.6 }, { x: 19.5, y: 17.2 }, { x: 17, y: 17.2 },
      ] },
    ],
  };
}

