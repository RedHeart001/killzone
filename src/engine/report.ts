import { auditBattleResult, auditCpLedger } from "./audit";
import { SHOCKWAVE_TOKEN } from "./engine";
import { KT3_PARAMS, type RuleParams } from "./params";
import type { ApprovedOpsState } from "./approvedOps";
import { replayGame } from "./replay";
import type {
  BattleResult,
  DamageEvent,
  GameState,
  KillzoneEdge,
  MissionActionRuntime,
  MissionDashStumbleModifier,
  MissionMoveStatModifier,
  MissionReadyStepEffect,
  MissionVpRule,
  Phase,
  ReplayLog,
  TeamId,
  VpEvent,
} from "./types";

/**
 * 战报（M7；v4 §4.7「战报在此之上做统计」）。
 *
 * 数据来源全部是对局里已有的流水与快照，不额外发明规则：
 * - objective 控制时长：直接聚合 `ObjectiveState.controlledTps`（每方在该 objective
 *   累计控制的 TP 数）；控制判定由引擎在带 `missionRules` 的任务中按 contest APL
 *   刷新并在 TP 结束累计（§37），战报这里只做统计、不重复判定；
 * - CP 消耗曲线：复用 `auditCpLedger` 的逐 TP 聚合（gained / spent / closing）；
 * - VP 与终局结果：复用 `auditVpLedger` 与 `auditBattleResult`；
 * - 每枚干员的存活回合数：提供回放日志（initial + log）时逐步重放，在每个 TP 结束
 *   的边界记录仍在场的干员（若 initial 为中途状态，已完成的早先 TP 计入基数）；
 *   没有回放日志时退化为「当前仍在场 ⇒ 存活到已完成的 TP 数」，并在报告里用
 *   `survivalSource` 显式标注；
 * - 双方伤害输出（Stage 18 补齐）：提供回放日志时通过可选伤害观察者在每步动作
 *   apply 期间记录实际扣除的伤口并按来源/目标阵营聚合（区分对敌输出、对敌承伤、
 *   友军误伤与 Hot 自伤）；`GameState` 不保存战斗过程，故无回放日志时用
 *   `damageSource = "unavailable"` 显式标注并给出零值占位，不臆造数据。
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
  /**
   * 是否处于 transmitting（Stage 33）。仅在 `mode === "mission"` 且状态带
   * `missionRules` 时写入该键；开放对战与旧任务包不写键，保持旧战报形状不变。
   */
  transmitting?: boolean;
}

/**
 * 战报中的任务摘要（Stage 33）。仅在 `mode === "mission"` 且状态带 `missionRules`
 * 时写入 `BattleReport.mission`；内容全部从 `state.missionRules` / `state` 派生。
 */
