import { describe, expect, it } from "vitest";
import { createMissionGame } from "../src/data/missionGame";
import {
  MISSION_REGISTRY,
  buildMissionRegistry,
  checkMissionDropZonesOnBoard,
  getMissionDefinition,
  missionToSetupData,
  validateMissionDefinition,
  type MissionDefinition,
} from "../src/data/mission";
import { dropZonePolygon } from "../src/engine/dropZone";
import {
  chooseDropZone,
  chooseInitiative,
  deploy,
  endActivation,
  passGambit,
  rollInitiative,
  setOrder,
  startDeployment,
} from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, ReplayLog } from "../src/engine/types";
import { ctx } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

// ---------------------------------------------------------------------------
// Stage 20：任务包数据模型与合成任务包回归（§24）
//
// 合成任务包仅测试用（非官方数据）；生产 MISSION_REGISTRY 为空 —— 本地免费 PDF
// 没有任务图/objective/计分（§12），不编造任何任务。
// ---------------------------------------------------------------------------

const SYNTHETIC_MISSION: MissionDefinition = {
  id: "synthetic_demo_mission",
  name: "Synthetic Demo Mission",
  source: "synthetic（仅测试夹具，非官方任务数据）",
  note: "仅用于验证任务包数据驱动路径；objective 控制判定与 VP 计分仍缺官方数据（§12）。",
  dropZones: [
    { slot: "alpha", polygon: dropZonePolygon("top", KT3_PARAMS) },
    { slot: "beta", polygon: dropZonePolygon("bottom", KT3_PARAMS) },
  ],
  objectives: [
    {
      id: "center",
      kind: "primary",
      zone: [
        { x: 12, y: 9 },
        { x: 18, y: 9 },
        { x: 18, y: 13 },
        { x: 12, y: 13 },
      ],
    },
    {
      id: "flank",
      kind: "secondary",
      zone: [
        { x: 2, y: 9 },
        { x: 6, y: 9 },
        { x: 6, y: 13 },
        { x: 2, y: 13 },
      ],
    },
  ],
  terrain: [
    {
      id: "ruin-north",
      kind: "blocking",
      outline: [
        { x: 7, y: 6 },
        { x: 9, y: 6 },
        { x: 9, y: 8 },
        { x: 7, y: 8 },
      ],
    },
  ],
};

const TOP_POINTS = [
  { x: 3, y: 2 },
  { x: 7.5, y: 2 },
  { x: 12, y: 2 },
  { x: 16.5, y: 2 },
  { x: 21, y: 2 },
  { x: 25.5, y: 2 },
];
const BOTTOM_POINTS = TOP_POINTS.map((p) => ({ x: p.x, y: 20 }));

function playMissionGame(seed: string): { start: GameState; state: GameState; replay: ReplayLog } {
  let state = createMissionGame({
    seed,
    alpha: alphaRoster(),
    beta: betaRoster(),
    mission: SYNTHETIC_MISSION,
  });
  const start = state;
  let replay = createReplay(seed, KT3_PARAMS.edition);
  const run = (action: Action): void => {
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(`任务对局脚本动作 ${action.id} 应合法：${result.reason} / ${result.detail}`);
    }
    state = result.state;
    replay = appendStep(replay, result.step);
  };

  run(startDeployment());
  const idsByTeam: Record<string, string[]> = {
    alpha: alphaRoster().operatives.map((o) => o.id),
    beta: betaRoster().operatives.map((o) => o.id),
  };
  while (state.phase === "deploy") {
    const team = state.activeTeam!;
    const index = state.operatives.filter((o) => o.team === team && o.deployed).length;
    const opId = idsByTeam[team]![index]!;
    const points = team === "alpha" ? TOP_POINTS : BOTTOM_POINTS;
    run(deploy(opId, points[index]!));
  }

  while (state.phase === "turning_point") {
    if (state.subPhase === "strategy") {
      if (state.strategyStep === "roll") {
        run(rollInitiative());
      } else if (state.strategyStep === "decide") {
        const decider = state.initiativeDecider!;
        run(chooseInitiative(decider, decider, KT3_PARAMS));
      } else if (state.strategyStep === "gambits") {
        run(passGambit(state.activeTeam!));
      } else {
        throw new Error(`未知 strategyStep：${String(state.strategyStep)}`);
      }
    } else if (state.subPhase === "firefight") {
      const team = state.activeTeam!;
      const ready = state.operatives.find(
        (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
      );
      if (!ready) throw new Error(`${team} 没有 ready 干员却仍在 Firefight`);
      if (!ready.activationStarted) run(setOrder(ready.id, "conceal"));
      run(endActivation(ready.id));
    } else {
      throw new Error("turning_point 阶段 subPhase 为空");
    }
  }
  return { start, state, replay };
}

