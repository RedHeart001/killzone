import { describe, expect, it } from "vitest";
import {
  HIVESTORM_GREAT_GUN_FIRES_ID,
  HIVESTORM_GREAT_GUN_FIRES_RULES,
  HIVESTORM_GREAT_GUN_FIRES_SOURCE,
} from "../src/data/missions/hivestorm";
import {
  MISSION_REGISTRY,
  buildMissionRegistry,
  getMissionDefinition,
  missionRulesToRuntime,
  validateMissionDefinition,
  type MissionDefinition,
  type MissionRulesDef,
} from "../src/data/mission";
import { createMissionGame } from "../src/data/missionGame";
import { createOpenPlayGame } from "../src/data/openPlay";
import { dropZonePolygon } from "../src/engine/dropZone";
import {
  chooseInitiative,
  dash,
  deploy,
  effectiveMoveIn,
  endActivation,
  initiateTransmission,
  missionMoveDeltaIn,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  startDeployment,
} from "../src/engine/actions";
import { auditState, auditVpLedger } from "../src/engine/audit";
import { hashJson, stateHash } from "../src/engine/canonical";
import { commit, settleTurningPointVp } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { d6At } from "../src/engine/rng";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, ObjectiveState, ReplayLog } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

// ---------------------------------------------------------------------------
// Stage 28：官方任务规则数据（Hivestorm「The Great Gun Fires」）与数据驱动 VP 结算（§32）
//
// 官方 PDF（2 页）只有规则正文，没有任务地图 / objective marker 坐标 / 部署区多边形，
// 所以这里用合成任务夹具承载官方规则数据；生产 MISSION_REGISTRY 仍为空，不编造坐标。
// ---------------------------------------------------------------------------

const ZONE_A = [
  { x: 10, y: 9 },
  { x: 14, y: 9 },
  { x: 14, y: 13 },
  { x: 10, y: 13 },
];
const ZONE_B = [
  { x: 2, y: 9 },
  { x: 6, y: 9 },
  { x: 6, y: 13 },
  { x: 2, y: 13 },
];

const BASE_MISSION: MissionDefinition = {
  id: "synthetic_hivestorm_rules_fixture",
  name: "Synthetic Hivestorm Rules Fixture",
  source: "synthetic（仅测试夹具，非官方地图坐标）",
  dropZones: [
    { slot: "alpha", polygon: dropZonePolygon("top", KT3_PARAMS) },
    { slot: "beta", polygon: dropZonePolygon("bottom", KT3_PARAMS) },
  ],
  objectives: [
    { id: "o1", kind: "primary", zone: ZONE_A },
    { id: "o2", kind: "primary", zone: ZONE_B },
    { id: "o3", kind: "secondary", zone: ZONE_A },
  ],
  terrain: [],
};

const MISSION_WITH_RULES: MissionDefinition = {
  ...BASE_MISSION,
  rules: HIVESTORM_GREAT_GUN_FIRES_RULES,
};

function rulesErrors(rules: unknown): string {
  return validateMissionDefinition({ ...BASE_MISSION, rules: rules as MissionRulesDef }).join("\n");
}

function newRulesState(seed = "hivestorm-vp-rules"): GameState {
  return createMissionGame({
    seed,
    alpha: alphaRoster(),
    beta: betaRoster(),
    mission: MISSION_WITH_RULES,
  });
}

function setObjective(
  state: GameState,
  id: string,
  controller: ObjectiveState["controller"],
  transmitting: boolean,
): void {
  const objective = state.objectives.find((o) => o.id === id);
  if (!objective) throw new Error(`缺少 objective ${id}`);
  objective.controller = controller;
  if (transmitting) objective.transmitting = true;
  else delete objective.transmitting;
}

function settled(tp: number, configure: (state: GameState) => void): GameState {
  const state = newRulesState();
  state.tp = tp;
  configure(state);
  settleTurningPointVp(state);
  return state;
}

const DEPLOY_POINTS: Record<string, { x: number; y: number }[]> = {
  alpha: [3, 7.5, 12, 16.5, 21, 25.5].map((x) => ({ x, y: 2 })),
  beta: [3, 7.5, 12, 16.5, 21, 25.5].map((x) => ({ x, y: 20 })),
};

interface Tp2Play {
  initial: GameState;
  final: GameState;
  /** 从开局到 TP2 开始（含 TP1 全部步骤），与 initial.rng.drawn 对账。 */
  prefixReplay: ReplayLog;
  /** 从开局到 TP2 结束（含 TP2 步骤），与 final.rng.drawn 对账。 */
  fullReplay: ReplayLog;
  /** 仅 TP2 步骤：从 initial（已写入 objectives 状态）重放可复现终态。 */
  tp2Replay: ReplayLog;
}

