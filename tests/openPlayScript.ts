import { createOpenPlayGame } from "../src/data/openPlay";
import type { Roster, RosterOperative } from "../src/data/roster";
import {
  chooseDropZone,
  chooseInitiative,
  deploy,
  endActivation,
  passGambit,
  rollInitiative,
  setOrder,
  spendCp,
  startDeployment,
  strategicGambit,
} from "../src/engine/actions";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay } from "../src/engine/replay";
import type { Action, GameState, ReplayLog } from "../src/engine/types";
import { ctx } from "./fixtures";

/**
 * 确定性完整对局脚本（seed → 4 TP → game_end），供 M3 / M7 测试共用：
 * - 部署：initiative 方选 top，双方按批次部署在自己的 3" 区内；
 * - Strategy：roll → 决定者选自己 → TP2 用一次 strategic gambit（演示 CP 花费），其余 pass；
 * - Firefight：每枚 ready 干员 Conceal + 结束激活；TP1–TP3 每方首次激活前各花 1CP
 *   （奇数 TP 用 Command Re-roll，偶数 TP 用 Firefight ploy，均使 rng 消耗 +1）。
 * 所有分支只依赖当前 state，因此可从任意中途快照/中途状态继续并得到同一终局，
 * 也可以从初始状态用回放日志逐步重放。
 */

function op(id: string, over: Pick<RosterOperative, "role" | "loadout" | "mark">): RosterOperative {
  return { id, ...over };
}

export function alphaRoster(): Roster {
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

export function betaRoster(): Roster {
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

export function seedWhere(predicate: (seed: string) => boolean, base: string): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = `${base}-${i}`;
    if (predicate(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

export const TOP_POINTS = [
  { x: 3, y: 2 },
  { x: 7.5, y: 2 },
  { x: 12, y: 2 },
  { x: 16.5, y: 2 },
  { x: 21, y: 2 },
  { x: 25.5, y: 2 },
];
export const BOTTOM_POINTS = TOP_POINTS.map((p) => ({ x: p.x, y: 20 }));

export interface PlayOptions {
  initial?: { state: GameState; replay: ReplayLog };
  onCommit?: (state: GameState, replay: ReplayLog, commits: number) => void;
}

export interface PlayResult {
  /** 对局初始状态（用于从中途状态续打时重放日志需要）。 */
  start: GameState;
  state: GameState;
  replay: ReplayLog;
  commits: number;
}

export function playGame(seed: string, options: PlayOptions = {}): PlayResult {
  let state =
    options.initial?.state ?? createOpenPlayGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
  const start = state;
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

  return { start, state, replay, commits };
}