describe("任务包数据模型与校验（M9）", () => {
  it("生产注册表为空（不编造任务数据）；合成任务定义自洽且可注册/查询", () => {
    expect(Object.keys(MISSION_REGISTRY)).toEqual([]);
    expect(getMissionDefinition("synthetic_demo_mission", MISSION_REGISTRY)).toBeNull();
    expect(getMissionDefinition("toString", MISSION_REGISTRY)).toBeNull();
    expect(Object.isFrozen(MISSION_REGISTRY)).toBe(true);

    expect(validateMissionDefinition(SYNTHETIC_MISSION)).toEqual([]);
    const registry = buildMissionRegistry([SYNTHETIC_MISSION]);
    expect(getMissionDefinition("synthetic_demo_mission", registry)).toBe(SYNTHETIC_MISSION);
    expect(checkMissionDropZonesOnBoard(SYNTHETIC_MISSION, KT3_PARAMS)).toBeNull();
  });

  it("validateMissionDefinition 拒绝缺部署区槽位/重复 id/非法 kind/缺 source/部署区越界", () => {
    expect(validateMissionDefinition({ ...SYNTHETIC_MISSION, id: "" }).join("\n")).toMatch(/id 不能为空/);
    expect(validateMissionDefinition({ ...SYNTHETIC_MISSION, name: "  " }).join("\n")).toMatch(/缺少 name/);
    expect(validateMissionDefinition({ ...SYNTHETIC_MISSION, source: "" }).join("\n")).toMatch(/缺少 source/);

    const missingBeta = {
      ...SYNTHETIC_MISSION,
      dropZones: [SYNTHETIC_MISSION.dropZones[0]!],
    };
    expect(validateMissionDefinition(missingBeta).join("\n")).toMatch(/缺少 beta 的部署区/);

    const duplicateSlot = {
      ...SYNTHETIC_MISSION,
      dropZones: [SYNTHETIC_MISSION.dropZones[0]!, SYNTHETIC_MISSION.dropZones[0]!],
    };
    expect(validateMissionDefinition(duplicateSlot).join("\n")).toMatch(/slot 重复/);

    const unknownSlot = {
      ...SYNTHETIC_MISSION,
      dropZones: [
        SYNTHETIC_MISSION.dropZones[0]!,
        SYNTHETIC_MISSION.dropZones[1]!,
        { slot: "gamma", polygon: SYNTHETIC_MISSION.dropZones[0]!.polygon },
      ],
    };
    expect(validateMissionDefinition(unknownSlot).join("\n")).toMatch(/slot 非法：gamma/);

    const badObjective = {
      ...SYNTHETIC_MISSION,
      objectives: [
        { id: "o1", kind: "tertiary", zone: SYNTHETIC_MISSION.objectives[0]!.zone },
      ],
    };
    expect(validateMissionDefinition(badObjective as unknown as MissionDefinition).join("\n")).toMatch(
      /kind 非法/,
    );

    const dupObjective = {
      ...SYNTHETIC_MISSION,
      objectives: [SYNTHETIC_MISSION.objectives[0]!, SYNTHETIC_MISSION.objectives[0]!],
    };
    expect(validateMissionDefinition(dupObjective).join("\n")).toMatch(/id 重复：center/);

    const badZone = {
      ...SYNTHETIC_MISSION,
      objectives: [{ id: "o1", kind: "primary", zone: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }],
    };
    expect(validateMissionDefinition(badZone as unknown as MissionDefinition).join("\n")).toMatch(
      /至少需要 3 个点/,
    );

    const nanZone = {
      ...SYNTHETIC_MISSION,
      objectives: [
        {
          id: "o1",
          kind: "primary",
          zone: [{ x: Number.NaN, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }],
        },
      ],
    };
    expect(validateMissionDefinition(nanZone as unknown as MissionDefinition).join("\n")).toMatch(
      /有限数值坐标/,
    );

    const badTerrain = {
      ...SYNTHETIC_MISSION,
      terrain: [{ id: "t1", kind: "lava", outline: SYNTHETIC_MISSION.terrain[0]!.outline }],
    };
    expect(validateMissionDefinition(badTerrain as unknown as MissionDefinition).join("\n")).toMatch(
      /kind 非法：lava/,
    );

    const offBoard: MissionDefinition = {
      ...SYNTHETIC_MISSION,
      dropZones: [
        { slot: "alpha", polygon: [{ x: -1, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: -1, y: 3 }] },
        SYNTHETIC_MISSION.dropZones[1]!,
      ],
    };
    expect(validateMissionDefinition(offBoard)).toEqual([]);
    expect(checkMissionDropZonesOnBoard(offBoard, KT3_PARAMS)).toMatch(/超出 30″ × 22″ 棋盘/);

    expect(() => buildMissionRegistry([SYNTHETIC_MISSION, SYNTHETIC_MISSION])).toThrow(/任务 id 重复/);
    expect(() => buildMissionRegistry([missingBeta])).toThrow(/任务注册表不合法/);
  });

  it("missionToSetupData 深拷贝任务数据，返回的部署区/目标/地形可被状态安全修改", () => {
    const data = missionToSetupData(SYNTHETIC_MISSION);
    expect(Object.keys(data.dropZones).sort()).toEqual(["alpha", "beta"]);
    expect(data.objectives).toHaveLength(2);
    expect(data.objectives[0]).toMatchObject({ id: "center", kind: "primary", controller: null });
    expect(data.objectives[0]!.controlledTps).toEqual({});
    expect(data.terrain).toHaveLength(1);

    data.dropZones.alpha![0]!.x = 999;
    data.objectives[0]!.zone[0]!.y = 999;
    data.terrain[0]!.outline[0]!.x = 999;
    expect(SYNTHETIC_MISSION.dropZones[0]!.polygon[0]!.x).not.toBe(999);
    expect(SYNTHETIC_MISSION.objectives[0]!.zone[0]!.y).not.toBe(999);
    expect(SYNTHETIC_MISSION.terrain[0]!.outline[0]!.x).not.toBe(999);
  });
});

