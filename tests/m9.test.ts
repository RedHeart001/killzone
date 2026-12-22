import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import {
  RosterValidationError,
  canonicalTeamLoadout,
  rosterToOperatives,
  teamOperativeToEngine,
  validateRoster,
  type Roster,
} from "../src/data/roster";
import {
  buildTeamRegistry,
  getTeamDefinition,
  validateTeamDefinition,
  type TeamDefinition,
} from "../src/data/team";
import { ANGELS_OF_DEATH_TEAM, LEGIONARIES_TEAM, TEAM_REGISTRY } from "../src/data/teams";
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
import {
  appendStep,
  createReplay,
  createReplaySession,
  parse,
  replayGame,
} from "../src/engine/replay";
import type { Action, GameState, ReplayLog } from "../src/engine/types";
import { ctx } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * M9 首切片（Stage 16）：数据驱动队伍注册表。
 *
 * 验收口径：每加一支队伍，引擎单测全绿、旧回放不破。
 * 这里用一个**仅测试用**的合成队伍（非官方规则数据，不进入生产注册表）走完
 * 完整开放对战与回放，并重放 Stage 11–15 期间冻结的旧 Legionaries 完整回放。
 */

// ---------------------------------------------------------------------------
// 仅测试用合成队伍：2 人队、无阵营选项系统，验证引擎/军表层不依赖 Legionaries
// ---------------------------------------------------------------------------

const SYNTHETIC_TEAM: TeamDefinition = {
  id: "synthetic_demo",
  name: "Synthetic Demo Team",
  killTeamSize: 2,
  leaderCount: 1,
  operativeChoice: null,
  weapons: {
    demo_rifle: {
      id: "demo_rifle",
      name: "Demo rifle",
      kind: "ranged",
      atk: 3,
      hit: 3,
      dmgNormal: 2,
      dmgCrit: 3,
      rangeIn: 12,
      rules: [],
    },
    demo_blade: {
      id: "demo_blade",
      name: "Demo blade",
      kind: "melee",
      atk: 3,
      hit: 3,
      dmgNormal: 2,
      dmgCrit: 3,
      rangeIn: null,
      rules: [],
    },
  },
  weaponOptions: {
    demo_rifle: { id: "demo_rifle", name: "Demo rifle", weaponIds: ["demo_rifle"] },
    demo_blade: { id: "demo_blade", name: "Demo blade", weaponIds: ["demo_blade"] },
  },
  datasheets: {
    demo_leader: {
      role: "demo_leader",
      name: "Demo Leader",
      aliases: ["Leader"],
      apl: 3,
      moveIn: 6,
      save: 4,
      wounds: 10,
      keywords: ["DEMO", "LEADER"],
      abilities: [],
      allowedLoadouts: [["demo_rifle", "demo_blade"]],
      leader: true,
      unique: true,
    },
    demo_trooper: {
      role: "demo_trooper",
      name: "Demo Trooper",
      aliases: ["Trooper"],
      apl: 3,
      moveIn: 6,
      save: 5,
      wounds: 8,
      keywords: ["DEMO", "TROOPER"],
      abilities: [],
      allowedLoadouts: [["demo_rifle"], ["demo_blade"]],
      leader: false,
      unique: false,
    },
  },
};

const SYNTHETIC_REGISTRY = buildTeamRegistry([LEGIONARIES_TEAM, SYNTHETIC_TEAM]);

function syntheticAlpha(): Roster<string> {
  return {
    team: "synthetic_demo",
    name: "Alpha Synthetic",
    points: null,
    operatives: [
      { id: "sa-lead", role: "demo_leader", loadout: ["demo_rifle", "demo_blade"] },
      { id: "sa-trooper", role: "demo_trooper", loadout: ["demo_rifle"] },
    ],
  };
}

function syntheticBeta(): Roster<string> {
  return {
    team: "synthetic_demo",
    name: "Beta Synthetic",
    points: null,
    operatives: [
      { id: "sb-lead", role: "demo_leader", loadout: ["demo_blade", "demo_rifle"] },
      { id: "sb-trooper", role: "demo_trooper", loadout: ["demo_blade"] },
    ],
  };
}

interface PlayedSynthetic {
  start: GameState;
  state: GameState;
  replay: ReplayLog;
}

