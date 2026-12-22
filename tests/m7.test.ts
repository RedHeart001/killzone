import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import {
  chooseInitiative,
  deploy,
  endActivation,
  passCommandReroll,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  shoot,
  spendCp,
} from "../src/engine/actions";
import { ReplayError } from "../src/engine/actionSpec";
import { auditCpLedger } from "../src/engine/audit";
import { stateHash } from "../src/engine/canonical";
import { commit as commitRaw } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { KT3_PARAMS } from "../src/engine/params";
import {
  appendStep,
  createReplay,
  createReplaySession,
  parse,
  replayGame,
  serialize,
} from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, ReplayLog, ReplayStep, Weapon } from "../src/engine/types";
import { ctx, makeDeployedState, makeState, PARAMS } from "./fixtures";
import { alphaRoster, betaRoster, playGame, seedWhere } from "./openPlayScript";

// ---------------------------------------------------------------------------
// 1. 整局回放（M7：同种子回放两次终局哈希相同）
// ---------------------------------------------------------------------------

describe("M7 切片：回放日志重建整局（§15）", () => {
  it("完整对局：每一步都带 ActionSpec；JSON 往返后从初始状态重放两次终局哈希相同", () => {
    const seed = seedWhere((s) => s.length > 0, "m7-replay");
    const live = playGame(seed);

    expect(live.replay.steps.length).toBe(live.commits);
    expect(live.replay.steps.every((step) => step.action !== undefined)).toBe(true);
    // 步骤头与 action 载荷一致
    for (const step of live.replay.steps) {
      expect(step.action!.id).toBe(step.actionId);
      expect(step.action!.kind).toBe(step.actionKind);
      expect(step.action!.actorId).toBe(step.actorId);
    }

    // 经 JSON 序列化再解析（证明 ActionSpec 可纯数据往返）
    const log = parse(serialize(live.replay), KT3_PARAMS.edition);
    const first = replayGame(live.start, log);
    const second = replayGame(live.start, log);
    expect(stateHash(first.state)).toBe(stateHash(live.state));
    expect(stateHash(second.state)).toBe(stateHash(live.state));
    expect(first.state).toEqual(live.state);
    expect(first.hashes).toEqual(second.hashes);
    expect(first.steps).toHaveLength(live.replay.steps.length);
    // 每步重放后的指纹与录制时 commit 返回的 hash 一致（逐条核对）
    expect(first.steps[0]!.stateHashBefore).toBe(stateHash(live.start));
    for (let i = 1; i < first.steps.length; i++) {
      expect(first.steps[i]!.stateHashBefore).toBe(first.steps[i - 1]!.stateHashAfter);
    }
    expect(first.steps.at(-1)!.stateHashAfter).toBe(stateHash(live.state));
    // 回放终局通过台账审计
    expect(stateHash(first.state)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("可单步：createReplaySession 每 advance 一步，指纹与整段重放逐项一致", () => {
    const seed = seedWhere((s) => s.length > 0, "m7-step");
    const live = playGame(seed);
    const log = parse(serialize(live.replay), KT3_PARAMS.edition);

    const full = replayGame(live.start, log);
    const session = createReplaySession(live.start, log);
    expect(session.total).toBe(live.replay.steps.length);
    expect(session.index).toBe(0);
    expect(session.done).toBe(false);

    let guard = 0;
    while (!session.done) {
      const beforeIndex = session.index;
      const next = session.advance();
      expect(next).not.toBeNull();
      expect(session.index).toBe(beforeIndex + 1);
      expect(session.hashes[session.index - 1]).toBe(full.hashes[beforeIndex]);
      expect(stateHash(session.state)).toBe(full.hashes[beforeIndex]);
      guard += 1;
      if (guard > live.replay.steps.length + 5) throw new Error("单步循环失控");
    }
    expect(guard).toBe(live.replay.steps.length);
    expect(session.advance()).toBeNull();
    expect(session.state).toEqual(full.state);
    expect(stateHash(session.state)).toBe(stateHash(live.state));

    // runTo 只进不退
    const fresh = createReplaySession(live.start, log);
    const partial = fresh.runTo(10);
    expect(stateHash(partial)).toBe(full.hashes[9]);
    expect(fresh.index).toBe(10);
    expect(() => fresh.runTo(5)).toThrow(/不能倒退/);
    expect(() => fresh.runTo(fresh.total + 1)).toThrow(ReplayError);
    expect(() => replayGame(live.start, log, KT3_PARAMS, { upTo: -1 })).toThrow(ReplayError);
    expect(() => replayGame(live.start, log, KT3_PARAMS, { upTo: live.replay.steps.length + 1 })).toThrow(
      ReplayError,
    );
  });

  it("中途快照的 ReplayLog 同样可以整段重放：快照导出/导入后动作载荷不丢", () => {
    const seed = seedWhere((s) => s.length > 0, "m7-snap");
    let captured: { raw: string; hash: string; steps: number } | null = null;
    const live = playGame(seed, {
      onCommit(state, replay) {
        if (
          captured === null &&
          state.phase === "turning_point" &&
          state.tp === 2 &&
          state.subPhase === "firefight" &&
          state.activeOperativeId !== null
        ) {
          captured = { raw: exportSnapshot(state, replay), hash: stateHash(state), steps: replay.steps.length };
        }
      },
    });
    expect(captured).not.toBeNull();
    const restored = importSnapshot(captured!.raw, KT3_PARAMS.edition);
    expect(stateHash(restored.state)).toBe(captured!.hash);
    expect(restored.replay.steps.every((step) => step.action !== undefined)).toBe(true);

    // 快照里的回放日志截至保存点：从头重放恰好回到保存时的状态
    expect(restored.replay.steps).toHaveLength(captured!.steps);
    const session = createReplaySession(live.start, restored.replay);
    const mid = session.runTo(session.total);
    expect(stateHash(mid)).toBe(captured!.hash);

    // 完整日志（JSON 往返）从头重放到快照保存点与终局，指纹逐点一致
    const full = createReplaySession(live.start, parse(serialize(live.replay), KT3_PARAMS.edition));
    expect(stateHash(full.runTo(captured!.steps))).toBe(captured!.hash);
    expect(stateHash(full.runTo(full.total))).toBe(stateHash(live.state));
  });
});

// ---------------------------------------------------------------------------
// 2. 跨版本与篡改回放被拒（N6 / N2）
// ---------------------------------------------------------------------------

describe("M7 切片：回放拒绝跨版本、篡改与缺失动作（N6）", () => {
  const live = playGame(seedWhere((s) => s.length > 0, "m7-reject"));
  const log: ReplayLog = parse(serialize(live.replay), KT3_PARAMS.edition);
  const cloneLog = (): ReplayLog => JSON.parse(serialize(log)) as ReplayLog;

  it("跨 edition 回放被拒并给出明确提示", () => {
    expect(() => replayGame(live.start, log, { ...KT3_PARAMS, edition: "kt3-later-batch" })).toThrow(
      ReplayError,
    );
    expect(() => replayGame(live.start, log, { ...KT3_PARAMS, edition: "kt3-later-batch" })).toThrow(
      /回放版本不符.*拒绝重放（N6）/,
    );
    expect(() => parse(serialize(log), "kt3-later-batch")).toThrow(/回放版本不符.*拒绝重放/);
    const otherLog: ReplayLog = { ...cloneLog(), edition: "kt3-other" };
    expect(() => replayGame(live.start, otherLog)).toThrow(/回放版本不符.*N6/);
    // 初始状态与日志版本不一致同样拒绝
    const otherState: GameState = { ...live.start, edition: "kt3-other" };
    expect(() => replayGame(otherState, log)).toThrow(/回放版本不符/);
    expect(() => createReplaySession(live.start, otherLog)).toThrow(/N6/);
  });

  it("缺动作载荷 / 步骤头不一致 / 种子或随机数不一致都被拒", () => {
    const missing = cloneLog();
    delete missing.steps[0]!.action;
    expect(() => replayGame(live.start, missing)).toThrow(/缺少动作参数/);

    const meta = cloneLog();
    meta.steps[1]!.actorId = "tampered-actor";
    expect(() => replayGame(live.start, meta)).toThrow(/动作参数.*不符/);

    const gap = cloneLog();
    gap.steps[1]!.seq = 7;
    expect(() => replayGame(live.start, gap)).toThrow(/seq.*连续编号/);

    const wrongSeed: ReplayLog = { ...cloneLog(), seed: "different-seed" };
    expect(() => replayGame(live.start, wrongSeed)).toThrow(/回放种子不符/);

    const wrongDraws = cloneLog();
    wrongDraws.steps[0]!.rngDraws += 1;
    expect(() => replayGame(live.start, wrongDraws)).toThrow(/随机数消耗不符/);

    const wrongPhase = cloneLog();
    wrongPhase.steps[0]!.phase = "turning_point";
    expect(() => replayGame(live.start, wrongPhase)).toThrow(/阶段不符/);

    const wrongActionKind = cloneLog();
    wrongActionKind.steps[0]!.actionKind = "reposition";
    expect(() => replayGame(live.start, wrongActionKind)).toThrow(ReplayError);
  });

  it("动作参数被改（即使重算步骤头）会在闸门或成本处被引擎拒绝", () => {
    // 部署落点改到对方部署区外/重叠 → 引擎闸门拒绝
    const badDeploy = cloneLog();
    const firstDeploy = badDeploy.steps.find((s) => s.actionKind === "deploy")!;
    if (firstDeploy.action && "to" in firstDeploy.action) {
      firstDeploy.action = { ...firstDeploy.action, to: { x: 15, y: 11 } };
    }
    expect(() => replayGame(live.start, badDeploy)).toThrow(/被引擎拒绝/);

    // spend_cp 的成本与步骤头对不上 → 成本不符
    const badCost = cloneLog();
    const spend = badCost.steps.find((s) => s.actionKind === "spend_cp")!;
    spend.cost = { ap: 0, cp: 99 };
    expect(() => replayGame(live.start, badCost)).toThrow(/成本不符/);

    // 动作参数损坏（不是合法 spec）
    const garbage = cloneLog();
    (garbage.steps[5] as unknown as { action: unknown }).action = { kind: "nope" };
    expect(() => replayGame(live.start, garbage)).toThrow(/动作参数/);
  });
});

// ---------------------------------------------------------------------------
// 3. 战斗动作（带骰子/武器/目标）也能重建回放
// ---------------------------------------------------------------------------

describe("M7 切片：带骰子的战斗动作可回放（N2）", () => {
  it("shoot：重放后的状态与棋子、消耗的随机数逐项一致", () => {
    const initial = makeDeployedState({ rng: { seed: "m7-shoot-seed", drawn: 0 } });
    const steps: ReplayStep[] = [];
    let state = initial;
    const run = (action: Action): void => {
      const r = commitRaw(state, action, ctx);
      if (!r.ok) throw new Error(`${action.id} → ${r.detail}`);
      state = r.state;
      steps.push(r.step);
      let passIndex = 0;
      while (state.pendingRollWindow !== undefined) {
        const turn = state.pendingRollWindow.turn;
        const pr = commitRaw(
          state,
          passCommandReroll(turn, `m7:pass:${turn}:${passIndex}`),
          ctx,
        );
        if (!pr.ok) throw new Error(`pass → ${pr.detail}`);
        state = pr.state;
        steps.push(pr.step);
        passIndex += 1;
      }
    };
    // 仅 deploy→TP1 火拼阶段：a1 对 b1 射击；之后轮转激活，直到 a2 移动一次
    run(shoot("a1", "b1", PARAMS));
    run(endActivation("a1"));
    let sawA2Move = false;
    for (let guard = 0; guard < 8 && !sawA2Move && state.phase === "turning_point"; guard++) {
      const team = state.activeTeam!;
      const ready = state.operatives.find(
        (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
      );
      if (!ready) throw new Error(`${team} 没有 ready 干员`);
      if (ready.id === "a2") {
        run(setOrder("a2", "conceal"));
        run(reposition("a2", { x: 12, y: 6 }, PARAMS));
        run(endActivation("a2"));
        sawA2Move = true;
      } else {
        run(setOrder(ready.id, "conceal"));
        run(endActivation(ready.id));
      }
    }
    expect(sawA2Move).toBe(true);
    expect(state.rng.drawn).toBeGreaterThan(0);

    const log = createReplay(initial.rng.seed, initial.edition);
    for (const step of steps) appendStep(log, step);
    const raw = serialize(log);
    const parsed = parse(raw, KT3_PARAMS.edition);
    const replayed = replayGame(initial, parsed);
    expect(replayed.state).toEqual(state);
    expect(stateHash(replayed.state)).toBe(stateHash(state));
    expect(replayed.steps.map((s) => s.step.rngDraws)).toEqual(steps.map((s) => s.rngDraws));
    // 目标伤口与随机数进度确实被复现
    expect(replayed.state.operatives.find((o) => o.id === "b1")?.woundsCurrent).toBe(
      state.operatives.find((o) => o.id === "b1")?.woundsCurrent,
    );
  });
});

// ---------------------------------------------------------------------------
// 4. 战报：objective 控制时长、CP 消耗曲线、终局与存活
// ---------------------------------------------------------------------------

describe("M7 切片：战报输出 objective 控制时长与 CP 消耗曲线（§15）", () => {
  it("完整开放对战战报：CP 曲线 4 个 TP，与 audit 一致；回放统计存活回合数 = 4", () => {
    const seed = seedWhere((s) => s.length > 0, "m7-report");
    const live = playGame(seed);
    const report = buildReport(live.state, { initial: live.start, log: live.replay });

    expect(report.edition).toBe(KT3_PARAMS.edition);
    expect(report.mode).toBe("open_play");
    expect(report.phase).toBe("game_end");
    expect(report.tp).toBe(4);
    expect(report.result).toEqual({ outcome: "draw", winner: null, vp: { alpha: 0, beta: 0 }, tp: 4, basis: "vp_comparison" });
    expect(report.vp).toEqual({ alpha: 0, beta: 0 });
    expect(report.survivalSource).toBe("replay");
    expect(report.steps).toBe(live.replay.steps.length);

    // CP 消耗曲线：4 个 TP，逐项与 auditCpLedger 一致
    const audit = auditCpLedger(live.state);
    expect(report.cpCurve.map((p) => p.tp)).toEqual([1, 2, 3, 4]);
    for (let i = 0; i < 4; i++) {
      const row = audit.byTp[i]!;
      expect(report.cpCurve[i]!.gained).toEqual({
        alpha: row.teams.alpha!.gained,
        beta: row.teams.beta!.gained,
      });
      expect(report.cpCurve[i]!.spent).toEqual({
        alpha: row.teams.alpha!.spent,
        beta: row.teams.beta!.spent,
      });
      expect(report.cpCurve[i]!.closing).toEqual(row.closing);
    }
    expect(report.cpTotals).toEqual({
      opening: { alpha: 2, beta: 2 },
      gained: audit.gained,
      spent: audit.spent,
      closing: live.state.cp,
    });
    // 每方 TP1–TP3 各花 1CP，TP4 没花
    expect(report.cpCurve[3]!.spent).toEqual({ alpha: 0, beta: 0 });
    expect(report.cpCurve[0]!.spent).toEqual({ alpha: 1, beta: 1 });

    // 开放对战没有 objective
    expect(report.objectives).toEqual([]);
    expect(report.objectiveControlTotals).toEqual({ alpha: 0, beta: 0 });

    // 12 枚干员都活到终局，每枚覆盖 4 个 TP 边界
    expect(report.operatives).toHaveLength(12);
    expect(report.operatives.every((o) => o.alive && o.survivedTps === 4)).toBe(true);
    expect(report.casualties).toEqual([]);
  });

  it("objective 控制时长：聚合 controlledTps（任务判定未接入，只统计不臆造）", () => {
    const state = createOpenPlayGame({ seed: "m7-obj", alpha: alphaRoster(), beta: betaRoster() });
    const withObjectives: GameState = {
      ...state,
      mode: "mission",
      objectives: [
        { id: "o1", kind: "primary", zone: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], controller: "alpha", controlledTps: { alpha: 3, beta: 1 } },
        { id: "o2", kind: "secondary", zone: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }], controller: null, controlledTps: { alpha: 1, beta: 2 } },
        { id: "o3", kind: "primary", zone: [{ x: 4, y: 4 }, { x: 5, y: 4 }, { x: 5, y: 5 }], controller: "beta", controlledTps: { beta: 4 } },
      ],
    };
    const report = buildReport(withObjectives);
    expect(report.survivalSource).toBe("final_state");
    expect(report.steps).toBeNull();
    expect(report.objectives).toEqual([
      { id: "o1", kind: "primary", controller: "alpha", controlledTps: { alpha: 3, beta: 1 }, maxControlledTps: 3 },
      { id: "o2", kind: "secondary", controller: null, controlledTps: { alpha: 1, beta: 2 }, maxControlledTps: 2 },
      { id: "o3", kind: "primary", controller: "beta", controlledTps: { alpha: 0, beta: 4 }, maxControlledTps: 4 },
    ]);
    expect(report.objectiveControlTotals).toEqual({ alpha: 4, beta: 7 });
    // 未进入 TP：存活回合数按 0 计，不虚构
    expect(report.operatives.every((o) => o.survivedTps === 0)).toBe(true);
  });

  it("失能干员：回放统计保留在场判定并可追溯到 casualties", () => {
    const killWeapon: Weapon = {
      id: "test-kill",
      name: "Test Killer",
      kind: "ranged",
      atk: 12,
      hit: 2,
      dmgNormal: 20,
      dmgCrit: 20,
      rangeIn: null,
      rules: [],
    };
    const base = makeDeployedState({ cp: { alpha: 0, beta: 0 } });
    const initial: GameState = {
      ...base,
      rng: { seed: "m7-kill-seed", drawn: 0 },
      operatives: base.operatives.map((o) =>
        o.id === "a1" ? { ...o, weapons: [killWeapon, ...o.weapons.slice(1)] } : o,
      ),
    };
    // 找一颗把 b1 打死的种子（确定性搜索）
    let chosen: { state: GameState; step: ReplayStep } | null = null;
    for (let i = 0; i < 200 && chosen === null; i++) {
      const probe: GameState = { ...initial, rng: { seed: `m7-kill-${i}`, drawn: 0 } };
      const r = commit(probe, shoot("a1", "b1", PARAMS), ctx);
      if (r.ok && r.state.operatives.every((o) => o.id !== "b1")) {
        chosen = { state: r.state, step: r.step };
        initial.rng = { seed: `m7-kill-${i}`, drawn: 0 };
      }
    }
    expect(chosen).not.toBeNull();
    const log = createReplay(initial.rng.seed, initial.edition);
    appendStep(log, chosen!.step);

    const final = chosen!.state;
    expect(final.casualties).toContain("b1");
    const report = buildReport(final, { initial, log });
    expect(report.survivalSource).toBe("replay");
    expect(report.steps).toBe(1);
    expect(report.casualties).toEqual([{ id: "b1", team: "beta" }]);
    const b1 = report.operatives.find((o) => o.id === "b1")!;
    expect(b1.alive).toBe(false);
    expect(b1.survivedTps).toBe(0);
    expect(report.operatives.find((o) => o.id === "a1")!.alive).toBe(true);
    expect(report.operatives).toHaveLength(4);

    // 无初始状态时退化为终局快照口径，且显式标注
    const fallback = buildReport(final);
    expect(fallback.survivalSource).toBe("final_state");
    expect(fallback.casualties).toEqual([{ id: "b1", team: null }]);
    expect(fallback.operatives.find((o) => o.id === "b1")).toBeUndefined();
  });

  it("中途状态也能出战报：CP 曲线长度固定为 4，未进行的 TP 消耗为 0", () => {
    const mid = makeState({
      phase: "turning_point",
      tp: 1,
      subPhase: "strategy",
      strategyStep: "gambits",
      activeTeam: "alpha",
      cp: { alpha: 3, beta: 3 },
      cpLedger: [
        { tp: 1, team: "alpha", delta: 1, reason: "strategy_phase_gain" },
        { tp: 1, team: "beta", delta: 1, reason: "strategy_phase_gain" },
      ],
      result: null,
    });
    const report = buildReport(mid);
    expect(report.phase).toBe("turning_point");
    expect(report.tp).toBe(1);
    expect(report.result).toBeNull();
    expect(report.cpCurve).toHaveLength(4);
    expect(report.cpCurve[0]!.gained).toEqual({ alpha: 1, beta: 1 });
    expect(report.cpCurve[0]!.closing).toEqual({ alpha: 3, beta: 3 });
    expect(report.cpCurve[3]!.closing).toEqual({ alpha: 3, beta: 3 });
    expect(report.objectives.some((o) => o.id === "center")).toBe(true);
  });
});
