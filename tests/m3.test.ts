import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import type { Roster, RosterOperative } from "../src/data/roster";
import {
  chooseDropZone,
  chooseInitiative,
  deploy,
  endActivation,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  spendCp,
  startDeployment,
  strategicGambit,
} from "../src/engine/actions";
import {
  auditBattleResult,
  auditCpLedger,
  auditState,
  auditVpLedger,
} from "../src/engine/audit";
import { hashJson, stateHash } from "../src/engine/canonical";
import { addVp, commit, computeBattleResult } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import { d6At } from "../src/engine/rng";
import {
  SNAPSHOT_VERSION,
  SnapshotError,
  exportSnapshot,
  importSnapshot,
} from "../src/engine/snapshot";
import type {
  Action,
  ActionKind,
  GameState,
  ReplayLog,
} from "../src/engine/types";
import { ctx, makeDeployedState, makeState, PARAMS } from "./fixtures";

// ---------------------------------------------------------------------------
// 夹具：两支合法 Legionaries 军表 + 确定性脚本化完整对局
// ---------------------------------------------------------------------------

function op(id: string, over: Pick<RosterOperative, "role" | "loadout" | "mark">): RosterOperative {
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

function seedWhere(predicate: (seed: string) => boolean, base: string): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (predicate(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

const TOP_POINTS = [
  { x: 3, y: 2 },
  { x: 7.5, y: 2 },
  { x: 12, y: 2 },
  { x: 16.5, y: 2 },
  { x: 21, y: 2 },
  { x: 25.5, y: 2 },
];
const BOTTOM_POINTS = TOP_POINTS.map((p) => ({ x: p.x, y: 20 }));

interface PlayOptions {
  initial?: { state: GameState; replay: ReplayLog };
  onCommit?: (state: GameState, replay: ReplayLog, commits: number) => void;
}

interface PlayResult {
  state: GameState;
  replay: ReplayLog;
  commits: number;
}

/**
 * 确定性完整对局脚本（seed → 4 TP → game_end）：
 * - 部署：initiative 方选 top，双方按批次部署在自己的 3" 区内；
 * - Strategy：roll → 决定者选自己 → TP2 用一次 strategic gambit（演示 CP 花费），其余 pass；
 * - Firefight：每枚 ready 干员 Conceal + 结束激活；TP1–TP3 每方首次激活前各花 1CP
 *   （奇数 TP 用 Command Re-roll，偶数 TP 用 Firefight ploy，均使 rng 消耗 +1）。
 * 所有分支只依赖当前 state，因此可从任意中途快照继续并得到同一终局。
 */
function playGame(seed: string, options: PlayOptions = {}): PlayResult {
  let state =
    options.initial?.state ?? createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
  let replay = options.initial?.replay ?? createReplay(seed, KT3_PARAMS.edition);
  let commits = 0;

  const run = (action: Action): void => {
    const result = commit(state, action, ctx);
    if (!result.ok) {
      throw new Error(`脚本动作 ${action.id} 应合法：${result.reason} / ${result.detail}`);
    }
    state = result.state;
    replay = appendStep(replay, result.step);
    commits += 1;
    options.onCommit?.(state, replay, commits);
  };

  if (state.phase === "setup") {
    run(startDeployment());
  }
  if (state.phase === "deploy") {
    const winner = state.initiative!;
    if (!state.dropZones[winner]) run(chooseDropZone(winner, "top", KT3_PARAMS));
    const idsByTeam: Record<string, string[]> = {
      alpha: alphaRoster().operatives.map((o) => o.id),
      beta: betaRoster().operatives.map((o) => o.id),
    };
    while (state.phase === "deploy") {
      const team = state.activeTeam!;
      const index = state.operatives.filter((o) => o.team === team && o.deployed).length;
      const opId = idsByTeam[team]![index]!;
      const points = team === winner ? TOP_POINTS : BOTTOM_POINTS;
      run(deploy(opId, points[index]!));
    }
  }

  while (state.phase === "turning_point") {
    if (state.subPhase === "strategy") {
      if (state.strategyStep === "roll") {
        run(rollInitiative());
      } else if (state.strategyStep === "decide") {
        const decider = state.initiativeDecider!;
        run(chooseInitiative(decider, decider, KT3_PARAMS));
      } else if (state.strategyStep === "gambits") {
        const team = state.activeTeam!;
        const gambitAlreadyUsed = Object.values(state.gambitsUsed).some((used) =>
          used.includes("gambit-demo"),
        );
        if (
          state.tp === 2 &&
          !gambitAlreadyUsed &&
          (state.gambitsUsed[team] ?? []).length === 0 &&
          (state.cp[team] ?? 0) >= KT3_PARAMS.ployCostCp
        ) {
          run(strategicGambit(team, "gambit-demo", KT3_PARAMS));
        } else {
          run(passGambit(team));
        }
      } else {
        throw new Error(`未知 strategyStep：${String(state.strategyStep)}`);
      }
    } else if (state.subPhase === "firefight") {
      const team = state.activeTeam!;
      // 从中途快照续打时可能正处于某干员激活中：直接沿用它，不重复选 order。
      const ready =
        (state.activeOperativeId
          ? state.operatives.find((o) => o.id === state.activeOperativeId)
          : undefined) ??
        state.operatives.find(
          (o) => o.team === team && o.deployed && o.activationState === "ready" && o.woundsCurrent > 0,
        );
      if (!ready) throw new Error(`${team} 没有 ready 干员却仍在 Firefight`);
      const reason = state.tp % 2 === 1 ? ("command_re_roll" as const) : ("firefight_ploy" as const);
      const alreadySpent = state.cpLedger.some(
        (e) => e.tp === state.tp && e.team === team && e.reason === reason,
      );
      if (state.tp <= 3 && !alreadySpent && (state.cp[team] ?? 0) >= KT3_PARAMS.ployCostCp) {
        run(spendCp(ready.id, KT3_PARAMS, KT3_PARAMS.ployCostCp, 1, reason));
      }
      if (!ready.activationStarted) run(setOrder(ready.id, "conceal"));
      run(endActivation(ready.id));
    } else {
      throw new Error("turning_point 阶段 subPhase 为空");
    }
  }

  return { state, replay, commits };
}

// ---------------------------------------------------------------------------
// 1. M3：4 TP 打满、终局胜负、CP 台账逐条核对
// ---------------------------------------------------------------------------

describe("M3 切片：4 TP 打满判胜负 + CP 台账逐条核对（§14）", () => {
  it("完整对局 → game_end：result 为 0–0 平局（basis=vp_comparison）；CP 台账逐条/逐 TP 核对通过", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "m3-full");
    const { state, replay } = playGame(seed);

    expect(state.phase).toBe("game_end");
    expect(state.tp).toBe(KT3_PARAMS.turningPoints);
    expect(state.subPhase).toBeNull();
    expect(state.strategyStep).toBeNull();
    expect(state.activeTeam).toBeNull();
    expect(state.activeOperativeId).toBeNull();
    expect(state.vp).toEqual({ alpha: 0, beta: 0 });
    expect(state.vpLedger).toEqual([]);
    expect(state.result).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 0, beta: 0 },
      tp: KT3_PARAMS.turningPoints,
      basis: "vp_comparison",
    });

    const audit = auditState(state);
    expect(audit.errors).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(audit.result.ok).toBe(true);
    expect(audit.vp.ok).toBe(true);

    const cp = audit.cp;
    expect(cp.ok).toBe(true);
    expect(cp.opening).toEqual({ alpha: 2, beta: 2 });
    expect(cp.actual).toEqual(state.cp);
    expect(cp.reconciled).toEqual(state.cp);
    expect(cp.entries).toHaveLength(state.cpLedger.length);
    expect(cp.entries.every((entry) => entry.ok && entry.errors.length === 0)).toBe(true);
    expect(cp.entries.every((entry, i) => entry.index === i && entry.event === state.cpLedger[i])).toBe(true);

    // 台账包含发放与各类花费（含 rng 消耗的 Command Re-roll / Firefight ploy）
    const reasons = new Set(state.cpLedger.map((e) => e.reason));
    expect(reasons).toEqual(
      new Set(["strategy_phase_gain", "strategic_gambit", "command_re_roll", "firefight_ploy"]),
    );

    // 逐条重放余额：开局 + 截至该条流水 = 该条 balances，且永不为负
    const running: Record<string, number> = { ...cp.opening };
    for (const entry of cp.entries) {
      const event = state.cpLedger[entry.index]!;
      running[event.team] = (running[event.team] ?? 0) + event.delta;
      expect(entry.balances).toEqual(running);
      expect(entry.balances[event.team]).toBeGreaterThanOrEqual(0);
      expect(entry.event).toEqual(event);
    }
    expect(running).toEqual(state.cp);

    // 逐 TP 聚合与 CP 消耗曲线原始数据
    expect(cp.byTp.map((row) => row.tp)).toEqual([1, 2, 3, 4]);
    expect(cp.byTp[0]!.teams.alpha).toEqual({ gained: 1, spent: 1, net: 0 });
    expect(cp.byTp[0]!.teams.beta).toEqual({ gained: 1, spent: 1, net: 0 });
    expect(cp.byTp[0]!.closing).toEqual({ alpha: 2, beta: 2 });
    expect(cp.byTp[1]!.teams.alpha!.gained + cp.byTp[1]!.teams.beta!.gained).toBe(3);
    expect(cp.byTp[1]!.teams.alpha!.spent + cp.byTp[1]!.teams.beta!.spent).toBe(3); // gambit 1 + 2 ploys
    expect(cp.byTp[2]!.teams.alpha!.spent + cp.byTp[2]!.teams.beta!.spent).toBe(2);
    expect(cp.byTp[3]!.teams.alpha!.spent + cp.byTp[3]!.teams.beta!.spent).toBe(0);
    expect(cp.byTp[3]!.closing).toEqual(state.cp);
    expect(cp.gained.alpha! + cp.gained.beta!).toBe(2 + 3 * 3);
    expect(cp.spent.alpha! + cp.spent.beta!).toBe(1 + 6);

    // 回放随机数消耗与状态一致（16 = 部署 2 + 4 TP × 掷先手 2 + 6 次花费）
    expect(replay.steps.reduce((sum, step) => sum + step.rngDraws, 0)).toBe(state.rng.drawn);
    expect(state.rng.drawn).toBe(2 + 4 * 2 + 6);
    expect(replay.steps.length).toBeGreaterThan(100);
  });

  it("CP 台账逐条核对：花费流水、对账、越界与篡改都能定位到具体条目", () => {
    let s = makeDeployedState();
    const spend = (action: Action): void => {
      const r = commit(s, action, ctx);
      expect(r.ok).toBe(true);
      if (!r.ok) throw new Error(r.detail);
      s = r.state;
    };
    spend(spendCp("a1", PARAMS, 1, 1, "command_re_roll"));
    spend(spendCp("a2", PARAMS, 1, 1, "firefight_ploy"));
    spend(spendCp("b1", PARAMS, 2, 0, "mission_action"));

    expect(s.cp).toEqual({ alpha: 0, beta: 0 });
    expect(s.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "command_re_roll" },
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
      { tp: 1, team: "beta", delta: -2, reason: "mission_action" },
    ]);
    expect(s.rng.drawn).toBe(2);

    const audit = auditCpLedger(s);
    expect(audit.errors).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(audit.opening).toEqual({ alpha: 2, beta: 2 });
    expect(audit.reconciled).toEqual({ alpha: 0, beta: 0 });
    expect(audit.actual).toEqual({ alpha: 0, beta: 0 });
    expect(audit.gained).toEqual({ alpha: 0, beta: 0 });
    expect(audit.spent).toEqual({ alpha: 2, beta: 2 });
    expect(audit.entries.map((e) => e.balances)).toEqual([
      { alpha: 1, beta: 2 },
      { alpha: 0, beta: 2 },
      { alpha: 0, beta: 0 },
    ]);
    expect(audit.byTp[0]).toEqual({
      tp: 1,
      teams: {
        alpha: { gained: 0, spent: 2, net: -2 },
        beta: { gained: 0, spent: 2, net: -2 },
      },
      closing: { alpha: 0, beta: 0 },
    });
    expect(audit.byTp[1]!.closing).toEqual({ alpha: 0, beta: 0 });
    expect(audit.byTp[3]!.closing).toEqual({ alpha: 0, beta: 0 });

    // CP 不够：动作被拒，余额/台账/哈希都不动
    const beforeHash = stateHash(s);
    const rejected = commit(s, spendCp("a1", PARAMS, 1, 1, "command_re_roll"), ctx);
    expect(rejected.ok).toBe(false);
    expect(stateHash(s)).toBe(beforeHash);
    expect(s.cpLedger).toHaveLength(3);
    expect(auditCpLedger(s).ok).toBe(true);

    // 余额被篡改：逐条仍合法但最终对账失败
    const badBalance: GameState = { ...s, cp: { ...s.cp, alpha: 5 } };
    const balanceAudit = auditCpLedger(badBalance);
    expect(balanceAudit.ok).toBe(false);
    expect(balanceAudit.errors.join("\n")).toMatch(/cp\.alpha=5.*不符/);

    // 流水被篡改：余额不足 + 对账失败
    const badLedger: GameState = {
      ...s,
      cpLedger: s.cpLedger.map((e, i) => (i === 0 ? { ...e, delta: -2 } : e)),
    };
    const ledgerAudit = auditCpLedger(badLedger);
    expect(ledgerAudit.ok).toBe(false);
    expect(ledgerAudit.errors.join("\n")).toMatch(/余额不足/);

    // 中间余额为负：即使最终余额与流水合计对得上也要报错
    const overspent: GameState = {
      ...makeDeployedState(),
      cp: { alpha: 0, beta: 2 },
      cpLedger: [
        { tp: 1, team: "alpha", delta: -3, reason: "mission_action" },
        { tp: 1, team: "alpha", delta: 1, reason: "start" },
      ],
    };
    const overAudit = auditCpLedger(overspent);
    expect(overAudit.ok).toBe(false);
    expect(overAudit.errors).toHaveLength(1);
    expect(overAudit.errors[0]).toMatch(/cpLedger\[0\].*余额不足/);
    expect(overAudit.entries[0]!.ok).toBe(false);
    expect(overAudit.entries[0]!.balances.alpha).toBe(-1);
    expect(overAudit.entries[1]!.ok).toBe(true);
    expect(overAudit.actual).toEqual(overAudit.reconciled);

    // strategy_phase_gain 发放模式不符：TP1 缺 beta 且金额个数不符
    const badGain: GameState = {
      ...makeDeployedState(),
      cp: { alpha: 3, beta: 2 },
      cpLedger: [{ tp: 1, team: "alpha", delta: 1, reason: "strategy_phase_gain" }],
    };
    const gainAudit = auditCpLedger(badGain);
    expect(gainAudit.ok).toBe(false);
    expect(gainAudit.errors.join("\n")).toMatch(/TP1 的 strategy_phase_gain 在 beta 上应恰好 1 条/);
    expect(gainAudit.errors.join("\n")).toMatch(/TP1 的 strategy_phase_gain 金额不符/);

    // 非法字段（运行时篡改类型）
    const malformed: GameState = {
      ...makeDeployedState(),
      cpLedger: [{ tp: 1, team: "gamma", delta: -1, reason: "bogus" }],
    } as unknown as GameState;
    const malformedAudit = auditCpLedger(malformed);
    expect(malformedAudit.ok).toBe(false);
    expect(malformedAudit.errors.join("\n")).toMatch(/未知阵营 gamma/);
    expect(malformedAudit.errors.join("\n")).toMatch(/未知 reason bogus/);

    // 部署阶段（tp=0）不应有任何 CP 流水
    const deployStage: GameState = {
      ...makeState(),
      cpLedger: [{ tp: 1, team: "alpha", delta: 1, reason: "strategy_phase_gain" }],
    };
    const deployAudit = auditCpLedger(deployStage);
    expect(deployAudit.ok).toBe(false);
    expect(deployAudit.errors.join("\n")).toMatch(/尚未进入 Turning Point/);

    // game_end 必须补齐全部 TP 的发放记录（缺了就不是引擎完整跑完的 4 TP 对局）
    const endedNoGains: GameState = {
      ...makeDeployedState(),
      phase: "game_end",
      tp: 4,
      subPhase: null,
      strategyStep: null,
      activeTeam: null,
      activeOperativeId: null,
      result: null,
    };
    const endedAudit = auditCpLedger(endedNoGains);
    expect(endedAudit.ok).toBe(false);
    expect(endedAudit.errors.join("\n")).toMatch(/TP1 缺少 strategy_phase_gain/);
    expect(endedAudit.errors.join("\n")).toMatch(/TP4 缺少 strategy_phase_gain/);
  });
});

