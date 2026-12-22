import { describe, expect, it } from "vitest";
import { shoot } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit as commitRaw } from "../src/engine/engine";
import { commitSettled as commit } from "./rollWindowHelpers";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import type {
  DamageEvent,
  GameState,
  ReplayLog,
  ReplayStep,
  Weapon,
} from "../src/engine/types";
import { ctx, makeDeployedState, PARAMS } from "./fixtures";
import { playGame, seedWhere } from "./openPlayScript";

// ---------------------------------------------------------------------------
// M9 打磨（Stage 18）：战报伤害输出统计 + 中途 initial 的 survivedTps 修复
// ---------------------------------------------------------------------------

describe("M9 打磨：战报伤害输出统计与中途 survivedTps（§22）", () => {
  it("回放统计双方伤害输出：射击实际扣伤归因到攻击方与目标，无回放时显式缺省", () => {
    const base = makeDeployedState({ cp: { alpha: 0, beta: 0 } });
    let chosen: { initial: GameState; state: GameState; step: ReplayStep; lost: number } | null = null;
    for (let i = 0; i < 500 && chosen === null; i++) {
      const initial: GameState = { ...base, rng: { seed: `m9-dmg-${i}`, drawn: 0 } };
      const r = commit(initial, shoot("a1", "b1", PARAMS), ctx);
      if (!r.ok) continue;
      const before = initial.operatives.find((o) => o.id === "b1")!.woundsCurrent;
      const after = r.state.operatives.find((o) => o.id === "b1");
      const lost = before - (after?.woundsCurrent ?? 0);
      if (lost > 0) chosen = { initial, state: r.state, step: r.step, lost };
    }
    expect(chosen).not.toBeNull();

    const log = createReplay(chosen!.initial.rng.seed, chosen!.initial.edition);
    appendStep(log, chosen!.step);

    const events: DamageEvent[] = [];
    const replayed = replayGame(chosen!.initial, log, PARAMS, { onDamage: (e) => events.push(e) });
    expect(stateHash(replayed.state)).toBe(stateHash(chosen!.state));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "shoot",
      sourceOperativeId: "a1",
      sourceTeam: "alpha",
      targetOperativeId: "b1",
      targetTeam: "beta",
      amount: chosen!.lost,
      weaponId: "boltgun",
    });
    expect(events[0]!.rawAmount).toBeGreaterThanOrEqual(chosen!.lost);

    const report = buildReport(chosen!.state, { initial: chosen!.initial, log });
    expect(report.damageSource).toBe("replay");
    expect(report.damageOutput).toEqual({ alpha: chosen!.lost, beta: 0 });
    expect(report.damageTaken).toEqual({ alpha: 0, beta: chosen!.lost });
    expect(report.friendlyFire).toEqual({ alpha: 0, beta: 0 });
    expect(report.selfDamage).toEqual({ alpha: 0, beta: 0 });
    expect(report.operativeDamage.map((row) => row.id)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(report.operativeDamage.find((row) => row.id === "a1")).toMatchObject({
      dealt: chosen!.lost,
      taken: 0,
      friendlyFire: 0,
      selfDamage: 0,
    });
    expect(report.operativeDamage.find((row) => row.id === "b1")).toMatchObject({
      dealt: 0,
      taken: chosen!.lost,
      friendlyFire: 0,
      selfDamage: 0,
    });
    expect(report.operativeDamage.find((row) => row.id === "a2")).toMatchObject({
      dealt: 0,
      taken: 0,
      friendlyFire: 0,
      selfDamage: 0,
    });

    // 无回放时不能从终局状态臆造伤害，显式标注 unavailable 并给出零值占位
    const fallback = buildReport(chosen!.state);
    expect(fallback.damageSource).toBe("unavailable");
    expect(fallback.damageOutput).toEqual({ alpha: 0, beta: 0 });
    expect(fallback.damageTaken).toEqual({ alpha: 0, beta: 0 });
    expect(fallback.friendlyFire).toEqual({ alpha: 0, beta: 0 });
    expect(fallback.selfDamage).toEqual({ alpha: 0, beta: 0 });
    expect(
      fallback.operativeDamage.every(
        (row) => row.dealt + row.taken + row.friendlyFire + row.selfDamage === 0,
      ),
    ).toBe(true);
  });

  it("Hot 自伤单独计量：不混入对敌伤害输出或承伤", () => {
    const hotGun: Weapon = {
      id: "hotgun",
      name: "Hotgun",
      kind: "ranged",
      atk: 1,
      hit: 3,
      dmgNormal: 1,
      dmgCrit: 1,
      rangeIn: null,
      rules: [{ type: "hot" }],
    };
    const base = makeDeployedState({ cp: { alpha: 0, beta: 0 } });
    base.operatives = base.operatives.map((o) =>
      o.id === "a1" ? { ...o, weapons: [hotGun] } : o,
    );
    const startWounds = base.operatives.find((o) => o.id === "a1")!.woundsCurrent;
    let chosen: { initial: GameState; state: GameState; step: ReplayStep; lost: number } | null = null;
    for (let i = 0; i < 500 && chosen === null; i++) {
      const initial: GameState = { ...base, rng: { seed: `m9-hot-${i}`, drawn: 0 } };
      const r = commit(initial, shoot("a1", "b1", PARAMS), ctx);
      if (!r.ok) continue;
      const attacker = r.state.operatives.find((o) => o.id === "a1");
      const target = r.state.operatives.find((o) => o.id === "b1");
      if (!attacker || !target) continue;
      const lost = startWounds - attacker.woundsCurrent;
      // Hot 触发时攻击骰点数 < Hit（3+），主目标未受伤，只有攻击者自伤
      if (lost > 0 && target.woundsCurrent === 14) {
        chosen = { initial, state: r.state, step: r.step, lost };
      }
    }
    expect(chosen).not.toBeNull();

    const log = createReplay(chosen!.initial.rng.seed, chosen!.initial.edition);
    appendStep(log, chosen!.step);
    const events: DamageEvent[] = [];
    replayGame(chosen!.initial, log, PARAMS, { onDamage: (e) => events.push(e) });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "hot",
      sourceOperativeId: "a1",
      sourceTeam: "alpha",
      targetOperativeId: "a1",
      targetTeam: "alpha",
      amount: chosen!.lost,
      weaponId: "hotgun",
    });

    const report = buildReport(chosen!.state, { initial: chosen!.initial, log });
    expect(report.damageSource).toBe("replay");
    expect(report.damageOutput).toEqual({ alpha: 0, beta: 0 });
    expect(report.damageTaken).toEqual({ alpha: 0, beta: 0 });
    expect(report.friendlyFire).toEqual({ alpha: 0, beta: 0 });
    expect(report.selfDamage).toEqual({ alpha: chosen!.lost, beta: 0 });
    expect(report.operativeDamage.find((row) => row.id === "a1")).toMatchObject({
      dealt: 0,
      taken: 0,
      friendlyFire: 0,
      selfDamage: chosen!.lost,
    });
  });

  it("Blast 次要目标命中友军归入友军误伤，不与对敌输出混淆", () => {
    const blastGun: Weapon = {
      id: "blastgun",
      name: "Blastgun",
      kind: "ranged",
      atk: 6,
      hit: 2,
      dmgNormal: 2,
      dmgCrit: 3,
      rangeIn: null,
      rules: [{ type: "blast", x: 2 }],
    };
    const base = makeDeployedState({ cp: { alpha: 0, beta: 0 } });
    base.operatives = base.operatives.map((o) => {
      if (o.id === "a1") return { ...o, position: { x: 4, y: 10 }, weapons: [blastGun] };
      if (o.id === "a2") return { ...o, position: { x: 13.5, y: 10 } };
      if (o.id === "b1") return { ...o, position: { x: 10, y: 10 } };
      return o;
    });
    const before = new Map(base.operatives.map((o) => [o.id, o.woundsCurrent] as const));
    let chosen: { initial: GameState; state: GameState; step: ReplayStep } | null = null;
    for (let i = 0; i < 500 && chosen === null; i++) {
      const initial: GameState = { ...base, rng: { seed: `m9-blast-${i}`, drawn: 0 } };
      const r = commit(initial, shoot("a1", "b1", PARAMS), ctx);
      if (!r.ok) continue;
      const b1 = r.state.operatives.find((o) => o.id === "b1");
      const a2 = r.state.operatives.find((o) => o.id === "a2");
      const b1Lost = before.get("b1")! - (b1?.woundsCurrent ?? 0);
      const a2Lost = before.get("a2")! - (a2?.woundsCurrent ?? 0);
      // 主目标 b1 与友军 a2 都实际扣伤：同一枪分别计入对敌输出与友军误伤
      if (b1Lost > 0 && a2Lost > 0) chosen = { initial, state: r.state, step: r.step };
    }
    expect(chosen).not.toBeNull();

    const log = createReplay(chosen!.initial.rng.seed, chosen!.initial.edition);
    appendStep(log, chosen!.step);
    const report = buildReport(chosen!.state, { initial: chosen!.initial, log });
    expect(report.damageSource).toBe("replay");
    expect(report.damageOutput.alpha).toBeGreaterThan(0);
    expect(report.damageOutput.beta).toBe(0);
    expect(report.damageTaken.alpha).toBe(0);
    expect(report.damageTaken.beta).toBe(report.damageOutput.alpha);
    expect(report.friendlyFire.alpha).toBeGreaterThan(0);
    expect(report.friendlyFire.beta).toBe(0);
    expect(report.selfDamage).toEqual({ alpha: 0, beta: 0 });
    const a1Row = report.operativeDamage.find((row) => row.id === "a1")!;
    expect(a1Row.dealt).toBe(report.damageOutput.alpha);
    expect(a1Row.friendlyFire).toBe(report.friendlyFire.alpha);
    expect(a1Row.taken).toBe(0);
    expect(a1Row.selfDamage).toBe(0);
    const b1Row = report.operativeDamage.find((row) => row.id === "b1")!;
    expect(b1Row.taken).toBe(report.damageTaken.beta);
  });

  it("中途 initial 的 survivedTps 计入此前已完成的 TP；中途起步回放随机数基线正确", () => {
    const seed = seedWhere((s) => s.length > 0, "m9-mid-report");
    let midState: GameState | null = null;
    let midSteps = 0;
    const live = playGame(seed, {
      onCommit(state, replay) {
        if (
          midState === null &&
          state.phase === "turning_point" &&
          state.tp === 2 &&
          state.subPhase === "strategy"
        ) {
          midState = state;
          midSteps = replay.steps.length;
        }
      },
    });
    expect(midState).not.toBeNull();
    expect(live.state.phase).toBe("game_end");

    const remainingLog: ReplayLog = {
      seed: live.replay.seed,
      edition: live.replay.edition,
      steps: live.replay.steps.slice(midSteps).map((step, index) => ({ ...step, seq: index })),
      llmWeights: {},
    };
    expect(remainingLog.steps.length).toBeGreaterThan(0);

    // 中途状态起步：初始状态已消耗的随机数要作为累计基线（否则随机数序号漂移误报）
    const replayed = replayGame(midState!, remainingLog, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(live.state));

    const report = buildReport(live.state, { initial: midState!, log: remainingLog });
    expect(report.survivalSource).toBe("replay");
    expect(report.damageSource).toBe("replay");
    expect(report.steps).toBe(remainingLog.steps.length);
    expect(report.operatives).toHaveLength(12);
    // 初始处在 TP2 策略阶段：TP1 已完成（+1），重放覆盖 TP2/3/4 三个边界（+3）
    expect(report.operatives.every((o) => o.alive && o.survivedTps === 4)).toBe(true);

    // 无回放时中途状态按「已完成的 TP 边界」计数：TP2 进行中 → 仅 TP1 完成
    const midFallback = buildReport(midState!);
    expect(midFallback.survivalSource).toBe("final_state");
    expect(midFallback.operatives).toHaveLength(12);
    expect(midFallback.operatives.every((o) => o.survivedTps === 1)).toBe(true);
    // 终局无回放仍按 4 个完整 TP 计
    expect(buildReport(live.state).operatives.every((o) => o.survivedTps === 4)).toBe(true);
  });
});