export interface MissionReportSummary {
  vpFromTp: number;
  vpRules: MissionVpRule[];
  /** VP 流水快照（来自 state.vpLedger）。 */
  vpLedger: VpEvent[];
  randomMassifBallistusEdge: boolean;
  massifBallistusEdge: KillzoneEdge | null;
  moveStatModifiers: MissionMoveStatModifier[];
  dashStumble: MissionDashStumbleModifier[];
  readyStepEffects: MissionReadyStepEffect[];
  missionActions: MissionActionRuntime[];
  /** 当前处于 transmitting 的 objective id。 */
  transmittingObjectives: string[];
  /** 当前持有 Shockwave token 的干员 id。 */
  shockwaveOperatives: string[];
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

export interface OperativeDamageRow {
  id: string;
  team: TeamId;
  /** 对敌方干员造成的实际伤口扣除（含 Blast/Torrent/Devastating 等次要目标；不含自伤/友军误伤）。 */
  dealt: number;
  /** 被敌方造成的实际伤口扣除（不含友军误伤与 Hot 自伤）。 */
  taken: number;
  /** 对同队其他干员造成的实际伤口扣除（如 Blast 次要目标命中友军；由该干员作为来源统计）。 */
  friendlyFire: number;
  /** Hot 自伤（来源与目标均为该干员）。 */
  selfDamage: number;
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
  /** 双方伤害输出（对敌方干员造成的实际伤口扣除总数）。 */
  damageOutput: Record<TeamId, number>;
  /** 双方承伤（被敌方干员造成的实际伤口扣除总数）。 */
  damageTaken: Record<TeamId, number>;
  /** 友军误伤（己方效果命中同队其他干员造成的实际伤口扣除；不含 Hot 自伤）。 */
  friendlyFire: Record<TeamId, number>;
  /** Hot 自伤（实际扣除伤口）。 */
  selfDamage: Record<TeamId, number>;
  /** 每枚干员的伤害明细（按初始名单顺序；无回放日志时为零值占位）。 */
  operativeDamage: OperativeDamageRow[];
  /** 伤害统计来源：replay = 回放期间观察者统计；unavailable = 无回放日志。 */
  damageSource: "replay" | "unavailable";
  /** 实际重放的步数（无回放日志时为 null）。 */
  steps: number | null;
  /** 任务规则/状态摘要（仅 mission 且带 missionRules 时写入该键）。 */
  mission?: MissionReportSummary;
  /** Approved Ops 计分及流程快照（仅 approved_ops 对局写入；旧模式不改变报告形状）。 */
  approvedOps?: ApprovedOpsState;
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
 * 状态所处时刻已经完整结束的 TP 边界数：
 * - turning_point 的 TP k 尚未结束 → k-1（下限 0）；
 * - game_end 的 TP k 已全部结束 → k；
 * - setup / deploy → 0。
 */
function completedTps(state: GameState): number {
  if (state.phase === "turning_point") return Math.max(0, state.tp - 1);
  if (state.phase === "game_end") return state.tp;
  return 0;
}

/**
 * 生成战报。`state` 是终局（或任意时刻）状态；提供 `initial` + `log` 时同时
 * 重放校验并逐 TP 结束边界统计存活回合数与伤害输出（重放不合法会抛 ReplayError）。
 *
 * 若 initial 本身就是中途状态（例如 `initial.tp === 2` 的 Strategy 开始），
 * 初始名单中的干员已完整度过 TP1，故 `survivedTps` 以 `completedTps(initial)` 为基数，
 * 再叠加重放中结束的 TP 边界；不会少算 initial 之前的 TP。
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

  const missionRules = state.mode === "mission" ? state.missionRules : undefined;

  const objectives: ObjectiveControlRow[] = state.objectives.map((objective) => {
    const controlledTps = emptyTeamCounts(teams);
    for (const team of teams) {
      controlledTps[team] = objective.controlledTps[team] ?? 0;
    }
    const values = Object.values(controlledTps);
    const row: ObjectiveControlRow = {
      id: objective.id,
      kind: objective.kind,
      controller: objective.controller,
      controlledTps,
      maxControlledTps: values.length > 0 ? Math.max(...values) : 0,
    };
    if (missionRules) row.transmitting = objective.transmitting === true;
    return row;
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
  let operativeDamage: OperativeDamageRow[];
  let damageSource: BattleReport["damageSource"];
  let steps: number | null = null;
  const damageOutput = emptyTeamCounts(teams);
  const damageTaken = emptyTeamCounts(teams);
  const friendlyFire = emptyTeamCounts(teams);
  const selfDamage = emptyTeamCounts(teams);

  if (options.initial && options.log) {
    survivalSource = "replay";
    damageSource = "replay";
    const initial = options.initial;
    const roster = initial.operatives.map((op) => ({ id: op.id, team: op.team }));
    const priorTps = completedTps(initial);
    const survived = new Map<string, number>(roster.map((op) => [op.id, priorTps]));

    const damageRows = new Map<string, OperativeDamageRow>();
    for (const op of roster) {
      damageRows.set(op.id, {
        id: op.id,
        team: op.team,
        dealt: 0,
        taken: 0,
        friendlyFire: 0,
        selfDamage: 0,
      });
    }
    const ensureTeam = (team: TeamId): void => {
      if (damageOutput[team] === undefined) damageOutput[team] = 0;
      if (damageTaken[team] === undefined) damageTaken[team] = 0;
      if (friendlyFire[team] === undefined) friendlyFire[team] = 0;
      if (selfDamage[team] === undefined) selfDamage[team] = 0;
    };
    const ensureDamageRow = (id: string, team: TeamId): OperativeDamageRow => {
      let row = damageRows.get(id);
      if (!row) {
        row = { id, team, dealt: 0, taken: 0, friendlyFire: 0, selfDamage: 0 };
        damageRows.set(id, row);
      }
      return row;
    };
    const onDamage = (event: DamageEvent): void => {
      const { sourceTeam, targetTeam, sourceOperativeId, targetOperativeId, amount, kind } = event;
      ensureTeam(sourceTeam);
      ensureTeam(targetTeam);
      if (kind === "hot" || sourceOperativeId === targetOperativeId) {
        if (sourceTeam === targetTeam) {
          selfDamage[sourceTeam] = (selfDamage[sourceTeam] ?? 0) + amount;
          ensureDamageRow(sourceOperativeId, sourceTeam).selfDamage += amount;
          return;
        }
      }
      if (sourceTeam === targetTeam) {
        friendlyFire[sourceTeam] = (friendlyFire[sourceTeam] ?? 0) + amount;
        ensureDamageRow(sourceOperativeId, sourceTeam).friendlyFire += amount;
        return;
      }
      damageOutput[sourceTeam] = (damageOutput[sourceTeam] ?? 0) + amount;
      damageTaken[targetTeam] = (damageTaken[targetTeam] ?? 0) + amount;
      ensureDamageRow(sourceOperativeId, sourceTeam).dealt += amount;
      ensureDamageRow(targetOperativeId, targetTeam).taken += amount;
    };

    let prev: GameState = initial;
    const replay = replayGame(initial, options.log, params, {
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
      onDamage,
    });
    steps = replay.steps.length;
    const present = new Map(state.operatives.map((op) => [op.id, op] as const));
    operatives = roster.map((op) => ({
      id: op.id,
      team: op.team,
      alive: present.has(op.id) && present.get(op.id)!.woundsCurrent > 0,
      survivedTps: survived.get(op.id) ?? 0,
    }));
    operativeDamage = [...damageRows.values()];
  } else {
    survivalSource = "final_state";
    damageSource = "unavailable";
    const reachedTps = completedTps(state);
    operatives = state.operatives.map((op) => ({
      id: op.id,
      team: op.team,
      alive: op.woundsCurrent > 0,
      survivedTps: reachedTps,
    }));
    operativeDamage = state.operatives.map((op) => ({
      id: op.id,
      team: op.team,
      dealt: 0,
      taken: 0,
      friendlyFire: 0,
      selfDamage: 0,
    }));
  }

  const report: BattleReport = {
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
    damageOutput,
    damageTaken,
    friendlyFire,
    selfDamage,
    operativeDamage,
    damageSource,
    steps,
  };

  if (missionRules) {
    report.mission = {
      vpFromTp: missionRules.vpFromTp,
      vpRules: missionRules.vpRules.map((rule) => ({ ...rule })),
      vpLedger: state.vpLedger.map((event) => ({ ...event })),
      randomMassifBallistusEdge: missionRules.randomMassifBallistusEdge === true,
      massifBallistusEdge: state.massifBallistusEdge ?? null,
      moveStatModifiers: (missionRules.moveStatModifiers ?? []).map((modifier) => ({ ...modifier })),
      dashStumble: (missionRules.dashStumble ?? []).map((stumble) => ({ ...stumble })),
      readyStepEffects: (missionRules.readyStepEffects ?? []).map((effect) => ({ ...effect })),
      missionActions: (missionRules.missionActions ?? []).map((action) => ({
        ...action,
        forbiddenTurningPoints: [...action.forbiddenTurningPoints],
      })),
      transmittingObjectives: state.objectives
        .filter((objective) => objective.transmitting === true)
        .map((objective) => objective.id),
      shockwaveOperatives: state.operatives
        .filter((op) => op.statuses.has(SHOCKWAVE_TOKEN))
        .map((op) => op.id),
    };
  }
  if (state.mode === "approved_ops" && state.approvedOps) {
    report.approvedOps = structuredClone(state.approvedOps);
  }

  return report;
}
