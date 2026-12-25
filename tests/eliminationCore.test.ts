import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { createNeutralDuelArena } from "../src/data/duelArena";
import { skipGuard } from "../src/engine/actions";
import { auditState } from "../src/engine/audit";
import { hashJson, stateHash } from "../src/engine/canonical";
import { commit, settleElimination } from "../src/engine/engine";
import {
  computeEliminationResult,
  eliminationResolutionPending,
  eliminationSurvivors,
  eliminationVerdict,
} from "../src/engine/elimination";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay, replayGame } from "../src/engine/replay";
import { SnapshotError, exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { EliminationArenaState, GameState, ReplayLog, TeamId } from "../src/engine/types";
import { ctx, makeDeployedState } from "./fixtures";
import { alphaRoster, betaRoster, playGame } from "./openPlayScript";

const P = KT3_PARAMS;
function createDuel(seed = "elim-core", arena?: EliminationArenaState): GameState {
  return createOpenPlayGame({
    seed,
    alpha: alphaRoster(),
    beta: betaRoster(),
    eliminationRules: { version: 1 },
    ...(arena === undefined ? {} : { eliminationArena: arena }),
  });
}

/** 仅用于纯结算/窗口门的合成中盘状态；不做快照审计。 */
function duelMid(over: Partial<GameState> = {}): GameState {
  return makeDeployedState({
    mode: "open_play",
    objectives: [],
    eliminationRules: { version: 1 },
    eliminationArena: createNeutralDuelArena(),
    ...over,
  });
}

/** 模拟失能移除后的在场名单；casualties 与状态自洽。 */
function wipeTeam(state: GameState, team: TeamId): GameState {
  const dead = state.operatives.filter((op) => op.team === team);
  return {
    ...state,
    operatives: state.operatives.filter((op) => op.team !== team),
    casualties: [...state.casualties, ...dead.map((op) => op.id)],
  };
}

describe("全灭规则显式 v1 与旧开放对战隔离", () => {
  it("默认创建不写 eliminationRules/eliminationArena；显式 v1 才写规则并嵌入默认决斗场", () => {
    const old = createOpenPlayGame({ seed: "elim-off", alpha: alphaRoster(), beta: betaRoster() });
    expect(Object.prototype.hasOwnProperty.call(old, "eliminationRules")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(old, "eliminationArena")).toBe(false);
    expect(old.result).toBeNull();

    const arena = createNeutralDuelArena();
    const duel = createDuel("elim-on", arena);
    expect(duel.eliminationRules).toEqual({ version: 1 });
    expect(duel.eliminationArena).toEqual(arena);
    // 创建时复制决斗场，后续修改调用方对象不会污染状态。
    arena.obstacles.pop();
    expect(duel.eliminationArena!.obstacles.length).toBeGreaterThan(0);
    expect(stateHash(duel)).not.toBe(stateHash(old));
  });

  it("非法规则版本/旧模式附加 arena/非法 arena 在创建时显式拒绝", () => {
    expect(() =>
      createOpenPlayGame({
        seed: "elim-bad-version",
        alpha: alphaRoster(),
        beta: betaRoster(),
        eliminationRules: { version: 2 },
      }),
    ).toThrow(/不支持的全灭规则版本/);
    expect(() =>
      createOpenPlayGame({
        seed: "elim-old-arena",
        alpha: alphaRoster(),
        beta: betaRoster(),
        eliminationArena: createNeutralDuelArena(),
      }),
    ).toThrow(/旧开放对战不能附加全灭决斗场/);
    const badArena: EliminationArenaState = { ...createNeutralDuelArena(), version: 2 as 1 };
    expect(() => createDuel("elim-bad-arena", badArena)).toThrow(/决斗场无效/);
  });

  it("旧默认对局仍打满 TP4 即 game_end，VP 口径结果和哈希可复现", () => {
    const a = playGame("elim-core-legacy");
    const b = playGame("elim-core-legacy");
    expect(a.state.phase).toBe("game_end");
    expect(a.state.tp).toBe(P.turningPoints);
    expect(Object.prototype.hasOwnProperty.call(a.state, "eliminationRules")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(a.state, "eliminationArena")).toBe(false);
    expect(a.state.result).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 0, beta: 0 },
      tp: P.turningPoints,
      basis: "vp_comparison",
    });
    expect(stateHash(a.state)).toBe(stateHash(b.state));
    expect(a.replay.steps).toHaveLength(b.replay.steps.length);
  });
});