/**
 * 用真实 Action 把一局带 Hivestorm 规则的任务打到 TP2 结束：
 * TP2 中由部署在 (12,2) 的 alpha 干员 Reposition 6″ + Dash 3″ 进入 ZONE_A，
 * 触发 objective 控制刷新后真实的 `initiate_transmission` 动作让 o1 进入 transmitting，
 * 再正常走完 TP2 的 Strategy 与 Firefight，触发 endTurningPoint → controlledTps → settleTurningPointVp。
 */
function collectTp2Play(): Tp2Play {
  let state = newRulesState("hivestorm-integration");
  const seed = state.rng.seed;
  const fullReplay = createReplay(seed, KT3_PARAMS.edition);
  let recording: ReplayLog | null = null;
  const run = (action: Action): void => {
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(`集成对局动作 ${action.id} 应合法：${result.reason} / ${result.detail}`);
    }
    state = result.state;
    appendStep(fullReplay, result.step);
    if (recording) appendStep(recording, result.step);
  };
  const transmitterId = alphaRoster().operatives[2]!.id; // 部署到 (12,2)
  const stepOnce = (): void => {
    if (state.phase !== "turning_point") throw new Error(`应处于 turning_point，实际 ${state.phase}`);
    if (state.subPhase === "strategy") {
      if (state.strategyStep === "roll") run(rollInitiative());
      else if (state.strategyStep === "decide") {
        const decider = state.initiativeDecider!;
        run(chooseInitiative(decider, decider, KT3_PARAMS));
      } else if (state.strategyStep === "gambits") run(passGambit(state.activeTeam!));
      else throw new Error(`未知 strategyStep：${String(state.strategyStep)}`);
    } else {
      const team = state.activeTeam!;
      const ready = state.operatives.find(
        (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
      );
      if (!ready) throw new Error(`${team} 没有 ready 干员却仍在 Firefight`);
      if (!ready.activationStarted) run(setOrder(ready.id, "conceal"));
      if (state.tp === 2 && ready.id === transmitterId) {
        // (12,2) → (12,8) 恰好 6″（Reposition），再 Dash 3″ 到 (12,11) 进入 ZONE_A；
        // 刷新后 alpha 控制 o1/o3，随后用 1AP 执行 INITIATE TRANSMISSION（APL 3）。
        run(reposition(ready.id, { x: 12, y: 8 }, KT3_PARAMS));
        run(dash(ready.id, { x: 12, y: 11 }, KT3_PARAMS));
        run(initiateTransmission(ready.id, "o1", KT3_PARAMS));
      }
      run(endActivation(ready.id));
    }
  };

  run(startDeployment());
  const idsByTeam: Record<string, string[]> = {
    alpha: alphaRoster().operatives.map((o) => o.id),
    beta: betaRoster().operatives.map((o) => o.id),
  };
  while (state.phase === "deploy") {
    const team = state.activeTeam!;
    const index = state.operatives.filter((o) => o.team === team && o.deployed).length;
    run(deploy(idsByTeam[team]![index]!, DEPLOY_POINTS[team]![index]!));
  }
  while (state.phase === "turning_point" && state.tp === 1) stepOnce();

  const initial = structuredClone(state);
  const prefixReplay = structuredClone(fullReplay) as ReplayLog;
  const tp2Replay = createReplay(seed, KT3_PARAMS.edition);
  recording = tp2Replay;
  while (state.phase === "turning_point" && state.tp === 2) stepOnce();
  return { initial, final: state, prefixReplay, fullReplay, tp2Replay };
}

