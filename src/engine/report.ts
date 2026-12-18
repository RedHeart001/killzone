import { auditBattleResult, auditCpLedger } from "./audit";
import { KT3_PARAMS, type RuleParams } from "./params";
import { replayGame } from "./replay";
import type {
  BattleResult,
  GameState,
  Phase,
  ReplayLog,
  TeamId,
} from "./types";

/**
 * 战报（M7；v4 §4.7「战报在此之上做统计」）。
 *
 * 数据来源全部是对局里已有的流水与快照，不额外发明规则：
 * - objective 控制时长：直接聚合 `ObjectiveState.controlledTps`（每方在该 objective
 *   累计控制的 TP 数）；任务控制判定本身未接入（本地免费 PDF 无任务数据，§12），
 *   所以这里只做统计、不做判定；
 * - CP 消耗曲线：复用 `auditCpLedger` 的逐 TP 聚合（gained / spent / closing）；
 * - VP 与终局结果：复用 `auditVpLedger` 与 `auditBattleResult`；
 * - 每枚干员的存活回合数：提供回放日志（initial + log）时逐步重放，在每个 TP 结束
 *   的边界记录仍在场的干员；没有回放日志时退化为「当前仍在场 ⇒ 存活到当前 TP」，
 *   并在报告里用 `survivalSource` 显式标注；
 * - 双方伤害输出未统计：`GameState` 不含逐次攻击记录，仅凭状态差无法区分
 *   己方伤害与 Hot 自伤等，留作后续切片（§12）。
 */

export interface CpCurvePoint {
  tp: number;
  gained: Record<TeamId, number>;
  spent: Record<TeamId, number>;
  closing: Record<TeamId, number>;
}

export interface ObjectiveControlRow {
  id: string;
  kind: "primary" | "secondary";
  controller: TeamId | null;
  /** 每方已累计控制的 TP 数（原样来自 ObjectiveState.controlledTps）。 */
  controlledTps: Record<TeamId, number>;
  /** 各阵营控制时长的最大值，便于排序/展示。 */
  maxControlledTps: number;
}

export interface OperativeSurvival {
  id: string;
  team: TeamId;
  /** 结束时是否仍在场（未失能）。 */
  alive: boolean;
  /** 存活覆盖的 TP 数（在每个 TP 结束边界仍在场则 +1）。 */
  survivedTps: number;
}

export interface CasualtyRow {
  id: string;
  /** 无初始名单可反查时为 null（例如只拿到终局状态）。 */
  team: TeamId | null;
}

export interface BattleReport {
  edition: string;
  mode: GameState["mode"];
  seed: string;
  teams: TeamId[];
  /** 结束时阶段与 TP。 */
  phase: Phase;
  tp: number;
  result: BattleResult | null;
  /** CP 消耗曲线（来自 cpLedger，逐 TP）。 */
  cpCurve: CpCurvePoint[];
  cpTotals: {
    opening: Record<TeamId, number>;
    gained: Record<TeamId, number>;
    spent: Record<TeamId, number>;
    closing: Record<TeamId, number>;
  };
  vp: Record<TeamId, number>;
  /** objective 控制时长聚合（无 objective 时为空数组）。 */
  objectives: ObjectiveControlRow[];
  /** 各阵营在所有 objective 上的控制时长合计。 */
  objectiveControlTotals: Record<TeamId, number>;
  /** 失能干员（按失能顺序，来自 state.casualties）。 */
  casualties: CasualtyRow[];
  /** 每枚干员存活回合数；来源见 survivalSource。 */
  operatives: OperativeSurvival[];
  survivalSource: "replay" | "final_state";
  /** 实际重放的步数（无回放日志时为 null）。 */
  steps: number | null;
}

export interface ReportOptions {
  /** 与 log 一起提供时，逐步重放以统计每枚干员的存活回合数。 */
  initial?: GameState;
  log?: ReplayLog;
  params?: RuleParams;
}

function emptyTeamCounts(teams: TeamId[]): Record<TeamId, number> {
  const out: Record<TeamId, number> = {};
  for (const team of teams) out[team] = 0;
  return out;
}

function aliveIds(state: GameState): Set<string> {
  const ids = new Set<string>();
  for (const op of state.operatives) {
    if (op.woundsCurrent > 0) ids.add(op.id);
  }
  return ids;
}