describe("全灭胜负口径与终局封存", () => {
  it("恰好一方仍有可行动干员 → 该方胜；VP 不参与判胜但仍原样兼容填入", () => {
    const s = wipeTeam(duelMid(), "beta");
    s.vp = { alpha: 0, beta: 99 };
    expect(eliminationSurvivors(s, "alpha")).toBe(2);
    expect(eliminationSurvivors(s, "beta")).toBe(0);
    expect(eliminationVerdict(s)).toEqual({ outcome: "win", winner: "alpha" });

    const next = structuredClone(s);
    const before = stateHash(next);
    expect(settleElimination(next)).toBe(true);
    expect(next.phase).toBe("game_end");
    expect(next.subPhase).toBeNull();
    expect(next.strategyStep).toBeNull();
    expect(next.activeTeam).toBeNull();
    expect(next.activeOperativeId).toBeNull();
    expect(next.result).toEqual({
      outcome: "win",
      winner: "alpha",
      vp: { alpha: 0, beta: 99 },
      tp: 1,
      basis: "elimination",
      eliminationRuleVersion: 1,
    });
    expect(stateHash(next)).not.toBe(before);
    // 幂等：game_end 后再次 settle 不改状态、不重写结果。
    const endedHash = stateHash(next);
    expect(settleElimination(next)).toBe(false);
    expect(stateHash(next)).toBe(endedHash);
    // 原状态未被就地结算修改。
    expect(s.phase).toBe("turning_point");
    expect(s.result).toBeNull();
  });

  it("双方同时无人 → draw(winner=null)；双方都有人 → 未终局且结算器不改阶段/哈希", () => {
    let drawState = wipeTeam(duelMid(), "alpha");
    drawState = wipeTeam(drawState, "beta");
    expect(eliminationVerdict(drawState)).toEqual({ outcome: "draw", winner: null });
    const drawn = structuredClone(drawState);
    expect(settleElimination(drawn)).toBe(true);
    expect(drawn.result).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 0, beta: 0 },
      tp: 1,
      basis: "elimination",
      eliminationRuleVersion: 1,
    });

    const alive = duelMid();
    const before = stateHash(alive);
    expect(eliminationResolutionPending(alive)).toBe(false);
    expect(eliminationVerdict(alive)).toBeNull();
    expect(settleElimination(alive)).toBe(false);
    expect(alive.phase).toBe("turning_point");
    expect(alive.result).toBeNull();
    expect(stateHash(alive)).toBe(before);
    expect(() => computeEliminationResult(alive)).toThrow(/尚未达到终局/);
  });

  it("expended/ready 都是仍可行动：无 ready 但有存活 expended 的阵营不被误判为 0 人", () => {
    const s = wipeTeam(duelMid(), "beta");
    s.operatives = s.operatives.map((op) => ({ ...op, activationState: "expended" as const }));
    expect(s.operatives.filter((op) => op.team === "alpha" && op.activationState === "ready")).toHaveLength(0);
    expect(eliminationSurvivors(s, "alpha")).toBeGreaterThan(0);
    expect(eliminationVerdict(s)).toEqual({ outcome: "win", winner: "alpha" });
    const next = structuredClone(s);
    expect(settleElimination(next)).toBe(true);
    expect(next.result?.winner).toBe("alpha");

    // 双方都只是 expended 且都活着 ⇒ 仍未决，不能仅凭 ready 数量为 0 判终局。
    const bothExpended = duelMid();
    bothExpended.operatives = bothExpended.operatives.map((op) => ({ ...op, activationState: "expended" as const }));
    expect(eliminationVerdict(bothExpended)).toBeNull();
    expect(settleElimination(bothExpended)).toBe(false);
    expect(bothExpended.phase).toBe("turning_point");
  });
});