describe("Hivestorm『The Great Gun Fires』官方任务规则数据（Stage 28）", () => {
  it("规则数据逐条来自官方 PDF p.2，可校验/注册；生产注册表仍为空（不编造坐标）", () => {
    expect(validateMissionDefinition(MISSION_WITH_RULES)).toEqual([]);
    expect(Object.keys(MISSION_REGISTRY)).toEqual([]);
    expect(getMissionDefinition(HIVESTORM_GREAT_GUN_FIRES_ID, MISSION_REGISTRY)).toBeNull();
    expect(Object.isFrozen(buildMissionRegistry([MISSION_WITH_RULES]))).toBe(true);

    const rules = HIVESTORM_GREAT_GUN_FIRES_RULES;
    expect(rules.source).toBe(HIVESTORM_GREAT_GUN_FIRES_SOURCE);
    expect(rules.source).toMatch(/\[HG\] p\.2/);
    expect(rules.note).toMatch(/Team Core Book/);
    expect(rules.note).toMatch(/Transmission crit op/);
    expect(rules.note).toMatch(/game sequence/);

    expect(rules.vpFromTp).toBe(2);
    expect(rules.battleEndsAfterTp).toBe(4);
    expect(rules.vpRules.map((r) => [r.id, r.condition.kind, r.vp])).toEqual([
      ["any_transmitting_objective", "controls_any_transmitting", 1],
      ["more_transmitting_objectives_than_enemy", "controls_more_transmitting_than_enemy", 1],
    ]);
    expect(rules.vpRules.every((r) => r.source.includes("[HG] p.2"))).toBe(true);

    expect(rules.missionActions).toHaveLength(1);
    expect(rules.missionActions![0]).toMatchObject({
      id: "initiate_transmission",
      name: "INITIATE TRANSMISSION",
      ap: 1,
      forbiddenTurningPoints: [1],
      forbiddenInEnemyControlRange: true,
      effect: "objective_transmitting_until_next_tp",
    });
    expect(rules.missionActions![0]!.source).toContain("[HG] p.2");

    expect(rules.setupRules).toEqual([
      expect.objectContaining({
        kind: "random_massif_ballistus_edge",
        when: "set_up_the_battle",
        pool: "neutral_killzone_edge",
      }),
    ]);

    const tpRules = rules.turningPointRules ?? [];
    const findRule = (tp: number, kind: string) => tpRules.find((r) => r.tp === tp && r.kind === kind);
    expect(findRule(1, "move_stat_modifier")).toMatchObject({ deltaIn: 1, duration: "until_end_of_tp" });
    expect(findRule(1, "support_distance_modifier")).toMatchObject({
      deltaIn: 3,
      nonCumulativeWith: ["comms_device"],
    });
    expect(findRule(2, "no_extra_rule")).toBeDefined();
    expect(findRule(3, "ready_step_damage")).toMatchObject({
      dice: "D3+1",
      condition: "no_intervening_heavy_terrain_to_massif_ballistus_edge",
    });
    expect(findRule(3, "shockwave_token")).toMatchObject({
      condition: "no_intervening_light_or_heavy_terrain_to_massif_ballistus_edge",
      blocksActivationUntilFriendlyWithoutTokenExpended: true,
      removedWhenOperativeWithTokenExpended: true,
    });
    expect(findRule(4, "move_stat_modifier")).toMatchObject({ deltaIn: -2, duration: "until_end_of_tp" });
    expect(findRule(4, "dash_stumble")).toMatchObject({ dice: "D6", onRoll: 1, maxMoveIn: 1 });
    expect(tpRules.every((rule) => rule.source.includes("[HG] p.2"))).toBe(true);
  });

  it("validateMissionDefinition 拒绝畸形 rules（缺 source / 非法条件 / vp=0 / 重复 id 等）", () => {
    const rules = HIVESTORM_GREAT_GUN_FIRES_RULES;
    const firstVp = rules.vpRules[0]!;
    const firstAction = rules.missionActions![0]!;
    const firstTp = rules.turningPointRules![0]!;
    const firstSetup = rules.setupRules![0]!;

    expect(rulesErrors("bad")).toMatch(/rules 应为对象/);
    expect(rulesErrors({ ...rules, source: " " })).toMatch(/缺少 source/);
    expect(rulesErrors({ ...rules, vpFromTp: 0 })).toMatch(/vpFromTp 应为正整数/);
    expect(rulesErrors({ ...rules, battleEndsAfterTp: 0 })).toMatch(/battleEndsAfterTp 应为正整数/);
    expect(rulesErrors({ ...rules, vpRules: [firstVp, firstVp] })).toMatch(/id 重复/);
    expect(rulesErrors({ ...rules, vpRules: [{ ...firstVp, vp: 0 }] })).toMatch(/vp 应为正整数/);
    expect(rulesErrors({ ...rules, vpRules: [{ ...firstVp, condition: { kind: "bogus" } }] })).toMatch(
      /condition\.kind 非法/,
    );
    expect(rulesErrors({ ...rules, vpRules: [{ ...firstVp, source: "" }] })).toMatch(/缺少 source/);
    expect(rulesErrors({ ...rules, missionActions: [{ ...firstAction, ap: -1 }] })).toMatch(
      /ap 应为非负整数/,
    );
    expect(rulesErrors({ ...rules, missionActions: [{ ...firstAction, effect: "bogus" }] })).toMatch(
      /effect 非法/,
    );
    expect(rulesErrors({ ...rules, missionActions: [{ ...firstAction, forbiddenTurningPoints: [0] }] })).toMatch(
      /forbiddenTurningPoints\[0\] 应为正整数/,
    );
    expect(rulesErrors({ ...rules, turningPointRules: [{ ...firstTp, kind: "bogus" }] })).toMatch(
      /kind 非法/,
    );
    expect(
      rulesErrors({
        ...rules,
        turningPointRules: [
          { tp: 1, kind: "move_stat_modifier", deltaIn: 1, duration: "other", source: "x" },
        ],
      }),
    ).toMatch(/duration 非法/);
    expect(rulesErrors({ ...rules, setupRules: [{ ...firstSetup, pool: "any_edge" }] })).toMatch(
      /pool 非法/,
    );

    expect(() => buildMissionRegistry([MISSION_WITH_RULES, MISSION_WITH_RULES])).toThrow(/任务 id 重复/);
    expect(() =>
      buildMissionRegistry([
        { ...BASE_MISSION, id: "bad_rules", rules: { ...rules, vpRules: [{ ...firstVp, vp: 0 }] } },
      ]),
    ).toThrow(/任务注册表不合法/);
  });
});