// ---------------------------------------------------------------------------
// 2. VP 台账（addVp）与终局胜负（computeBattleResult / auditBattleResult）
// ---------------------------------------------------------------------------

describe("M3 切片：VP 台账与终局胜负（§14；官方任务胜利规则缺失，口径显式标注）", () => {
  it("addVp 逐条入账并可审计；computeBattleResult 高 VP 胜 / 相等平局", () => {
    const s: GameState = structuredClone(makeDeployedState({ tp: 2 }));
    addVp(s, "alpha", 2);
    addVp(s, "beta", 1);
    addVp(s, "alpha", 1);
    expect(s.vp).toEqual({ alpha: 3, beta: 1 });
    expect(s.vpLedger).toEqual([
      { tp: 2, team: "alpha", delta: 2, reason: "mission_objective" },
      { tp: 2, team: "beta", delta: 1, reason: "mission_objective" },
      { tp: 2, team: "alpha", delta: 1, reason: "mission_objective" },
    ]);

    const vpAudit = auditVpLedger(s);
    expect(vpAudit.errors).toEqual([]);
    expect(vpAudit.ok).toBe(true);
    expect(vpAudit.opening).toEqual({ alpha: 0, beta: 0 });
    expect(vpAudit.reconciled).toEqual({ alpha: 3, beta: 1 });
    expect(vpAudit.actual).toEqual({ alpha: 3, beta: 1 });
    expect(vpAudit.entries).toHaveLength(3);
    expect(vpAudit.entries.map((e) => e.totals)).toEqual([
      { alpha: 2, beta: 0 },
      { alpha: 2, beta: 1 },
      { alpha: 3, beta: 1 },
    ]);
    expect(vpAudit.byTp[0]).toEqual({ tp: 1, delta: { alpha: 0, beta: 0 }, closing: { alpha: 0, beta: 0 } });
    expect(vpAudit.byTp[1]).toEqual({ tp: 2, delta: { alpha: 3, beta: 1 }, closing: { alpha: 3, beta: 1 } });
    expect(vpAudit.byTp[3]!.closing).toEqual({ alpha: 3, beta: 1 });

    // 非法入账：未知阵营 / 非正整数，状态与台账不变
    const before = stateHash(s);
    expect(() => addVp(s, "alpha", 0)).toThrow(RangeError);
    expect(() => addVp(s, "alpha", -1)).toThrow(RangeError);
    expect(() => addVp(s, "alpha", 1.5)).toThrow(RangeError);
    expect(() => addVp(s, "gamma", 1)).toThrow(/未知阵营/);
    expect(stateHash(s)).toBe(before);

    // 篡改：当前 VP 与台账不符
    const badVp: GameState = { ...s, vp: { alpha: 4, beta: 1 } };
    const badVpAudit = auditVpLedger(badVp);
    expect(badVpAudit.ok).toBe(false);
    expect(badVpAudit.errors.join("\n")).toMatch(/vp\.alpha=4.*不符/);

    // 篡改：负数流水（运行时强制写入）
    const negativeDelta: GameState = {
      ...s,
      vp: { alpha: 1, beta: 1 },
      vpLedger: [...s.vpLedger, { tp: 2, team: "alpha", delta: -2, reason: "mission_objective" }],
    };
    const negativeAudit = auditVpLedger(negativeDelta);
    expect(negativeAudit.ok).toBe(false);
    expect(negativeAudit.errors.join("\n")).toMatch(/VP 只增不减/);
    expect(negativeAudit.entries[3]!.ok).toBe(false);

    // 纯函数比较：高者胜、相等平局
    expect(computeBattleResult(makeDeployedState({ tp: 2, vp: { alpha: 1, beta: 1 } }))).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 1, beta: 1 },
      tp: 2,
      basis: "vp_comparison",
    });
    expect(computeBattleResult(makeDeployedState({ tp: 2, vp: { alpha: 1, beta: 3 } }))).toEqual({
      outcome: "win",
      winner: "beta",
      vp: { alpha: 1, beta: 3 },
      tp: 2,
      basis: "vp_comparison",
    });
  });

  it("auditBattleResult / auditState 核对终局结果；任务式 VP 叠加在完整 4 TP 后判胜", () => {
    const ended: GameState = {
      ...makeDeployedState({ tp: 4 }),
      mode: "mission",
      phase: "game_end",
      subPhase: null,
      strategyStep: null,
      activeTeam: null,
      activeOperativeId: null,
      counteracting: false,
      pendingMove: null,
      guardWindow: null,
      guardInterruptUsed: false,
      initiativeDecider: null,
      result: null,
    };
    const missing = auditBattleResult(ended);
    expect(missing.ok).toBe(false);
    expect(missing.errors.join("\n")).toMatch(/result 缺失/);

    const drawn: GameState = { ...ended, result: computeBattleResult(ended) };
    expect(drawn.result).toEqual({
      outcome: "draw",
      winner: null,
      vp: { alpha: 0, beta: 0 },
      tp: 4,
      basis: "vp_comparison",
    });
    expect(auditBattleResult(drawn).ok).toBe(true);

    // 非终局阶段带 result 被拒
    expect(auditBattleResult({ ...makeDeployedState(), result: drawn.result }).ok).toBe(false);

    // 在完整 4 TP 对局上叠加任务式 VP：先 stale，再重算 result 后整局审计通过
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "m3-vp");
    const full = playGame(seed).state;
    const missionState: GameState = { ...full, mode: "mission", result: null, vpLedger: [] };
    addVp(missionState, "alpha", 2);
    const stale = auditState(missionState);
    expect(stale.ok).toBe(false);
    expect(stale.vp.ok).toBe(true);
    expect(stale.result.ok).toBe(false);

    const decided: GameState = { ...missionState, result: computeBattleResult(missionState) };
    expect(decided.result).toEqual({
      outcome: "win",
      winner: "alpha",
      vp: { alpha: 2, beta: 0 },
      tp: 4,
      basis: "vp_comparison",
    });
    const okAudit = auditState(decided);
    expect(okAudit.errors).toEqual([]);
    expect(okAudit.ok).toBe(true);
    expect(okAudit.cp.ok).toBe(true);
    expect(okAudit.vp.ok).toBe(true);
    expect(okAudit.result.ok).toBe(true);

    // 人为把 result 改成平局：与按 VP 计算值不符
    const tampered: GameState = {
      ...decided,
      result: { ...decided.result!, outcome: "draw", winner: null },
    };
    const tamperedAudit = auditBattleResult(tampered);
    expect(tamperedAudit.ok).toBe(false);
    expect(tamperedAudit.errors.join("\n")).toMatch(/result\.outcome=draw/);
  });
});

