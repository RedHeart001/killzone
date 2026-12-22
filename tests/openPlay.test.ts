import { describe, expect, it } from "vitest";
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
import {
  BOARD_EDGES,
  dropZonePolygon,
  isBoardEdge,
  oppositeEdge,
  type BoardEdge,
} from "../src/engine/dropZone";
import { stateHash } from "../src/engine/canonical";
import { commit as commitRaw, settleTurningPointVp } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { KT3_PARAMS } from "../src/engine/params";
import { d6At } from "../src/engine/rng";
import type { Action, GameState } from "../src/engine/types";
import { circleFitsInZone, pointInPolygon } from "../src/geometry";
import { createOpenPlayGame } from "../src/data/openPlay";
import type { Roster, RosterOperative } from "../src/data/roster";
import { RosterValidationError } from "../src/data/roster";
import { ctx } from "./fixtures";

function op(
  id: string,
  over: Pick<RosterOperative, "role" | "loadout" | "mark">,
): RosterOperative {
  return { id, ...over };
}

function alphaRoster(): Roster {
  return {
    team: "legionaries",
    name: "Alpha Legionaries",
    points: null,
    operatives: [
      op("a-lead", { role: "aspiring_champion", loadout: ["plasma_pistol", "power_fist"], mark: "KHORNE" }),
      op("a-anointed", { role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" }),
      op("a-balefire", {
        role: "balefire_acolyte",
        loadout: ["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"],
        mark: "TZEENTCH",
      }),
      op("a-butcher", { role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "SLAANESH" }),
      op("a-gunner", { role: "gunner", loadout: ["bolt_pistol", "meltagun", "fists"], mark: "UNDIVIDED" }),
      op("a-warrior", { role: "warrior", loadout: ["boltgun", "fists"], mark: "KHORNE" }),
    ],
  };
}

function betaRoster(): Roster {
  return {
    team: "legionaries",
    name: "Beta Legionaries",
    points: 480,
    operatives: [
      op("b-lead", { role: "chosen", loadout: ["tainted_bolt_pistol", "daemon_blade"], mark: "SLAANESH" }),
      op("b-shrivetalon", { role: "shrivetalon", loadout: ["bolt_pistol", "flensing_blades"], mark: "KHORNE" }),
      op("b-icon", { role: "icon_bearer", loadout: ["boltgun", "fists"], mark: "NURGLE" }),
      op("b-heavy", {
        role: "heavy_gunner",
        loadout: ["bolt_pistol", "heavy_bolter", "fists"],
        mark: "UNDIVIDED",
      }),
      op("b-gunner", { role: "gunner", loadout: ["bolt_pistol", "flamer", "fists"], mark: "TZEENTCH" }),
      op("b-warrior", { role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "NURGLE" }),
    ],
  };
}

function seedWhere(pred: (seed: string) => boolean, base = "open-play-test"): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

function mustRun(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error(`动作 ${action.id} 应合法：${r.reason} / ${r.detail}`);
  return r.state;
}

function other(team: string): string {
  return team === "alpha" ? "beta" : "alpha";
}

/** 在开放的 top/bottom 部署区各放 6 人：批次 2 人，按 initiative 方先手轮换。 */
const TOP_POINTS = [
  { x: 3, y: 2 },
  { x: 7.5, y: 2 },
  { x: 12, y: 2 },
  { x: 16.5, y: 2 },
  { x: 21, y: 2 },
  { x: 25.5, y: 2 },
];
const BOTTOM_POINTS = TOP_POINTS.map((p) => ({ x: p.x, y: 20 }));

function finishStrategy(state: GameState): GameState {
  let s = mustRun(state, rollInitiative());
  const decider = s.initiativeDecider!;
  // 固定由决定者选自己，保持脚本确定性
  s = mustRun(s, chooseInitiative(decider, decider, KT3_PARAMS));
  s = mustRun(s, passGambit(s.activeTeam!));
  s = mustRun(s, passGambit(s.activeTeam!));
  return s;
}

function playFirefight(state: GameState): GameState {
  let s = state;
  while (s.phase === "turning_point" && s.subPhase === "firefight") {
    const team = s.activeTeam!;
    const ready = s.operatives.find(
      (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
    );
    if (!ready) throw new Error(`${team} 没有 ready 干员但仍停在 firefight`);
    s = mustRun(s, setOrder(ready.id, "conceal"));
    s = mustRun(s, endActivation(ready.id));
  }
  return s;
}

function playScriptedGame(seed: string): { hashes: string[]; final: GameState } {
  const hashes: string[] = [];
  let s = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
  hashes.push(stateHash(s));

  const run = (action: Action): void => {
    s = mustRun(s, action);
    hashes.push(stateHash(s));
  };

  run(startDeployment());
  const winner = s.initiative!;
  run(chooseDropZone(winner, "top", KT3_PARAMS));

  const zonePoints: Record<string, typeof TOP_POINTS> = {
    [winner]: TOP_POINTS,
    [other(winner)]: BOTTOM_POINTS,
  };
  const rosterOrder = {
    alpha: alphaRoster().operatives.map((o) => o.id),
    beta: betaRoster().operatives.map((o) => o.id),
  };
  const order = [winner, other(winner)];
  for (let round = 0; round < 3; round++) {
    for (const team of order) {
      for (let j = 0; j < 2; j++) {
        const idx = round * 2 + j;
        run(deploy(rosterOrder[team as "alpha" | "beta"][idx]!, zonePoints[team]![idx]!));
      }
    }
  }

  for (let tp = 1; tp <= KT3_PARAMS.turningPoints; tp++) {
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(tp);
    expect(s.subPhase).toBe("strategy");
    s = finishStrategy(s);
    hashes.push(stateHash(s));
    expect(s.subPhase).toBe("firefight");
    s = playFirefight(s);
    hashes.push(stateHash(s));
    expect(s.vp).toEqual({ alpha: 0, beta: 0 });
  }
  expect(s.phase).toBe("game_end");
  return { hashes, final: s };
}

describe("开放对战开局与部署区选择（[LR] p.1）", () => {
  it("createOpenPlayGame：6+6 未部署、mode=open_play、无 tasks/objectives/VP", () => {
    const game = createOpenPlayGame({ seed: "seed-open-1", alpha: alphaRoster(), beta: betaRoster() });
    expect(game.mode).toBe("open_play");
    expect(game.edition).toBe(KT3_PARAMS.edition);
    expect(game.phase).toBe("setup");
    expect(game.tp).toBe(0);
    expect(game.teams).toEqual(["alpha", "beta"]);
    expect(game.initiative).toBeNull();
    expect(game.activeTeam).toBeNull();
    expect(game.dropZones).toEqual({});
    expect(game.operatives).toHaveLength(12);
    expect(game.operatives.filter((o) => o.team === "alpha")).toHaveLength(6);
    expect(game.operatives.filter((o) => o.team === "beta")).toHaveLength(6);
    expect(game.operatives.every((o) => !o.deployed)).toBe(true);
    expect(game.operatives.every((o) => o.order === null && o.activationState === "ready")).toBe(true);
    expect(game.objectives).toEqual([]);
    expect(game.terrain).toEqual([]);
    expect(game.accessPoints).toEqual([]);
    expect(game.teleportPads).toEqual([]);
    expect(game.casualties).toEqual([]);
    expect(game.vp).toEqual({ alpha: 0, beta: 0 });
    expect(game.cp).toEqual({ alpha: KT3_PARAMS.startCp, beta: KT3_PARAMS.startCp });
    expect(game.cpLedger).toEqual([]);
    expect(game.rng).toEqual({ seed: "seed-open-1", drawn: 0 });
    // 干员数据取自 [LG] 数据卡；点数只在军表层保留、不影响引擎
    expect(game.operatives.find((o) => o.id === "a-lead")!.woundsMax).toBe(15);
    expect(game.operatives.find((o) => o.id === "b-gunner")!.weapons.map((w) => w.id)).toEqual([
      "bolt_pistol",
      "flamer",
      "fists",
    ]);
  });

  it("拒绝非法开局：空种子、非法军表、跨队重复 id、非法基座半径", () => {
    expect(() => createOpenPlayGame({ seed: "", alpha: alphaRoster(), beta: betaRoster() })).toThrow(/种子/);
    expect(() => createOpenPlayGame({ seed: "   ", alpha: alphaRoster(), beta: betaRoster() })).toThrow(/种子/);
    expect(() =>
      createOpenPlayGame({
        seed: "s",
        alpha: { ...alphaRoster(), operatives: [] },
        beta: betaRoster(),
      }),
    ).toThrow(RosterValidationError);
    expect(() =>
      createOpenPlayGame({
        seed: "s",
        alpha: alphaRoster(),
        beta: { ...betaRoster(), operatives: betaRoster().operatives.slice(0, 5) },
      }),
    ).toThrow(RosterValidationError);

    const dupId = betaRoster();
    dupId.operatives[5] = { ...dupId.operatives[5]!, id: "a-lead" };
    expect(() => createOpenPlayGame({ seed: "s", alpha: alphaRoster(), beta: dupId })).toThrow(/重复/);

    expect(() =>
      createOpenPlayGame({ seed: "s", alpha: alphaRoster(), beta: betaRoster(), baseRadiusIn: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      createOpenPlayGame({ seed: "s", alpha: alphaRoster(), beta: betaRoster(), baseRadiusIn: Number.NaN }),
    ).toThrow(RangeError);
  });

  it("部署区几何：4 条边对应 3\" 深带状区，对边正确；边框越界拒绝", () => {
    expect(BOARD_EDGES).toEqual(["top", "bottom", "left", "right"]);
    expect(isBoardEdge("top")).toBe(true);
    expect(isBoardEdge("middle")).toBe(false);
    expect(dropZonePolygon("top", KT3_PARAMS)).toEqual([
      { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 3 }, { x: 0, y: 3 },
    ]);
    expect(dropZonePolygon("bottom", KT3_PARAMS)).toEqual([
      { x: 0, y: 19 }, { x: 30, y: 19 }, { x: 30, y: 22 }, { x: 0, y: 22 },
    ]);
    expect(dropZonePolygon("left", KT3_PARAMS)).toEqual([
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 22 }, { x: 0, y: 22 },
    ]);
    expect(dropZonePolygon("right", KT3_PARAMS)).toEqual([
      { x: 27, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 22 }, { x: 27, y: 22 },
    ]);
    expect(oppositeEdge("top")).toBe("bottom");
    expect(oppositeEdge("bottom")).toBe("top");
    expect(oppositeEdge("left")).toBe("right");
    expect(oppositeEdge("right")).toBe("left");
    expect(() => dropZonePolygon("top", { ...KT3_PARAMS, dropZoneDepthIn: 12 })).toThrow(RangeError);
  });

  it("start_deployment 后由部署 initiative 方 choose_drop_zone 选边，对边归对方", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1));
    const expectedWinner = d6At(seed, 0) > d6At(seed, 1) ? "alpha" : "beta";
    const game = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });

    // setup 阶段不能选边
    expect(commit(game, chooseDropZone("alpha", "top", KT3_PARAMS), ctx).ok).toBe(false);

    const started = mustRun(game, startDeployment());
    expect(started.phase).toBe("deploy");
    expect(started.initiative).toBe(expectedWinner);
    expect(started.activeTeam).toBe(expectedWinner);
    expect(started.dropZones).toEqual({});
    expect(started.rng.drawn).toBe(2);

    // 未选边前不能部署
    const firstWinnerOp = started.operatives.find((o) => o.team === expectedWinner)!;
    expect(commit(started, deploy(firstWinnerOp.id, { x: 15, y: 11 }), ctx).ok).toBe(false);

    // 非 initiative 方不能选边；非法边拒绝
    expect(commit(started, chooseDropZone(other(expectedWinner), "top", KT3_PARAMS), ctx).ok).toBe(false);
    expect(
      commit(started, chooseDropZone(expectedWinner, "diagonal" as BoardEdge, KT3_PARAMS), ctx).ok,
    ).toBe(false);

    const chosen = mustRun(started, chooseDropZone(expectedWinner, "left", KT3_PARAMS));
    expect(chosen.dropZones[expectedWinner]).toEqual(dropZonePolygon("left", KT3_PARAMS));
    expect(chosen.dropZones[other(expectedWinner)]).toEqual(dropZonePolygon("right", KT3_PARAMS));
    expect(chosen.activeTeam).toBe(expectedWinner);
    // 不能重复选边
    expect(commit(chosen, chooseDropZone(expectedWinner, "top", KT3_PARAMS), ctx).ok).toBe(false);
  });

  it("每条边都能选，且对方获得对边部署区", () => {
    for (const edge of BOARD_EDGES) {
      for (const seed of [
        seedWhere((s) => d6At(s, 0) > d6At(s, 1), `edge-alpha-${edge}`),
        seedWhere((s) => d6At(s, 1) > d6At(s, 0), `edge-beta-${edge}`),
      ]) {
        const game = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
        const started = mustRun(game, startDeployment());
        const winner = started.initiative!;
        const chosen = mustRun(started, chooseDropZone(winner, edge, KT3_PARAMS));
        expect(chosen.dropZones[winner]).toEqual(dropZonePolygon(edge, KT3_PARAMS));
        expect(chosen.dropZones[other(winner)]).toEqual(dropZonePolygon(oppositeEdge(edge), KT3_PARAMS));
        expect(chosen.initiative).toBe(winner);
      }
    }
  });

  it("任务模式不能 choose_drop_zone（任务部署区由任务包给定）", () => {
    const game = createOpenPlayGame({ seed: "s-mission", alpha: alphaRoster(), beta: betaRoster() });
    const mission = { ...mustRun(game, startDeployment()), mode: "mission" as const };
    expect(commit(mission, chooseDropZone(mission.initiative!, "top", KT3_PARAMS), ctx).ok).toBe(false);
  });

  it("部署校验：必须在己方部署区内且基座完全位于区内、不重叠、按 1/3 批次轮换", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1));
    let s = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
    s = mustRun(s, startDeployment());
    const winner = s.initiative!;
    const loser = other(winner);
    s = mustRun(s, chooseDropZone(winner, "top", KT3_PARAMS));

    const idsByTeam: Record<string, string[]> = {
      alpha: alphaRoster().operatives.map((o) => o.id),
      beta: betaRoster().operatives.map((o) => o.id),
    };
    const winnerIds = idsByTeam[winner]!;
    const loserIds = idsByTeam[loser]!;
    const w0 = winnerIds[0]!;
    const w1 = winnerIds[1]!;
    const l0 = loserIds[0]!;

    // 对方部署区在下方：不能放到上方区；上方区外/中心也不行
    expect(commit(s, deploy(l0, { x: 10, y: 2 }), ctx).ok).toBe(false);
    expect(commit(s, deploy(w0, { x: 15, y: 11 }), ctx).ok).toBe(false);
    // 圆心在区内但基座跨越部署区边界（y=0.5，半径 1 超出 y<0）
    expect(commit(s, deploy(w0, { x: 10, y: 0.5 }), ctx).ok).toBe(false);
    // 圆心在区内且基座贴界（y=1 相切）合法
    s = mustRun(s, deploy(w0, { x: 10, y: 1 }));
    expect(s.operatives.find((o) => o.id === w0)).toMatchObject({
      deployed: true,
      order: "conceal",
      position: { x: 10, y: 1 },
    });
    expect(s.activeTeam).toBe(winner); // 6 人队批次 2 人，刚放 1 人继续
    // 同队另一个位置与已部署干员重叠
    expect(commit(s, deploy(w1, { x: 10.5, y: 1 }), ctx).ok).toBe(false);
    // 轮到对方前不能抢先部署；放满 2 人后换对方
    s = mustRun(s, deploy(w1, { x: 14, y: 2 }));
    expect(s.activeTeam).toBe(loser);
    expect(commit(s, deploy(winnerIds[2]!, { x: 18, y: 2 }), ctx).ok).toBe(false);
    // 对方也不能放到上方区或越界
    expect(commit(s, deploy(l0, { x: 10, y: 2 }), ctx).ok).toBe(false);
    expect(commit(s, deploy(l0, { x: 10, y: 21.5 }), ctx).ok).toBe(false);
    s = mustRun(s, deploy(l0, { x: 10, y: 21 }));
    expect(s.operatives.find((o) => o.id === l0)).toMatchObject({ deployed: true, order: "conceal" });
  });
});