describe("任务运行时规则接线（Stage 28）", () => {
  it("createMissionGame 只写入运行时子集；无 rules 任务与开放对战不写 missionRules 键", () => {
    const withRules = newRulesState();
    expect(withRules.mode).toBe("mission");
    expect(withRules.missionRules).toEqual({
      vpFromTp: 2,
      vpRules: [
        { id: "any_transmitting_objective", condition: "controls_any_transmitting", vp: 1 },
        { id: "more_transmitting_objectives_than_enemy", condition: "controls_more_transmitting_than_enemy", vp: 1 },
      ],
      moveStatModifiers: [
        { tp: 1, deltaIn: 1 },
        { tp: 4, deltaIn: -2 },
      ],
      dashStumble: [{ tp: 4, onRoll: 1, maxMoveIn: 1 }],
      randomMassifBallistusEdge: true,
      readyStepEffects: [{ tp: 3, heavyDamageDice: "D3+1", shockwaveToken: true }],
      missionActions: [
        {
          id: "initiate_transmission",
          ap: 1,
          forbiddenTurningPoints: [1],
          forbiddenInEnemyControlRange: true,
          effect: "objective_transmitting_until_next_tp",
        },
      ],
    });
    // 运行时只保留结算字段，不把整份官方元数据塞进状态
    expect(withRules.missionRules).not.toHaveProperty("vpRules.0.source");
    expect(withRules.missionRules).not.toHaveProperty("missionActions.0.source");
    expect(withRules.missionRules).not.toHaveProperty("missionActions.0.name");
    expect(Object.keys(withRules.missionRules!).sort()).toEqual([
      "dashStumble",
      "missionActions",
      "moveStatModifiers",
      "randomMassifBallistusEdge",
      "readyStepEffects",
      "vpFromTp",
      "vpRules",
    ]);
    expect(withRules.missionRules).toEqual(missionRulesToRuntime(HIVESTORM_GREAT_GUN_FIRES_RULES));

    const withoutRules = createMissionGame({
      seed: "hivestorm-no-rules",
      alpha: alphaRoster(),
      beta: betaRoster(),
      mission: BASE_MISSION,
    });
    expect(Object.prototype.hasOwnProperty.call(withoutRules, "missionRules")).toBe(false);

    const openPlay = createOpenPlayGame({
      seed: "hivestorm-open-play",
      alpha: alphaRoster(),
      beta: betaRoster(),
    });
    expect(Object.prototype.hasOwnProperty.call(openPlay, "missionRules")).toBe(false);
    expect(openPlay.mode).toBe("open_play");
  });

  it("Facing the Firing：startDeployment 随机确定中立 killzone edge（left/right），无 rules 不写该字段", () => {
    const withRules = newRulesState("hivestorm-facing-firing");
    const started = commit(withRules, startDeployment(), ctx);
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error("unreachable");
    expect(["left", "right"]).toContain(started.state.massifBallistusEdge);
    expect(started.step.rngDraws).toBe(started.state.rng.drawn);
    // 同种子确定性（N2）：两次开局结果逐键一致
    const again = commit(withRules, startDeployment(), ctx);
    expect(again.ok).toBe(true);
    if (!again.ok) throw new Error("unreachable");
    expect(again.state.massifBallistusEdge).toBe(started.state.massifBallistusEdge);
    expect(stateHash(again.state)).toBe(stateHash(started.state));

    const withoutRules = createMissionGame({
      seed: "hivestorm-facing-firing-no-rules",
      alpha: alphaRoster(),
      beta: betaRoster(),
      mission: BASE_MISSION,
    });
    const noRulesStarted = commit(withoutRules, startDeployment(), ctx);
    expect(noRulesStarted.ok).toBe(true);
    if (!noRulesStarted.ok) throw new Error("unreachable");
    expect(Object.prototype.hasOwnProperty.call(noRulesStarted.state, "massifBallistusEdge")).toBe(false);

    const openPlay = createOpenPlayGame({
      seed: "hivestorm-facing-firing-open",
      alpha: alphaRoster(),
      beta: betaRoster(),
    });
    const openStarted = commit(openPlay, startDeployment(), ctx);
    expect(openStarted.ok).toBe(true);
    if (!openStarted.ok) throw new Error("unreachable");
    expect(Object.prototype.hasOwnProperty.call(openStarted.state, "massifBallistusEdge")).toBe(false);
  });
});