/**
 * 生成战报。`state` 是终局（或任意时刻）状态；提供 `initial` + `log` 时同时
 * 重放校验并逐 TP 结束边界统计存活回合数（重放不合法会抛 ReplayError）。
 *
 * 注意：若 initial 本身就是中途状态（`initial.tp > 0`），重放只能覆盖
 * 从该时刻往后的 TP，`survivedTps` 只统计被重放覆盖到的 TP 边界。
 */
export function buildReport(state: GameState, options: ReportOptions = {}): BattleReport {
  const params = options.params ?? KT3_PARAMS;
  const teams = [...state.teams];

  const cpAudit = auditCpLedger(state, params);
  const resultAudit = auditBattleResult(state);

  const cpCurve: CpCurvePoint[] = cpAudit.byTp.map((row) => {
    const gained = emptyTeamCounts(teams);
    const spent = emptyTeamCounts(teams);
    for (const team of teams) {
      gained[team] = row.teams[team]?.gained ?? 0;
      spent[team] = row.teams[team]?.spent ?? 0;
    }
    return { tp: row.tp, gained, spent, closing: { ...row.closing } };
  });

  const objectives: ObjectiveControlRow[] = state.objectives.map((objective) => {
    const controlledTps = emptyTeamCounts(teams);
    for (const team of teams) {
      controlledTps[team] = objective.controlledTps[team] ?? 0;
    }
    const values = Object.values(controlledTps);
    return {
      id: objective.id,
      kind: objective.kind,
      controller: objective.controller,
      controlledTps,
      maxControlledTps: values.length > 0 ? Math.max(...values) : 0,
    };
  });

  const objectiveControlTotals = emptyTeamCounts(teams);
  for (const row of objectives) {
    for (const team of teams) {
      objectiveControlTotals[team] = (objectiveControlTotals[team] ?? 0) + row.controlledTps[team]!;
    }
  }

  const teamOf = new Map<string, TeamId>();
  if (options.initial) {
    for (const op of options.initial.operatives) teamOf.set(op.id, op.team);
  }
  for (const op of state.operatives) teamOf.set(op.id, op.team);
  const casualties: CasualtyRow[] = state.casualties.map((id) => ({
    id,
    team: teamOf.get(id) ?? null,
  }));

  let operatives: OperativeSurvival[];
  let survivalSource: BattleReport["survivalSource"];
  let steps: number | null = null;

  if (options.initial && options.log) {
    survivalSource = "replay";
    const roster = options.initial.operatives.map((op) => ({ id: op.id, team: op.team }));
    const survived = new Map<string, number>(roster.map((op) => [op.id, 0]));
    let prev: GameState = options.initial;
    const replay = replayGame(options.initial, options.log, params, {
      onStep(next) {
        const tpClosed =
          prev.phase === "turning_point" &&
          (next.phase === "game_end" ||
            (next.phase === "turning_point" && next.tp > prev.tp));
        if (tpClosed) {
          const alive = aliveIds(next);
          for (const op of roster) {
            if (alive.has(op.id)) survived.set(op.id, (survived.get(op.id) ?? 0) + 1);
          }
        }
        prev = next;
      },
    });
    steps = replay.steps.length;
    const present = new Map(state.operatives.map((op) => [op.id, op] as const));
    operatives = roster.map((op) => ({
      id: op.id,
      team: op.team,
      alive: present.has(op.id) && present.get(op.id)!.woundsCurrent > 0,
      survivedTps: survived.get(op.id) ?? 0,
    }));
  } else {
    survivalSource = "final_state";
    const reachedTps = state.phase === "turning_point" || state.phase === "game_end" ? state.tp : 0;
    operatives = state.operatives.map((op) => ({
      id: op.id,
      team: op.team,
      alive: op.woundsCurrent > 0,
      survivedTps: reachedTps,
    }));
  }

  return {
    edition: state.edition,
    mode: state.mode,
    seed: state.rng.seed,
    teams,
    phase: state.phase,
    tp: state.tp,
    result: resultAudit.result ?? state.result,
    cpCurve,
    cpTotals: {
      opening: { ...cpAudit.opening },
      gained: { ...cpAudit.gained },
      spent: { ...cpAudit.spent },
      closing: { ...cpAudit.actual },
    },
    vp: { ...state.vp },
    objectives,
    objectiveControlTotals,
    casualties,
    operatives,
    survivalSource,
    steps,
  };
}