describe("响应链：有待处理窗口/打断时不提前终局", () => {
  it.each([
    ["pendingDevastatingOnslaught", { pendingDevastatingOnslaught: { operativeId: "a1" } }],
    ["pendingRollWindow", { pendingRollWindow: { turn: "beta" } }],
    ["pendingUnendingBloodshed", { pendingUnendingBloodshed: { team: "beta" } }],
    ["pendingTiltingShields", { pendingTiltingShields: { turn: "beta" } }],
    ["pendingWrathOfVengeance", { pendingWrathOfVengeance: { team: "beta" } }],
    ["wrathExtraAction", { wrathExtraAction: {} }],
    ["pendingMove", { pendingMove: { actorId: "a1" } }],
    ["guardWindow", { guardWindow: "beta" }],
  ] as const)("%s 存在时 settleElimination 保持 turning_point/result=null/哈希不变", (_key, extra) => {
    const base = wipeTeam(duelMid(), "beta");
    const s = Object.assign(base, extra) as GameState;
    expect(eliminationVerdict(s)).toEqual({ outcome: "win", winner: "alpha" });
    expect(eliminationResolutionPending(s)).toBe(true);
    const before = stateHash(s);
    expect(settleElimination(s)).toBe(false);
    expect(s.phase).toBe("turning_point");
    expect(s.result).toBeNull();
    expect(stateHash(s)).toBe(before);
  });

  it("通过真实 commit 放弃 guard 窗口后才封存终局（关闭前被门挡住）", () => {
    const s = Object.assign(wipeTeam(duelMid(), "beta"), { guardWindow: "beta" as TeamId | null }) as GameState;
    expect(eliminationResolutionPending(s)).toBe(true);
    expect(settleElimination(structuredClone(s))).toBe(false);

    const res = commit(s, skipGuard("beta"), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error(res.detail);
    expect(res.state.guardWindow).toBeNull();
    expect(res.state.phase).toBe("game_end");
    expect(res.state.activeTeam).toBeNull();
    expect(res.state.result).toEqual({
      outcome: "win",
      winner: "alpha",
      vp: { alpha: 0, beta: 0 },
      tp: 1,
      basis: "elimination",
      eliminationRuleVersion: 1,
    });
    // commit 产生的是新状态，不改输入快照。
    expect(s.phase).toBe("turning_point");
    expect(s.result).toBeNull();
  });
});

describe("全灭模式 TP4 后继续与 audit/snapshot/replay 复现", () => {
  it("旧模式 TP4 封存，新模式 TP4 双方存活则进入 TP5；TP5 初始态审计/回放/快照往返一致", () => {
    const seed = "elim-core-tp5";
    const fresh = createDuel(seed);
    // playGame 的循环不会按 4TP 停；在首次到达 TP5 roll 时捕获并抛哨兵，有界退出。
    const stop = Symbol("capture-tp5");
    let cap: { state: GameState; replay: ReplayLog } | null = null;
    let atTp4: GameState | null = null;
    try {
      playGame(seed, {
        initial: { state: fresh, replay: createReplay(seed, fresh.edition) },
        onCommit(state, replay) {
          if (state.phase === "turning_point" && state.tp === 4) atTp4 = state;
          if (state.phase === "turning_point" && state.tp === 5 && state.strategyStep === "roll") {
            cap = { state, replay: structuredClone(replay) };
            throw stop;
          }
        },
      });
    } catch (error) {
      if (error !== stop) throw error;
    }
    expect(atTp4).not.toBeNull();
    expect(atTp4!.phase).toBe("turning_point");
    expect(cap).not.toBeNull();
    const captured = ((value: { state: GameState; replay: ReplayLog } | null) => {
      if (value === null) throw new Error("未捕获到 TP5 状态");
      return value;
    })(cap);
    const { state: tp5, replay } = captured;
    expect(tp5.tp).toBe(5);
    expect(tp5.phase).toBe("turning_point");
    expect(tp5.eliminationRules).toEqual({ version: 1 });
    expect(tp5.result).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(tp5, "eliminationArena")).toBe(true);

    const audit = auditState(tp5, P);
    expect(audit.errors).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(audit.cp.byTp.map((row) => row.tp)).toEqual([1, 2, 3, 4, 5]);
    expect(audit.vp.byTp.map((row) => row.tp)).toEqual([1, 2, 3, 4, 5]);
    expect(audit.cp.entries.every((entry) => entry.ok)).toBe(true);

    // 回放从初态逐步重建，到同一 TP5 状态哈希一致。
    const replayed = replayGame(fresh, replay, P);
    expect(replayed.state.tp).toBe(5);
    expect(stateHash(replayed.state)).toBe(stateHash(tp5));
    expect(replayed.hashes[replayed.hashes.length - 1]).toBe(stateHash(tp5));
    expect(replayed.steps).toHaveLength(replay.steps.length);

    // 快照导出→导入→再导出逐字符一致，保留规则/决斗场/TP 进度。
    const raw = exportSnapshot(tp5, replay, P);
    const restored = importSnapshot(raw, P.edition, P);
    expect(restored.stateHash).toBe(stateHash(tp5));
    expect(stateHash(restored.state)).toBe(stateHash(tp5));
    expect(restored.state.tp).toBe(5);
    expect(restored.state.eliminationRules).toEqual({ version: 1 });
    expect(restored.state.eliminationArena).toEqual(tp5.eliminationArena);
    expect(Object.prototype.hasOwnProperty.call(restored.state, "eliminationArena")).toBe(true);
    expect(exportSnapshot(restored.state, restored.replay, P)).toBe(raw);
    expect(auditState(restored.state, P).ok).toBe(true);
  });
});