describe("Hivestorm VP 结算：transmitting objective 两条条件（Stage 28）", () => {
  it("TP1 不结算；TP2 起按『控制任意 transmitting』与『控制数多于敌方』各 1VP，可叠加", () => {
    // TP1：即使已有 transmitting/controller，也不结算（"after the first"）
    const tp1 = settled(1, (s) => setObjective(s, "o1", "alpha", true));
    expect(tp1.vp).toEqual({ alpha: 0, beta: 0 });
    expect(tp1.vpLedger).toEqual([]);

    // TP2：alpha 控制 1 个 transmitting、敌方 0 个 ⇒ 两条条件都满足 = 2VP
    const anyOne = settled(2, (s) => setObjective(s, "o1", "alpha", true));
    expect(anyOne.vp).toEqual({ alpha: 2, beta: 0 });
    expect(anyOne.vpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
    ]);

    // 双方各控制 1 个 transmitting ⇒ 各得 1VP（都不满足“多于敌方”）
    const tied = settled(2, (s) => {
      setObjective(s, "o1", "alpha", true);
      setObjective(s, "o2", "beta", true);
    });
    expect(tied.vp).toEqual({ alpha: 1, beta: 1 });
    expect(tied.vpLedger.map((e) => [e.team, e.delta])).toEqual([
      ["alpha", 1],
      ["beta", 1],
    ]);

    // alpha 控制 2 个 transmitting、beta 控制 1 个 ⇒ alpha 2VP（任意 + 多于），beta 1VP
    const more = settled(2, (s) => {
      setObjective(s, "o1", "alpha", true);
      setObjective(s, "o2", "beta", true);
      setObjective(s, "o3", "alpha", true);
    });
    expect(more.vp).toEqual({ alpha: 2, beta: 1 });
    expect(more.vpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "beta", delta: 1, reason: "mission_objective" },
    ]);
    const vpAudit = auditVpLedger(more);
    expect(vpAudit.ok).toBe(true);
    expect(vpAudit.byTp.find((row) => row.tp === 2)).toMatchObject({ delta: { alpha: 2, beta: 1 } });

    // 非 transmitting / 无 controller 的 objective 不计
    const ignored = settled(2, (s) => {
      setObjective(s, "o1", "alpha", false);
      setObjective(s, "o2", null, true);
      setObjective(s, "o3", "alpha", false);
    });
    expect(ignored.vp).toEqual({ alpha: 0, beta: 0 });
    expect(ignored.vpLedger).toEqual([]);

    // 不带 missionRules 的旧任务：仍不结算（保持 Stage 20 口径）
    const legacy = createMissionGame({
      seed: "hivestorm-legacy-mission",
      alpha: alphaRoster(),
      beta: betaRoster(),
      mission: BASE_MISSION,
    });
    legacy.tp = 2;
    setObjective(legacy, "o1", "alpha", true);
    settleTurningPointVp(legacy);
    expect(legacy.vp).toEqual({ alpha: 0, beta: 0 });
    expect(legacy.vpLedger).toEqual([]);
  });

  it("经真实 TP2 流程结算：回放可复现、快照往返保留 missionRules/transmitting、进入 TP3 清除 transmitting", () => {
    const play = collectTp2Play();
    expect(play.initial.tp).toBe(2);
    expect(["left", "right"]).toContain(play.initial.massifBallistusEdge);
    // TP2 开始尚未执行任何动作：o1 尚未 transmitting（由真实动作在 TP2 中写入）
    expect(play.initial.objectives.find((o) => o.id === "o1")!.transmitting).not.toBe(true);
    expect(play.initial.objectives.find((o) => o.id === "o1")!.controller).toBeNull();
    expect(play.fullReplay.steps.some((s) => s.actionKind === "initiate_transmission")).toBe(true);

    const final = play.final;
    expect(final.tp).toBe(3);
    expect(final.vp).toEqual({ alpha: 2, beta: 0 });
    expect(final.vpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
    ]);
    // 进入 TP3 时 transmitting 到期清除（"until the start of the next turning point"）
    const o1Final = final.objectives.find((o) => o.id === "o1")!;
    expect(o1Final.transmitting).toBe(false);
    expect(o1Final.controller).toBe("alpha");
    expect(o1Final.controlledTps).toEqual({ alpha: 1 });
    expect(final.missionRules).toEqual(play.initial.missionRules);
    expect(auditState(final).ok).toBe(true);

    const replayed = replayGame(play.initial, play.tp2Replay, KT3_PARAMS);
    expect(replayed.state.vp).toEqual({ alpha: 2, beta: 0 });
    expect(stateHash(replayed.state)).toBe(stateHash(final));
    const replayedAgain = replayGame(play.initial, play.tp2Replay, KT3_PARAMS);
    expect(replayedAgain.hashes).toEqual(replayed.hashes);

    // 快照往返：TP2 开始（transmitting=true）与 TP2 结算后（transmitting=false + VP 流水）都一致
    for (const [state, log] of [
      [play.initial, play.prefixReplay],
      [final, play.fullReplay],
    ] as const) {
      const raw = exportSnapshot(state, log, KT3_PARAMS);
      const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
      expect(restored.stateHash).toBe(stateHash(state));
      expect(restored.state).toEqual(state);
      expect(restored.state.missionRules).toEqual(state.missionRules);
      expect(restored.state.objectives.find((o) => o.id === "o1")!.transmitting).toBe(
        state.objectives.find((o) => o.id === "o1")!.transmitting,
      );
    }
  });

  it("快照拒绝畸形 missionRules 与 open_play 携带 missionRules", () => {
    const initial = newRulesState("hivestorm-snapshot-validate");
    setObjective(initial, "o1", "alpha", true);
    const log = createReplay(initial.rng.seed, KT3_PARAMS.edition);
    const raw = exportSnapshot(initial, log, KT3_PARAMS);

    type JsonEnvelope = Record<string, any>;
    const badVp = JSON.parse(raw) as JsonEnvelope;
    badVp.state.missionRules.vpRules[0].vp = 0;
    badVp.stateHash = hashJson(badVp.state);
    expect(() => importSnapshot(JSON.stringify(badVp), KT3_PARAMS.edition)).toThrow(/missionRules\.vpRules\[0\]\.vp/);

    const badCondition = JSON.parse(raw) as JsonEnvelope;
    badCondition.state.missionRules.vpRules[0].condition = "controls_everything";
    badCondition.stateHash = hashJson(badCondition.state);
    expect(() => importSnapshot(JSON.stringify(badCondition), KT3_PARAMS.edition)).toThrow(
      /missionRules\.vpRules\[0\]\.condition/,
    );

    const badMode = JSON.parse(raw) as JsonEnvelope;
    badMode.state.mode = "open_play";
    badMode.stateHash = hashJson(badMode.state);
    expect(() => importSnapshot(JSON.stringify(badMode), KT3_PARAMS.edition)).toThrow(
      /missionRules 只允许出现在 mission 模式/,
    );

    const badTransmitting = JSON.parse(raw) as JsonEnvelope;
    badTransmitting.state.objectives[0].transmitting = "yes";
    badTransmitting.stateHash = hashJson(badTransmitting.state);
    expect(() => importSnapshot(JSON.stringify(badTransmitting), KT3_PARAMS.edition)).toThrow(
      /objectives\[0\]\.transmitting/,
    );

    const badMoveModifier = JSON.parse(raw) as JsonEnvelope;
    badMoveModifier.state.missionRules.moveStatModifiers[0].deltaIn = "plus one";
    badMoveModifier.stateHash = hashJson(badMoveModifier.state);
    expect(() => importSnapshot(JSON.stringify(badMoveModifier), KT3_PARAMS.edition)).toThrow(
      /moveStatModifiers\[0\]\.deltaIn/,
    );

    const badDashStumble = JSON.parse(raw) as JsonEnvelope;
    badDashStumble.state.missionRules.dashStumble[0].onRoll = 7;
    badDashStumble.stateHash = hashJson(badDashStumble.state);
    expect(() => importSnapshot(JSON.stringify(badDashStumble), KT3_PARAMS.edition)).toThrow(
      /dashStumble\[0\]\.onRoll/,
    );

    const badRandomEdgeFlag = JSON.parse(raw) as JsonEnvelope;
    badRandomEdgeFlag.state.missionRules.randomMassifBallistusEdge = "yes";
    badRandomEdgeFlag.stateHash = hashJson(badRandomEdgeFlag.state);
    expect(() => importSnapshot(JSON.stringify(badRandomEdgeFlag), KT3_PARAMS.edition)).toThrow(
      /randomMassifBallistusEdge/,
    );

    const badMassifEdge = JSON.parse(raw) as JsonEnvelope;
    badMassifEdge.state.massifBallistusEdge = "diagonal";
    badMassifEdge.stateHash = hashJson(badMassifEdge.state);
    expect(() => importSnapshot(JSON.stringify(badMassifEdge), KT3_PARAMS.edition)).toThrow(
      /massifBallistusEdge/,
    );

    const badReadyEffect = JSON.parse(raw) as JsonEnvelope;
    badReadyEffect.state.missionRules.readyStepEffects[0].heavyDamageDice = "D6";
    badReadyEffect.stateHash = hashJson(badReadyEffect.state);
    expect(() => importSnapshot(JSON.stringify(badReadyEffect), KT3_PARAMS.edition)).toThrow(
      /readyStepEffects\[0\]\.heavyDamageDice/,
    );

    const badActionDup = JSON.parse(raw) as JsonEnvelope;
    badActionDup.state.missionRules.missionActions.push(
      structuredClone(badActionDup.state.missionRules.missionActions[0]),
    );
    badActionDup.stateHash = hashJson(badActionDup.state);
    expect(() => importSnapshot(JSON.stringify(badActionDup), KT3_PARAMS.edition)).toThrow(
      /missionActions\[1\].*id 重复/,
    );

    const badActionId = JSON.parse(raw) as JsonEnvelope;
    badActionId.state.missionRules.missionActions[0].id = " ";
    badActionId.stateHash = hashJson(badActionId.state);
    expect(() => importSnapshot(JSON.stringify(badActionId), KT3_PARAMS.edition)).toThrow(
      /missionActions\[0\]\.id/,
    );

    const badActionAp = JSON.parse(raw) as JsonEnvelope;
    badActionAp.state.missionRules.missionActions[0].ap = -1;
    badActionAp.stateHash = hashJson(badActionAp.state);
    expect(() => importSnapshot(JSON.stringify(badActionAp), KT3_PARAMS.edition)).toThrow(
      /missionActions\[0\]\.ap/,
    );

    const badActionForbiddenTp = JSON.parse(raw) as JsonEnvelope;
    badActionForbiddenTp.state.missionRules.missionActions[0].forbiddenTurningPoints = [0];
    badActionForbiddenTp.stateHash = hashJson(badActionForbiddenTp.state);
    expect(() => importSnapshot(JSON.stringify(badActionForbiddenTp), KT3_PARAMS.edition)).toThrow(
      /missionActions\[0\]\.forbiddenTurningPoints\[0\]/,
    );

    const badActionEnemyRange = JSON.parse(raw) as JsonEnvelope;
    badActionEnemyRange.state.missionRules.missionActions[0].forbiddenInEnemyControlRange = "yes";
    badActionEnemyRange.stateHash = hashJson(badActionEnemyRange.state);
    expect(() => importSnapshot(JSON.stringify(badActionEnemyRange), KT3_PARAMS.edition)).toThrow(
      /missionActions\[0\]\.forbiddenInEnemyControlRange/,
    );

    const badActionEffect = JSON.parse(raw) as JsonEnvelope;
    badActionEffect.state.missionRules.missionActions[0].effect = "bogus";
    badActionEffect.stateHash = hashJson(badActionEffect.state);
    expect(() => importSnapshot(JSON.stringify(badActionEffect), KT3_PARAMS.edition)).toThrow(
      /missionActions\[0\]\.effect/,
    );
  });
});