describe("无任务开放对战全流程：部署 → 4 TP → game_end（§13）", () => {
  it("6+6 全部部署在各自部署区内 → TP1 Strategy/Firefight → 4 TP 打完；VP 始终 0–0", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "full-game");
    let s = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
    s = mustRun(s, startDeployment());
    const winner = s.initiative!;
    const loser = other(winner);
    s = mustRun(s, chooseDropZone(winner, "top", KT3_PARAMS));
    expect(s.dropZones[winner]).toEqual(dropZonePolygon("top", KT3_PARAMS));
    expect(s.dropZones[loser]).toEqual(dropZonePolygon("bottom", KT3_PARAMS));

    const ids: Record<string, string[]> = {
      alpha: alphaRoster().operatives.map((o) => o.id),
      beta: betaRoster().operatives.map((o) => o.id),
    };
    const points: Record<string, typeof TOP_POINTS> = {
      [winner]: TOP_POINTS,
      [loser]: BOTTOM_POINTS,
    };
    const order = [winner, loser];
    for (let round = 0; round < 3; round++) {
      for (const team of order) {
        for (let j = 0; j < 2; j++) {
          const idx = round * 2 + j;
          const opId = ids[team]![idx]!;
          const point = points[team]![idx]!;
          s = mustRun(s, deploy(opId, point));
          expect(s.vp).toEqual({ alpha: 0, beta: 0 });
        }
      }
    }

    // 部署自动进入 TP1 Strategy 的 roll 步骤
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(1);
    expect(s.subPhase).toBe("strategy");
    expect(s.strategyStep).toBe("roll");
    expect(s.activeTeam).toBeNull();
    expect(s.activeOperativeId).toBeNull();
    expect(s.operatives.every((o) => o.deployed && o.order === "conceal")).toBe(true);
    for (const team of ["alpha", "beta"]) {
      const zone = s.dropZones[team]!;
      for (const o of s.operatives.filter((x) => x.team === team)) {
        expect(pointInPolygon(o.position, zone)).toBe(true);
        expect(circleFitsInZone({ position: o.position, baseRadius: o.baseRadius }, zone, 0)).toBe(true);
      }
    }
    // 所有干员 fully inside 自己的 3" 深部署区（上方已逐个验证 pointInPolygon / circleFitsInZone）

    // TP1 完整跑完 Strategy → Firefight；TP 结束时结算：开放对战无任务 VP，仍为 0–0
    s = mustRun(s, rollInitiative());
    expect(s.strategyStep).toBe("decide");
    const decider = s.initiativeDecider!;
    s = mustRun(s, chooseInitiative(decider, winner, KT3_PARAMS));
    expect(s.strategyStep).toBe("gambits");
    expect(s.activeTeam).toBe(winner);
    // 首个 Strategy phase 双方各 +1CP（起始 2）
    expect(s.cp).toEqual({ alpha: 3, beta: 3 });
    expect(s.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: 1, reason: "strategy_phase_gain" },
      { tp: 1, team: "beta", delta: 1, reason: "strategy_phase_gain" },
    ]);

    s = mustRun(s, passGambit(s.activeTeam!));
    expect(s.subPhase).toBe("strategy");
    s = mustRun(s, passGambit(s.activeTeam!));
    expect(s.subPhase).toBe("firefight");
    expect(s.activeTeam).toBe(winner);

    s = playFirefight(s);
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(2);
    expect(s.subPhase).toBe("strategy");
    expect(s.strategyStep).toBe("roll");
    expect(s.vp).toEqual({ alpha: 0, beta: 0 });

    // 打完全部 4 个 TP
    for (let tp = 2; tp <= KT3_PARAMS.turningPoints; tp++) {
      expect(s.phase).toBe("turning_point");
      expect(s.tp).toBe(tp);
      s = finishStrategy(s);
      expect(s.subPhase).toBe("firefight");
      s = playFirefight(s);
      expect(s.vp).toEqual({ alpha: 0, beta: 0 });
    }
    expect(s.phase).toBe("game_end");
    expect(s.tp).toBe(4);
    expect(s.subPhase).toBeNull();
    expect(s.strategyStep).toBeNull();
    expect(s.activeTeam).toBeNull();
    expect(s.activeOperativeId).toBeNull();
    expect(s.vp).toEqual({ alpha: 0, beta: 0 });
    // 4 个 TP：每 TP 2 条 CP 发放账目
    expect(s.cpLedger).toHaveLength(8);
    expect(s.cpLedger.every((e) => e.reason === "strategy_phase_gain")).toBe(true);
    // 未使用 CP：起始每方 2CP，TP1 双方各 +1，TP2–TP4 每 TP 有 initiative +1 / 无 initiative +2
    const expectedTotalCp =
      KT3_PARAMS.startCp * 2 +
      KT3_PARAMS.firstStrategyPhaseCp * 2 +
      (KT3_PARAMS.laterStrategyPhaseCp.withInitiative + KT3_PARAMS.laterStrategyPhaseCp.withoutInitiative) * 3;
    expect(s.cp.alpha! + s.cp.beta!).toBe(expectedTotalCp);
  });

  it("同种子可复现（N2）：完整脚本的逐步 hash 相同；不同种子不同；replay 记录流程动作", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "determinism");
    const a = playScriptedGame(seed);
    const b = playScriptedGame(seed);
    expect(a.hashes).toEqual(b.hashes);
    expect(stateHash(a.final)).toBe(stateHash(b.final));
    expect(a.final.vp).toEqual({ alpha: 0, beta: 0 });
    expect(a.final.phase).toBe("game_end");

    const seed2 = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "determinism-other");
    const c = playScriptedGame(seed2);
    expect(c.hashes[0]).not.toBe(a.hashes[0]);
    expect(c.hashes).not.toEqual(a.hashes);

    // commit 产出的 ReplayStep：startDeployment 与 choose_drop_zone 都被记录
    const game = createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
    const rStart = commit(game, startDeployment(), ctx);
    expect(rStart.ok).toBe(true);
    if (!rStart.ok) throw new Error("unreachable");
    expect(rStart.step).toMatchObject({
      phase: "setup",
      actionKind: "start_deployment",
      actorId: "system",
      cost: { ap: 0 },
      rngDraws: 2,
    });
    const rZone = commit(rStart.state, chooseDropZone(rStart.state.initiative!, "right", KT3_PARAMS), ctx);
    expect(rZone.ok).toBe(true);
    if (!rZone.ok) throw new Error("unreachable");
    expect(rZone.step).toMatchObject({
      phase: "deploy",
      actionKind: "choose_drop_zone",
      actorId: rStart.state.initiative,
      cost: { ap: 0 },
      rngDraws: 0,
    });
  });

  it("VP 结算钩子：开放对战/无 objectives 不结算；任务模式预留但不臆造规则", () => {
    const game = createOpenPlayGame({ seed: "vp-hook", alpha: alphaRoster(), beta: betaRoster() });
    const open = { ...game, vp: { alpha: 0, beta: 0 } };
    settleTurningPointVp(open);
    expect(open.vp).toEqual({ alpha: 0, beta: 0 });

    const mission: GameState = {
      ...open,
      mode: "mission",
      objectives: [
        { id: "o1", kind: "primary", zone: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], controller: null, controlledTps: {} },
      ],
      vp: { alpha: 1, beta: 2 },
    };
    const before = stateHash(mission);
    settleTurningPointVp(mission);
    expect(mission.vp).toEqual({ alpha: 1, beta: 2 });
    expect(stateHash(mission)).toBe(before);
  });
});