describe("任务模式开局与合成任务包整局回归（M9）", () => {
  it("createMissionGame：mode=mission、部署区/目标/地形来自任务、拒绝 choose_drop_zone、非法任务拒绝", () => {
    const game = createMissionGame({
      seed: "m9-mission-open",
      alpha: alphaRoster(),
      beta: betaRoster(),
      mission: SYNTHETIC_MISSION,
    });
    expect(game.mode).toBe("mission");
    expect(game.phase).toBe("setup");
    expect(game.dropZones.alpha).toEqual(dropZonePolygon("top", KT3_PARAMS));
    expect(game.dropZones.beta).toEqual(dropZonePolygon("bottom", KT3_PARAMS));
    expect(game.objectives.map((o) => o.id)).toEqual(["center", "flank"]);
    expect(game.objectives.every((o) => o.controller === null)).toBe(true);
    expect(game.terrain.map((t) => t.id)).toEqual(["ruin-north"]);
    expect(game.operatives).toHaveLength(12);
    expect(game.vp).toEqual({ alpha: 0, beta: 0 });

    // 过 start_deployment 后，任务模式不能 choose_drop_zone（部署区已由任务给定）
    const started = commit(game, startDeployment(), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error("unreachable");
    expect(started.state.phase).toBe("deploy");
    const choose = commit(started.state, chooseDropZone(started.state.initiative!, "top", KT3_PARAMS), ctx);
    expect(choose.ok).toBe(false);
    if (choose.ok) throw new Error("unreachable");
    expect(choose.detail).toContain("只在无任务开放对战合法");

    // 非法任务定义 / 部署区越界直接拒绝
    expect(() =>
      createMissionGame({
        seed: "m9-mission-bad",
        alpha: alphaRoster(),
        beta: betaRoster(),
        mission: { ...SYNTHETIC_MISSION, objectives: [] as never, id: "" },
      }),
    ).toThrow(/任务定义不合法/);
    expect(() =>
      createMissionGame({
        seed: "m9-mission-off",
        alpha: alphaRoster(),
        beta: betaRoster(),
        mission: {
          ...SYNTHETIC_MISSION,
          dropZones: [
            { slot: "alpha", polygon: [{ x: -1, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: -1, y: 3 }] },
            SYNTHETIC_MISSION.dropZones[1]!,
          ],
        },
      }),
    ).toThrow(/超出 30″ × 22″ 棋盘/);
  });

  it("合成任务包完整对局：4 TP → game_end，回放可复现、快照可恢复、战报聚合任务目标", () => {
    const played = playMissionGame("m9-mission-play");
    expect(played.state.phase).toBe("game_end");
    expect(played.state.tp).toBe(4);
    expect(played.state.mode).toBe("mission");
    // 任务计分未接入：VP 仍 0–0，结果按 vp_comparison 平局（不臆造任务计分）
    expect(played.state.vp).toEqual({ alpha: 0, beta: 0 });
    expect(played.state.result).toMatchObject({ outcome: "draw", basis: "vp_comparison" });

    const replayed = replayGame(played.start, played.replay, KT3_PARAMS);
    expect(replayed.steps).toHaveLength(played.replay.steps.length);
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));
    const second = replayGame(played.start, played.replay, KT3_PARAMS);
    expect(second.hashes).toEqual(replayed.hashes);

    // 快照往返（任务模式的 objectives/terrain 进快照并通过审计）
    const raw = exportSnapshot(played.state, played.replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.state.objectives.map((o) => o.id)).toEqual(["center", "flank"]);

    // 战报：objective 聚合来自任务定义（控制时长未结算，全 0），存活回合数为 4
    const report = buildReport(played.state, {
      initial: played.start,
      log: played.replay,
      params: KT3_PARAMS,
    });
    expect(report.mode).toBe("mission");
    expect(report.objectives.map((o) => o.id)).toEqual(["center", "flank"]);
    expect(report.objectives.every((o) => o.maxControlledTps === 0)).toBe(true);
    expect(report.objectiveControlTotals).toEqual({ alpha: 0, beta: 0 });
    expect(report.operatives).toHaveLength(12);
    expect(report.operatives.every((o) => o.alive && o.survivedTps === 4)).toBe(true);
    expect(report.survivalSource).toBe("replay");
    expect(report.damageSource).toBe("replay");
  });
});