describe("Hivestorm 每 TP 规则：Move 属性修正（Stage 29）", () => {
  function moveState(tp: number, withRules = true): GameState {
    const base = makeDeployedState();
    if (!withRules) {
      const { missionRules: _ignored, ...rest } = base;
      return { ...rest, tp };
    }
    return {
      ...base,
      tp,
      missionRules: missionRulesToRuntime(HIVESTORM_GREAT_GUN_FIRES_RULES),
    };
  }

  it("TP1 Move +1″ / TP4 Move −2″ 进入有效 Move 与移动合法性；其它 TP 与无 rules 保持基础值", () => {
    const tp1 = moveState(1);
    const a1 = tp1.operatives.find((o) => o.id === "a1")!;
    expect(missionMoveDeltaIn(tp1)).toBe(1);
    expect(effectiveMoveIn(a1, KT3_PARAMS, tp1)).toBe(7);
    // TP1：7" 合法、7.01" 非法
    expect(commit(tp1, reposition("a1", { x: 4, y: 9 }, KT3_PARAMS), ctx).ok).toBe(true);
    const tooFarTp1 = commit(tp1, reposition("a1", { x: 4, y: 9.01 }, KT3_PARAMS), ctx);
    expect(tooFarTp1.ok).toBe(false);
    if (!tooFarTp1.ok) expect(tooFarTp1.reason).toBe("illegal");

    // TP4：Move 6 − 2 = 4
    const tp4 = moveState(4);
    expect(missionMoveDeltaIn(tp4)).toBe(-2);
    expect(effectiveMoveIn(a1, KT3_PARAMS, tp4)).toBe(4);
    expect(commit(tp4, reposition("a1", { x: 4, y: 6 }, KT3_PARAMS), ctx).ok).toBe(true);
    expect(commit(tp4, reposition("a1", { x: 4, y: 6.01 }, KT3_PARAMS), ctx).ok).toBe(false);

    // TP2/TP3 无 Move 修正，基础 Move = 6
    for (const tp of [2, 3]) {
      const state = moveState(tp);
      expect(missionMoveDeltaIn(state)).toBe(0);
      expect(effectiveMoveIn(a1, KT3_PARAMS, state)).toBe(6);
      expect(commit(state, reposition("a1", { x: 4, y: 8 }, KT3_PARAMS), ctx).ok).toBe(true);
      expect(commit(state, reposition("a1", { x: 4, y: 8.01 }, KT3_PARAMS), ctx).ok).toBe(false);
    }

    // 无 missionRules 的旧任务/开放对局不受影响
    const noRules = moveState(1, false);
    expect(missionMoveDeltaIn(noRules)).toBe(0);
    expect(effectiveMoveIn(a1, KT3_PARAMS, noRules)).toBe(6);
    expect(commit(noRules, reposition("a1", { x: 4, y: 8 }, KT3_PARAMS), ctx).ok).toBe(true);
    expect(commit(noRules, reposition("a1", { x: 4, y: 8.01 }, KT3_PARAMS), ctx).ok).toBe(false);
    expect(missionMoveDeltaIn({ ...tp1, mode: "open_play" })).toBe(0);
    expect(missionMoveDeltaIn(undefined)).toBe(0);

    // 与 Injured 叠加：TP1 6 + 1 − 2 = 5；TP4 6 − 2 − 2 = 2；下限 0
    const injured = { ...a1, woundsCurrent: 5 };
    expect(effectiveMoveIn(injured, KT3_PARAMS, tp1)).toBe(5);
    expect(effectiveMoveIn(injured, KT3_PARAMS, tp4)).toBe(2);
    const fragile = { ...a1, moveIn: 1, woundsCurrent: 5 };
    expect(effectiveMoveIn(fragile, KT3_PARAMS, tp4)).toBe(0);
  });
});