// ---------------------------------------------------------------------------
// 3. 快照导出 / 导入与中断恢复
// ---------------------------------------------------------------------------

describe("M3 切片：快照导出/导入与中断重开恢复（§14）", () => {
  it("Set 字段（actionsUsed / repeatExceptions / statuses）按 #set 编码并在导入时还原", () => {
    const moved = commit(makeDeployedState(), reposition("a1", { x: 6, y: 2 }, PARAMS), ctx);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const state: GameState = {
      ...moved.state,
      operatives: moved.state.operatives.map((o) => {
        if (o.id === "a1") {
          return {
            ...o,
            repeatExceptions: new Set<ActionKind>(["shoot"]),
            statuses: new Set(["stunned"]),
          };
        }
        if (o.id === "b1") return { ...o, statuses: new Set(["stunned"]) };
        return o;
      }),
    };
    const log = appendStep(createReplay(state.rng.seed, state.edition), moved.step);
    const raw = exportSnapshot(state, log);
    expect(raw).toContain('"#set"');
    expect(raw).toContain(`"format": "killzone-local/session"`);

    const restored = importSnapshot(raw, KT3_PARAMS.edition);
    expect(restored.stateHash).toBe(stateHash(state));
    expect(stateHash(restored.state)).toBe(stateHash(state));
    expect(restored.state).toEqual(state);
    const a1 = restored.state.operatives.find((o) => o.id === "a1")!;
    expect(a1.actionsUsed).toBeInstanceOf(Set);
    expect([...a1.actionsUsed]).toEqual(["reposition"]);
    expect(a1.repeatExceptions).toBeInstanceOf(Set);
    expect(a1.repeatExceptions.has("shoot")).toBe(true);
    expect(a1.statuses).toBeInstanceOf(Set);
    expect(a1.statuses.has("stunned")).toBe(true);
    expect(restored.state.operatives.find((o) => o.id === "b1")!.statuses).toBeInstanceOf(Set);
    expect(auditState(restored.state).ok).toBe(true);
    // 再导出逐字符一致（确定性）
    expect(exportSnapshot(restored.state, restored.replay)).toBe(raw);
    // 原状态对象未被导出/导入破坏
    expect(state.operatives.find((o) => o.id === "a1")!.actionsUsed).toBeInstanceOf(Set);
  });

  it("部署中 / TP2 火拼中保存快照 → 导入续打：终局哈希、状态与回放与不中断对局完全一致", () => {
    const seed = seedWhere((s) => d6At(s, 0) !== d6At(s, 1), "m3-snapshot");
    const captured = new Map<string, { raw: string; hash: string }>();
    const original = playGame(seed, {
      onCommit(state, replay) {
        if (
          !captured.has("mid-deploy") &&
          state.phase === "deploy" &&
          state.operatives.filter((o) => o.deployed).length === 5
        ) {
          captured.set("mid-deploy", { raw: exportSnapshot(state, replay), hash: stateHash(state) });
        }
        if (
          !captured.has("tp2-firefight") &&
          state.phase === "turning_point" &&
          state.tp === 2 &&
          state.subPhase === "firefight" &&
          state.activeOperativeId !== null &&
          state.cpLedger.some((e) => e.tp === 2 && e.team === "alpha" && e.reason === "firefight_ploy")
        ) {
          captured.set("tp2-firefight", { raw: exportSnapshot(state, replay), hash: stateHash(state) });
        }
      },
    });
    expect([...captured.keys()].sort()).toEqual(["mid-deploy", "tp2-firefight"]);
    expect(original.state.phase).toBe("game_end");
    const finalHash = stateHash(original.state);
    expect(finalHash).toBe(stateHash(playGame(seed).state));

    for (const [label, shot] of captured) {
      const restored = importSnapshot(shot.raw, KT3_PARAMS.edition);
      expect(stateHash(restored.state)).toBe(shot.hash);
      expect(restored.stateHash).toBe(shot.hash);
      // 导出确定性：同一快照再导出逐字符一致
      expect(exportSnapshot(restored.state, restored.replay)).toBe(shot.raw);
      // Set 字段经 JSON 往返仍是真正的 Set
      for (const op of restored.state.operatives) {
        expect(op.actionsUsed).toBeInstanceOf(Set);
        expect(op.repeatExceptions).toBeInstanceOf(Set);
        expect(op.statuses).toBeInstanceOf(Set);
      }
      // 快照里的 CP 台账仍可逐条审计
      const midAudit = auditState(restored.state);
      expect(midAudit.errors).toEqual([]);
      expect(midAudit.ok).toBe(true);
      expect(midAudit.cp.entries.length).toBe(restored.state.cpLedger.length);

      // 从快照继续打到终局
      const resumed = playGame(seed, { initial: restored });
      expect(resumed.state.phase).toBe("game_end");
      expect(stateHash(resumed.state)).toBe(finalHash);
      expect(resumed.state).toEqual(original.state);
      expect(resumed.replay.steps).toEqual(original.replay.steps);
      expect(resumed.replay.steps).toHaveLength(original.replay.steps.length);
      expect(resumed.replay.llmWeights).toEqual(original.replay.llmWeights);
      expect(auditState(resumed.state).ok).toBe(true);
      expect(label).not.toBe("");
    }
  });
});