describe("快照拒绝缺失/损坏的决斗场与未知规则版本", () => {
  function docOf(raw: string): { state: Record<string, unknown>; stateHash: string } {
    return JSON.parse(raw) as { state: Record<string, unknown>; stateHash: string };
  }
  function rehashAndStringify(doc: { state: Record<string, unknown>; stateHash: string }): string {
    doc.stateHash = hashJson(doc.state);
    return JSON.stringify(doc);
  }

  it("缺失/损坏 eliminationArena、未知 eliminationRules 版本均在哈希重算后仍被结构校验拒绝", () => {
    const fresh = createDuel("elim-core-snapshot-invalid");
    const raw = exportSnapshot(fresh, createReplay(fresh.rng.seed, fresh.edition), P);
    // 原样有效，保证后续拒绝来自篡改后的字段而不是其他基线问题。
    expect(stateHash(importSnapshot(raw, P.edition, P).state)).toBe(stateHash(fresh));

    const missingArena = docOf(raw);
    delete missingArena.state.eliminationArena;
    expect(() => importSnapshot(rehashAndStringify(missingArena), P.edition, P)).toThrow(SnapshotError);
    expect(() => importSnapshot(rehashAndStringify(missingArena), P.edition, P)).toThrow(/决斗场/);

    const badArena = docOf(raw);
    (badArena.state.eliminationArena as Record<string, unknown>).version = 2;
    expect(() => importSnapshot(rehashAndStringify(badArena), P.edition, P)).toThrow(SnapshotError);
    expect(() => importSnapshot(rehashAndStringify(badArena), P.edition, P)).toThrow(/决斗场/);

    const badRules = docOf(raw);
    (badRules.state.eliminationRules as Record<string, unknown>).version = 2;
    expect(() => importSnapshot(rehashAndStringify(badRules), P.edition, P)).toThrow(SnapshotError);
    expect(() => importSnapshot(rehashAndStringify(badRules), P.edition, P)).toThrow(/不支持的全灭规则版本/);
  });

  it("旧模式快照附加 arena 被拒绝；旧模式快照本身仍可导出/恢复", () => {
    const old = createOpenPlayGame({ seed: "elim-core-old-snapshot", alpha: alphaRoster(), beta: betaRoster() });
    const raw = exportSnapshot(old, createReplay(old.rng.seed, old.edition), P);
    const restored = importSnapshot(raw, P.edition, P);
    expect(restored.stateHash).toBe(stateHash(old));
    expect(Object.prototype.hasOwnProperty.call(restored.state, "eliminationArena")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(restored.state, "eliminationRules")).toBe(false);
    expect(stateHash(restored.state)).toBe(stateHash(old));

    const legacyWithArena = docOf(raw);
    legacyWithArena.state.eliminationArena = createNeutralDuelArena() as unknown as Record<string, unknown>;
    expect(() => importSnapshot(rehashAndStringify(legacyWithArena), P.edition, P)).toThrow(SnapshotError);
    expect(() => importSnapshot(rehashAndStringify(legacyWithArena), P.edition, P)).toThrow(/仅可用于有 eliminationRules/);
  });
});