describe("Hivestorm TP4 Aftershock：Dash 掷骰失误（Stage 30）", () => {
  function seedRolling(target: number, offset = 0): string {
    for (let i = 0; i < 5000; i++) {
      const seed = `hivestorm-dash-${target}-${offset}-${i}`;
      if (d6At(seed, offset) === target) return seed;
    }
    throw new Error(`找不到首掷为 ${target} 的种子`);
  }

  function dashState(seed: string, tp = 4, withRules = true): GameState {
    const base = makeDeployedState();
    const withSeed = { ...base, tp, rng: { seed, drawn: 0 } };
    if (!withRules) {
      const { missionRules: _ignored, ...rest } = withSeed;
      return rest;
    }
    return { ...withSeed, missionRules: missionRulesToRuntime(HIVESTORM_GREAT_GUN_FIRES_RULES) };
  }

  it("掷出 1 时 Dash 只能走 1″（保留 rngDraws=1）；非 1 走满声明终点；TP2/无规则不掷骰", () => {
    const stumbleSeed = seedRolling(1);
    const normalSeed = seedRolling(2);
    const destination = { x: 7, y: 2 }; // 距 a1(4,2) 3"

    const stumbled = commit(dashState(stumbleSeed), dash("a1", destination, KT3_PARAMS), ctx);
    expect(stumbled.ok).toBe(true);
    if (!stumbled.ok) throw new Error("unreachable");
    expect(stumbled.step.rngDraws).toBe(1);
    expect(stumbled.state.rng.drawn).toBe(1);
    const moved = stumbled.state.operatives.find((o) => o.id === "a1")!;
    expect(moved.position.x).toBeCloseTo(5, 6);
    expect(moved.position.y).toBeCloseTo(2, 6);

    // 声明终点本来就 ≤1"：即使出 1 也照常到达（仍消耗掷骰）
    const shortDest = { x: 5, y: 2 };
    const shortStumble = commit(dashState(stumbleSeed), dash("a1", shortDest, KT3_PARAMS), ctx);
    expect(shortStumble.ok).toBe(true);
    if (!shortStumble.ok) throw new Error("unreachable");
    expect(shortStumble.step.rngDraws).toBe(1);
    expect(shortStumble.state.operatives.find((o) => o.id === "a1")!.position).toEqual(shortDest);

    // 非 1：走满 3"
    const normal = commit(dashState(normalSeed), dash("a1", destination, KT3_PARAMS), ctx);
    expect(normal.ok).toBe(true);
    if (!normal.ok) throw new Error("unreachable");
    expect(normal.step.rngDraws).toBe(1);
    expect(normal.state.rng.drawn).toBe(1);
    expect(normal.state.operatives.find((o) => o.id === "a1")!.position).toEqual(destination);

    // TP2 没有 dashStumble 规则：不掷骰，走满 3"
    const tp2 = commit(dashState(stumbleSeed, 2), dash("a1", destination, KT3_PARAMS), ctx);
    expect(tp2.ok).toBe(true);
    if (!tp2.ok) throw new Error("unreachable");
    expect(tp2.step.rngDraws).toBe(0);
    expect(tp2.state.operatives.find((o) => o.id === "a1")!.position).toEqual(destination);

    // 无 rules 的旧任务（即使 tp=4）不掷骰、走满 3"
    const legacy = commit(dashState(stumbleSeed, 4, false), dash("a1", destination, KT3_PARAMS), ctx);
    expect(legacy.ok).toBe(true);
    if (!legacy.ok) throw new Error("unreachable");
    expect(legacy.step.rngDraws).toBe(0);
    expect(legacy.state.operatives.find((o) => o.id === "a1")!.position).toEqual(destination);
  });

  it("Dash 失误经回放仍可复现（N2）", () => {
    const initial = dashState(seedRolling(1));
    const committed = commit(initial, dash("a1", { x: 7, y: 2 }, KT3_PARAMS), ctx);
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("unreachable");
    const replay = appendStep(createReplay(initial.rng.seed, KT3_PARAMS.edition), committed.step);
    const replayed = replayGame(initial, replay, KT3_PARAMS);
    expect(replayed.steps).toHaveLength(1);
    expect(replayed.state.rng.drawn).toBe(1);
    expect(replayed.state.operatives.find((o) => o.id === "a1")!.position.x).toBeCloseTo(5, 6);
    expect(stateHash(replayed.state)).toBe(stateHash(committed.state));
    const second = replayGame(initial, replay, KT3_PARAMS);
    expect(second.hashes).toEqual(replayed.hashes);
  });
});