// ---------------------------------------------------------------------------
// 4. 快照拒绝跨版本、篡改与畸形内容（N6）
// ---------------------------------------------------------------------------

type JsonEnvelope = Record<string, any>;

describe("M3 切片：快照拒绝跨版本、篡改与畸形内容（N6）", () => {
  const state = makeDeployedState();
  const log = createReplay(state.rng.seed, state.edition);
  const raw = exportSnapshot(state, log);
  const cloneEnvelope = (): JsonEnvelope => JSON.parse(raw) as JsonEnvelope;
  const rehashState = (envelope: JsonEnvelope): void => {
    envelope.stateHash = hashJson(envelope.state);
  };
  const rehashReplay = (envelope: JsonEnvelope): void => {
    envelope.replayHash = hashJson(envelope.replay);
  };

  it("跨版本与未知格式/版本一律拒绝并给出明确提示", () => {
    expect(() => importSnapshot(raw, "kt3-some-other-batch")).toThrow(SnapshotError);
    expect(() => importSnapshot(raw, "kt3-some-other-batch")).toThrow(/版本不符.*拒绝恢复/);

    const badFormat = cloneEnvelope();
    badFormat.format = "something/else";
    expect(() => importSnapshot(JSON.stringify(badFormat), KT3_PARAMS.edition)).toThrow(/格式标识不符/);

    const badVersion = cloneEnvelope();
    badVersion.version = SNAPSHOT_VERSION + 1;
    expect(() => importSnapshot(JSON.stringify(badVersion), KT3_PARAMS.edition)).toThrow(/版本不受支持/);

    // 导出也会拒绝回放与状态不一致（版本 / 种子 / 随机数消耗）
    expect(() => exportSnapshot(state, createReplay(state.rng.seed, "kt3-other-batch"))).toThrow(/不一致/);
    expect(() => exportSnapshot(state, createReplay("other-seed", state.edition))).toThrow(/种子/);
    const extraDraw = appendStep(createReplay(state.rng.seed, state.edition), {
      seq: 0,
      phase: "deploy",
      actorId: "a1",
      actionId: "x",
      actionKind: "reposition",
      cost: { ap: 1 },
      rngDraws: 1,
    });
    expect(() => exportSnapshot(state, extraDraw)).toThrow(/随机数/);
  });

  it("畸形 JSON / 缺字段 / 未重算指纹的篡改均被拒绝", () => {
    expect(() => importSnapshot("{not-json", KT3_PARAMS.edition)).toThrow(SnapshotError);
    expect(() => importSnapshot("{not-json", KT3_PARAMS.edition)).toThrow(/不是合法 JSON/);
    expect(() => importSnapshot("[]", KT3_PARAMS.edition)).toThrow(/应为对象/);

    const noState = cloneEnvelope();
    delete noState.state;
    expect(() => importSnapshot(JSON.stringify(noState), KT3_PARAMS.edition)).toThrow(/state 缺失/);

    const noReplay = cloneEnvelope();
    delete noReplay.replay;
    expect(() => importSnapshot(JSON.stringify(noReplay), KT3_PARAMS.edition)).toThrow(/replay 缺失/);

    const badStateHash = cloneEnvelope();
    badStateHash.stateHash = "not-a-hash";
    expect(() => importSnapshot(JSON.stringify(badStateHash), KT3_PARAMS.edition)).toThrow(/stateHash/);

    const tamperedState = cloneEnvelope();
    tamperedState.state.cp.alpha = 99;
    expect(() => importSnapshot(JSON.stringify(tamperedState), KT3_PARAMS.edition)).toThrow(/状态哈希不符/);

    const tamperedReplay = cloneEnvelope();
    tamperedReplay.replay.seed = "changed-seed";
    expect(() => importSnapshot(JSON.stringify(tamperedReplay), KT3_PARAMS.edition)).toThrow(/回放哈希不符/);
  });

  it("重算指纹后的篡改仍被结构校验 / 台账审计 / 回放一致性拒绝", () => {
    // 语义篡改：余额改了且重算 stateHash → 台账审计失败
    const badBalance = cloneEnvelope();
    badBalance.state.cp.alpha = 999;
    rehashState(badBalance);
    expect(() => importSnapshot(JSON.stringify(badBalance), KT3_PARAMS.edition)).toThrow(SnapshotError);
    expect(() => importSnapshot(JSON.stringify(badBalance), KT3_PARAMS.edition)).toThrow(
      /快照内容校验失败.*cp\.alpha=999/,
    );

    // 结构篡改：未知 mode
    const badMode = cloneEnvelope();
    badMode.state.mode = "arcade";
    rehashState(badMode);
    expect(() => importSnapshot(JSON.stringify(badMode), KT3_PARAMS.edition)).toThrow(/state\.mode 取值非法/);

    // 结构篡改：Set 变成普通数组
    const badSet = cloneEnvelope();
    badSet.state.operatives[0].statuses = [];
    rehashState(badSet);
    expect(() => importSnapshot(JSON.stringify(badSet), KT3_PARAMS.edition)).toThrow(/应为 Set/);

    // 结构篡改：重复干员 id
    const dupId = cloneEnvelope();
    dupId.state.operatives[1].id = dupId.state.operatives[0].id;
    rehashState(dupId);
    expect(() => importSnapshot(JSON.stringify(dupId), KT3_PARAMS.edition)).toThrow(/重复干员 id/);

    // 回放种子与状态不一致（两项指纹都重算）
    const badSeed = cloneEnvelope();
    badSeed.replay.seed = "other-seed";
    rehashReplay(badSeed);
    expect(() => importSnapshot(JSON.stringify(badSeed), KT3_PARAMS.edition)).toThrow(/回放种子.*不同/);

    // 回放版本与当前引擎不一致
    const badEdition = cloneEnvelope();
    badEdition.replay.edition = "kt3-other-batch";
    rehashReplay(badEdition);
    expect(() => importSnapshot(JSON.stringify(badEdition), KT3_PARAMS.edition)).toThrow(/版本不符/);

    // 回放随机数消耗与状态不一致
    const badDraws = cloneEnvelope();
    badDraws.replay.steps.push({
      seq: 0,
      phase: "deploy",
      actorId: "a1",
      actionId: "x",
      actionKind: "reposition",
      cost: { ap: 1 },
      rngDraws: 1,
    });
    rehashReplay(badDraws);
    expect(() => importSnapshot(JSON.stringify(badDraws), KT3_PARAMS.edition)).toThrow(/随机数/);

    // 回放步骤非法动作类型
    const badStep = cloneEnvelope();
    badStep.replay.steps.push({
      seq: 0,
      phase: "deploy",
      actorId: "a1",
      actionId: "x",
      actionKind: "teleport_home",
      cost: { ap: 1 },
      rngDraws: 0,
    });
    rehashReplay(badStep);
    expect(() => importSnapshot(JSON.stringify(badStep), KT3_PARAMS.edition)).toThrow(
      /actionKind 取值非法/,
    );

    // 导出同样拒绝台账不一致的状态
    const badExport: GameState = { ...state, cp: { ...state.cp, alpha: 99 } };
    expect(() => exportSnapshot(badExport, log)).toThrow(/校验失败/);
  });
});