function playSyntheticGame(seed: string): PlayedSynthetic {
  let state = createOpenPlayGame({
    seed,
    alpha: syntheticAlpha(),
    beta: syntheticBeta(),
    teams: SYNTHETIC_REGISTRY,
  });
  const start = state;
  let replay = createReplay(seed, KT3_PARAMS.edition);

  const run = (action: Action): void => {
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(`合成队伍脚本动作 ${action.id} 应合法：${result.reason} / ${result.detail}`);
    }
    state = result.state;
    replay = appendStep(replay, result.step);
  };

  run(startDeployment());
  const topTeam = state.initiative!;
  run(chooseDropZone(topTeam, "top", KT3_PARAMS));

  const rosters: Record<string, Roster<string>> = {
    alpha: syntheticAlpha(),
    beta: syntheticBeta(),
  };
  const topPoints = [
    { x: 5, y: 2 },
    { x: 10, y: 2 },
  ];
  const bottomPoints = [
    { x: 5, y: 20 },
    { x: 10, y: 20 },
  ];
  while (state.phase === "deploy") {
    const team = state.activeTeam!;
    const index = state.operatives.filter((o) => o.team === team && o.deployed).length;
    const opId = rosters[team]!.operatives[index]!.id;
    const points = team === topTeam ? topPoints : bottomPoints;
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

// ---------------------------------------------------------------------------
// 注册表与定义完整性
// ---------------------------------------------------------------------------

describe("队伍注册表与定义校验（M9）", () => {
  it("内置 Legionaries 与 Angels of Death 定义自洽，注册表只接受已注册队伍", () => {
    expect(validateTeamDefinition(LEGIONARIES_TEAM)).toEqual([]);
    expect(validateTeamDefinition(ANGELS_OF_DEATH_TEAM)).toEqual([]);
    expect(validateTeamDefinition(SYNTHETIC_TEAM)).toEqual([]);
    // Stage 40（§45）：第二支官方队伍 Angels of Death 接入注册表
    expect(Object.keys(TEAM_REGISTRY)).toEqual(["legionaries", "angels_of_death"]);
    expect(getTeamDefinition("legionaries", TEAM_REGISTRY)).toBe(LEGIONARIES_TEAM);
    expect(getTeamDefinition("angels_of_death", TEAM_REGISTRY)).toBe(ANGELS_OF_DEATH_TEAM);
    expect(getTeamDefinition("synthetic_demo", TEAM_REGISTRY)).toBeNull();
    expect(getTeamDefinition("toString", TEAM_REGISTRY)).toBeNull();
    expect(Object.isFrozen(TEAM_REGISTRY)).toBe(true);
    expect(getTeamDefinition("synthetic_demo", SYNTHETIC_REGISTRY)).toBe(SYNTHETIC_TEAM);
  });

  it("validateTeamDefinition 拒绝漏引用/重名/编成不可行", () => {
    const brokenOption: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      datasheets: {
        ...SYNTHETIC_TEAM.datasheets,
        demo_trooper: {
          ...SYNTHETIC_TEAM.datasheets.demo_trooper!,
          allowedLoadouts: [["missing_option"]],
        },
      },
    };
    expect(validateTeamDefinition(brokenOption).join("\n")).toMatch(/不存在的装备选项 missing_option/);

    const brokenWeapon: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      weaponOptions: {
        ...SYNTHETIC_TEAM.weaponOptions,
        demo_rifle: { id: "demo_rifle", name: "Demo rifle", weaponIds: ["missing_weapon"] },
      },
    };
    expect(validateTeamDefinition(brokenWeapon).join("\n")).toMatch(/不存在的武器档案 missing_weapon/);

    const collidingAlias: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      datasheets: {
        ...SYNTHETIC_TEAM.datasheets,
        demo_trooper: {
          ...SYNTHETIC_TEAM.datasheets.demo_trooper!,
          aliases: ["Demo Leader"],
        },
      },
    };
    expect(validateTeamDefinition(collidingAlias).join("\n")).toMatch(/冲突/);

    const tooManyLeaders: TeamDefinition = { ...SYNTHETIC_TEAM, leaderCount: 2 };
    expect(validateTeamDefinition(tooManyLeaders).join("\n")).toMatch(/Leader/);

    const tooBig: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      killTeamSize: 3,
    };
    // 合成队伍只有一个可重复非 Leader，可编满 3 人（1 Leader + 2 Trooper），应通过；
    // 把 Trooper 也改成 unique 后则不可编满。
    expect(validateTeamDefinition(tooBig)).toEqual([]);
    const tooBigUnique: TeamDefinition = {
      ...tooBig,
      datasheets: {
        ...tooBig.datasheets,
        demo_trooper: { ...tooBig.datasheets.demo_trooper!, unique: true },
      },
    };
    expect(validateTeamDefinition(tooBigUnique).join("\n")).toMatch(/无法编满/);

    const badChoice: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      operativeChoice: { name: "Doctrine", choices: ["ASSAULT", "ASSAULT"] },
    };
    expect(validateTeamDefinition(badChoice).join("\n")).toMatch(/重复/);

    const badForbidden: TeamDefinition = {
      ...SYNTHETIC_TEAM,
      datasheets: {
        ...SYNTHETIC_TEAM.datasheets,
        demo_leader: {
          ...SYNTHETIC_TEAM.datasheets.demo_leader!,
          forbiddenChoices: ["KHORNE"],
        },
      },
    };
    expect(validateTeamDefinition(badForbidden).join("\n")).toMatch(/未知阵营选项 KHORNE/);

    expect(() => buildTeamRegistry([SYNTHETIC_TEAM, SYNTHETIC_TEAM])).toThrow(/队伍 id 重复/);
    expect(() => buildTeamRegistry([brokenOption])).toThrow(/队伍注册表不合法/);
  });

  it("合成队伍军表通过通用校验，且拒绝错误编成/未注册队伍/无选项队伍填 mark", () => {
    const alpha = syntheticAlpha();
    expect(validateRoster(alpha, SYNTHETIC_REGISTRY)).toEqual([]);
    expect(validateRoster(alpha, TEAM_REGISTRY).join("\n")).toMatch(/不支持的队伍 synthetic_demo/);

    const wrongCount: Roster<string> = {
      ...alpha,
      operatives: [...alpha.operatives, { id: "sa-extra", role: "demo_trooper", loadout: ["demo_rifle"] }],
    };
    expect(validateRoster(wrongCount, SYNTHETIC_REGISTRY).join("\n")).toMatch(/恰好 2/);

    const noLeader: Roster<string> = {
      ...alpha,
      operatives: [
        { id: "sa-t1", role: "demo_trooper", loadout: ["demo_rifle"] },
        { id: "sa-t2", role: "demo_trooper", loadout: ["demo_blade"] },
      ],
    };
    expect(validateRoster(noLeader, SYNTHETIC_REGISTRY).join("\n")).toMatch(/Leader/);

    const twoLeaders: Roster<string> = {
      ...alpha,
      operatives: [
        { id: "sa-lead", role: "demo_leader", loadout: ["demo_rifle", "demo_blade"] },
        { id: "sa-lead-2", role: "demo_leader", loadout: ["demo_rifle", "demo_blade"] },
      ],
    };
    expect(validateRoster(twoLeaders, SYNTHETIC_REGISTRY).join("\n")).toMatch(/Leader/);
    expect(validateRoster(twoLeaders, SYNTHETIC_REGISTRY).join("\n")).toMatch(/只能编入 1 名/);

    const badLoadout: Roster<string> = {
      ...alpha,
      operatives: [
        alpha.operatives[0]!,
        { id: "sa-trooper", role: "demo_trooper", loadout: ["demo_rifle", "demo_blade"] },
      ],
    };
    expect(validateRoster(badLoadout, SYNTHETIC_REGISTRY).join("\n")).toMatch(/装备组合/);

    const unknownRole: Roster<string> = {
      ...alpha,
      operatives: [
        alpha.operatives[0]!,
        { id: "sa-trooper", role: "demo_unknown", loadout: ["demo_rifle"] },
      ],
    };
    expect(validateRoster(unknownRole, SYNTHETIC_REGISTRY).join("\n")).toMatch(/未知/);

    const filledMark: Roster<string> = {
      ...alpha,
      operatives: alpha.operatives.map((o) => ({ ...o, mark: "KHORNE" })),
    };
    expect(validateRoster(filledMark, SYNTHETIC_REGISTRY).join("\n")).toMatch(/没有阵营选项/);
  });

  it("合成队伍军表转换成引擎 Operative：属性/武器副本/无 mark 关键词", () => {
    const alpha = syntheticAlpha();
    const ops = rosterToOperatives(alpha, "alpha", { teams: SYNTHETIC_REGISTRY });
    expect(ops.map((o) => o.id)).toEqual(["sa-lead", "sa-trooper"]);
    const lead = ops[0]!;
    expect(lead.moveIn).toBe(6);
    expect(lead.aplBase).toBe(3);
    expect(lead.save).toBe(4);
    expect(lead.woundsMax).toBe(10);
    expect(lead.keywords).toEqual(["DEMO", "LEADER"]);
    expect(lead.weapons.map((w) => w.id)).toEqual(["demo_rifle", "demo_blade"]);
    expect(lead.baseRadius).toBe(1);
    expect(lead.position).toEqual({ x: -100, y: -100 });

    // canonicalTeamLoadout 与旧入口：规范化顺序 + 未知队伍/未知角色拒绝
    expect(canonicalTeamLoadout(SYNTHETIC_TEAM, "demo_leader", ["demo_blade", "demo_rifle"])).toEqual([
      "demo_rifle",
      "demo_blade",
    ]);
    expect(canonicalTeamLoadout(SYNTHETIC_TEAM, "demo_leader", ["demo_rifle"])).toBeNull();
    expect(() =>
      teamOperativeToEngine(
        SYNTHETIC_TEAM,
        { id: "x", role: "demo_unknown", loadout: [] },
        "alpha",
      ),
    ).toThrow(RosterValidationError);

    // 武器是独立副本，不污染定义
    lead.weapons[0]!.rules.push({ type: "stun" });
    expect(SYNTHETIC_TEAM.weapons.demo_rifle!.rules).toEqual([]);
  });

  it("新增一支队伍无需改引擎：合成队伍可完成整局开放对战并逐步重放", () => {
    const played = playSyntheticGame("m9-synthetic-open-play");
    expect(played.state.phase).toBe("game_end");
    expect(played.state.tp).toBe(4);
    expect(played.state.operatives).toHaveLength(4);
    expect(played.state.result?.outcome).toBe("draw");
    expect(played.state.vp).toEqual({ alpha: 0, beta: 0 });

    const replayed = replayGame(played.start, played.replay, KT3_PARAMS);
    expect(replayed.steps).toHaveLength(played.replay.steps.length);
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));

    const session = createReplaySession(played.start, played.replay, KT3_PARAMS);
    session.runTo(session.total);
    expect(stateHash(session.state)).toBe(stateHash(played.state));
  });
});

// ---------------------------------------------------------------------------
// 旧回放回归（冻结 fixture）
// ---------------------------------------------------------------------------

interface LegacyReplayFixture {
  description: string;
  seed: string;
  edition: string;
  finalStateHash: string;
  finalPhase: string;
  finalTp: number;
  commits: number;
  rngDrawn: number;
  log: ReplayLog;
}

describe("旧回放不破：冻结的 Stage 11–15 Legionaries 完整回放", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("./fixtures/legacy-open-play-replay.json", import.meta.url), "utf8"),
  ) as LegacyReplayFixture;

  it("数据层重构后旧日志仍逐步通过校验并得到同一终局哈希", () => {
    expect(fixture.edition).toBe(KT3_PARAMS.edition);
    const initial = createOpenPlayGame({
      seed: fixture.seed,
      alpha: alphaRoster(),
      beta: betaRoster(),
      // 冻结回放录制于「全员 1" 半径占位基座」的历史几何（Stage 48 §53 之前）：
      // 显式固定 1" 以保持旧回放的初始状态、合法性与终局哈希不变。
      baseRadiusIn: 1,
      // Stage 68 §75：冻结回放为历史口径，显式关闭 LEGIONARIES 数据卡专属能力（不写键）。
      legionaryAbilities: false,
    });
    const log = parse(JSON.stringify(fixture.log), KT3_PARAMS.edition);
    const first = replayGame(initial, log, KT3_PARAMS);
    expect(first.steps).toHaveLength(fixture.commits);
    expect(first.state.phase).toBe(fixture.finalPhase);
    expect(first.state.tp).toBe(fixture.finalTp);
    expect(first.state.rng.drawn).toBe(fixture.rngDrawn);
    expect(stateHash(first.state)).toBe(fixture.finalStateHash);

    // 重放两次哈希逐点一致（N2 确定性）
    const second = replayGame(initial, parse(JSON.stringify(fixture.log), KT3_PARAMS.edition), KT3_PARAMS);
    expect(second.hashes).toEqual(first.hashes);

    // 单步回放同样到同一终局
    const session = createReplaySession(initial, log, KT3_PARAMS);
    session.runTo(session.total);
    expect(session.total).toBe(fixture.commits);
    expect(stateHash(session.state)).toBe(fixture.finalStateHash);
  });
});
