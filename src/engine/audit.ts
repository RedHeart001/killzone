import { eliminationVerdict } from "./elimination";
import { computeBattleResult } from "./engine";
import { KT3_PARAMS, type RuleParams } from "./params";
import {
  CP_REASONS,
  VP_REASONS,
  type BattleResult,
  type CpEvent,
  type CpReason,
  type GameState,
  type TeamId,
  type VpEvent,
} from "./types";

/**
 * 台账审计（M3 验收：「VP 与 CP 台账逐条可核对」）。
 *
 * 三本账都是「只增不减（VP）/ 有据可查（CP）的流水 + 当前值」：
 * - CP 流水：`state.cpLedger`，当前值 `state.cp`；
 * - VP 流水：`state.vpLedger`，当前值 `state.vp`；
 * - 终局胜负：`state.result`，仅 `phase === "game_end"` 时由终局 VP 按确定性口径比较得出。
 *
 * 本地免费 PDF 没有任务包计分 / 官方胜负规则（rules-notes §12、§14），因此：
 * - CP 审计只验证规则已知的固定发放模式（[LR] p.1：开局 2CP；首个 Strategy phase
 *   双方各 +1；之后有 initiative +1、无 initiative +2）与账目自洽，不发明 CP 上限；
 * - VP 流水只验证「只增不减」与账目自洽，不伪造任务计分；
 * - 终局胜负只核对 `result` 与按终局 VP 的确定性比较一致（`basis: "vp_comparison"`），
 *   不宣称它是任务包的官方胜利规则。
 */

const POSITIVE_CP_REASONS: ReadonlySet<CpReason> = new Set(["start", "strategy_phase_gain", "approved_ops_ability"]);
const NEGATIVE_CP_REASONS: ReadonlySet<CpReason> = new Set([
  "strategic_gambit",
  "firefight_ploy",
  "command_re_roll",
  "mission_action",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Set);
}

function cpSignOk(reason: CpReason, delta: number): boolean {
  if (POSITIVE_CP_REASONS.has(reason)) return delta > 0;
  return NEGATIVE_CP_REASONS.has(reason) && delta < 0;
}

/** 台账按 TP 校验/统计的上限：全灭决斗没有固定 TP 数，只覆盖到当前 TP；旧模式仍按规则上限。 */
function effectiveTpLimit(state: GameState, params: RuleParams): number {
  return state.eliminationRules !== undefined ? state.tp : params.turningPoints;
}

function tpRangeError(state: GameState, params: RuleParams, maxTp: number, value: unknown): string {
  const limitNote =
    state.eliminationRules !== undefined
      ? "全灭决斗无 TP 上限"
      : `一局 ${params.turningPoints} 个 TP`;
  return `tp=${String(value)} 超出合法范围 1..${maxTp}（当前 state.tp=${state.tp}，${limitNote}）`;
}

export interface CpFlow {
  /** 本 TP 该阵营获得的 CP（正数）。 */
  gained: number;
  /** 本 TP 该阵营消耗的 CP（正数，便于画消耗曲线）。 */
  spent: number;
  /** gained - spent。 */
  net: number;
}

export interface CpTpAudit {
  tp: number;
  teams: Record<TeamId, CpFlow>;
  /** 该 TP 结束时按流水重放的各阵营余额。 */
  closing: Record<TeamId, number>;
}

export interface CpEntryAudit {
  index: number;
  event: CpEvent;
  /** 本条流水自身是否合法（含余额不为负、时间顺序）。 */
  ok: boolean;
  /** 本条的问题（不带前缀，方便逐条展示）。 */
  errors: string[];
  /** 应用本条之后按流水重放的各阵营余额（即使本条非法也尽量反映流水）。 */
  balances: Record<TeamId, number>;
}

export interface CpAudit {
  ok: boolean;
  errors: string[];
  /** 开局余额：每方 params.startCp（[LR] p.1）。 */
  opening: Record<TeamId, number>;
  /** state.cp 当前值。 */
  actual: Record<TeamId, number>;
  /** 开局余额 + 全部流水 的核对值。 */
  reconciled: Record<TeamId, number>;
  /** 全部流水累计获得 / 消耗（正数）。 */
  gained: Record<TeamId, number>;
  spent: Record<TeamId, number>;
  entries: CpEntryAudit[];
  /** 逐 TP 聚合与消耗曲线原始数据（长度 = params.turningPoints）。 */
  byTp: CpTpAudit[];
}

/**
 * 逐条核对 CP 台账并与当前 CP 对账。
 *
 * 检查项：
 * 1. 每条：`tp` 为 1..min(state.tp, params.turningPoints) 的整数；`team` 为本局阵营；
 *    `reason` 合法且 `delta` 符号符合该 reason（发放为正、花费为负）；`delta` 为非零整数；
 *    `tp` 不倒退；应用本条后该阵营余额不为负；
 * 2. 每个 TP 的 `strategy_phase_gain`：一旦出现就必须每方恰好一条且金额与 [LR] p.1 一致
 *    （TP1 全员 `firstStrategyPhaseCp`；之后恰好一个 `withInitiative`、其余 `withoutInitiative`）。
 *    已结束的 TP（`tp < state.tp`，或 `game_end` 时的全部 TP）必须存在完整发放；
 * 3. 对账：`params.startCp + Σdelta === state.cp[team]`，且 `state.cp` 不含未知阵营。
 */
export function auditCpLedger(state: GameState, params: RuleParams = KT3_PARAMS): CpAudit {
  const teams = state.teams;
  const tpLimit = effectiveTpLimit(state, params);
  const opening: Record<TeamId, number> = {};
  const running: Record<TeamId, number> = {};
  for (const team of teams) {
    opening[team] = params.startCp;
    running[team] = params.startCp;
  }

  const errors: string[] = [];
  const entries: CpEntryAudit[] = [];
  const rawLedger: unknown[] = Array.isArray(state.cpLedger) ? state.cpLedger : [];
  if (!Array.isArray(state.cpLedger)) errors.push("cpLedger 应为数组");

  interface FlowEvent {
    tp: number;
    team: TeamId;
    delta: number;
  }
  const flowEvents: FlowEvent[] = [];
  const gainGroups = new Map<number, CpEvent[]>();

  const maxTp = Math.min(state.tp, tpLimit);
  let prevTp = 0;

  rawLedger.forEach((raw, index) => {
    const errs: string[] = [];
    const balances: Record<TeamId, number> = { ...running };
    if (!isRecord(raw)) {
      errs.push("事件应为对象");
      const prefixed = errs.map((m) => `cpLedger[${index}]: ${m}`);
      errors.push(...prefixed);
      entries.push({ index, event: raw as CpEvent, ok: false, errors: errs, balances });
      return;
    }

    const teamValue = raw.team;
    const teamOk = typeof teamValue === "string" && teams.includes(teamValue);
    const team = teamOk ? (teamValue as TeamId) : null;
    if (!teamOk) errs.push(`未知阵营 ${String(teamValue)}`);

    const tpValue = raw.tp;
    const tpOk =
      typeof tpValue === "number" && Number.isInteger(tpValue) && tpValue >= 1 && tpValue <= maxTp;
    if (!tpOk) {
      if (maxTp >= 1) {
        errs.push(tpRangeError(state, params, maxTp, tpValue));
      } else {
        errs.push(`tp=${String(tpValue)} 非法：当前尚未进入 Turning Point（此时不应有 CP 流水）`);
      }
    }

    const reasonValue = raw.reason;
    const reasonOk =
      typeof reasonValue === "string" && (CP_REASONS as readonly string[]).includes(reasonValue);
    if (!reasonOk) errs.push(`未知 reason ${String(reasonValue)}`);

    const deltaValue = raw.delta;
    const deltaOk =
      typeof deltaValue === "number" &&
      Number.isFinite(deltaValue) &&
      Number.isInteger(deltaValue) &&
      deltaValue !== 0;
    if (!deltaOk) {
      errs.push(`delta 必须是非零整数（收到 ${String(deltaValue)}）`);
    } else if (reasonOk && !cpSignOk(reasonValue as CpReason, deltaValue as number)) {
      errs.push(`${String(reasonValue)} 的 delta 符号错误（收到 ${String(deltaValue)}）`);
    }

    if (tpOk) {
      if ((tpValue as number) < prevTp) {
        errs.push(`tp=${String(tpValue)} 违反时间顺序（前一条 tp=${prevTp}）`);
      }
      prevTp = Math.max(prevTp, tpValue as number);
    }

    if (team !== null && deltaOk) {
      const delta = deltaValue as number;
      const nextBalance = (running[team] ?? 0) + delta;
      running[team] = nextBalance;
      balances[team] = nextBalance;
      if (nextBalance < 0) errs.push(`${team} 余额不足（本条后 ${nextBalance}）`);
    }

    if (team !== null && deltaOk) {
      const tpNumber = tpValue as number;
      if (typeof tpNumber === "number" && Number.isInteger(tpNumber) && tpNumber >= 1 && tpNumber <= tpLimit) {
        flowEvents.push({ tp: tpNumber, team, delta: deltaValue as number });
      }
      if (
        reasonValue === "strategy_phase_gain" &&
        typeof tpNumber === "number" &&
        Number.isInteger(tpNumber) &&
        tpNumber >= 1 &&
        tpNumber <= maxTp
      ) {
        const list = gainGroups.get(tpNumber) ?? [];
        list.push({ tp: tpNumber, team, delta: deltaValue as number, reason: "strategy_phase_gain" });
        gainGroups.set(tpNumber, list);
      }
    }

    const prefixed = errs.map((m) => `cpLedger[${index}]: ${m}`);
    errors.push(...prefixed);
    entries.push({ index, event: raw as unknown as CpEvent, ok: errs.length === 0, errors: errs, balances });
  });

  // ---- 每个 TP 的 strategy_phase_gain 发放模式（[LR] p.1） ----
  const requiredThrough = state.phase === "game_end" ? state.tp : state.tp - 1;
  for (let tp = 1; tp <= tpLimit; tp++) {
    const gains = gainGroups.get(tp) ?? [];
    if (gains.length === 0) {
      if (tp <= requiredThrough) {
        errors.push(`cpLedger: TP${tp} 缺少 strategy_phase_gain 发放记录（该 TP 已结束，应由 choose_initiative 发放）`);
      }
      continue;
    }
    for (const team of teams) {
      const count = gains.filter((e) => e.team === team).length;
      if (count !== 1) {
        errors.push(`cpLedger: TP${tp} 的 strategy_phase_gain 在 ${team} 上应恰好 1 条，实际 ${count} 条`);
      }
    }
    const expected =
      tp === 1
        ? teams.map(() => params.firstStrategyPhaseCp)
        : [
            params.laterStrategyPhaseCp.withInitiative,
            ...teams.slice(1).map(() => params.laterStrategyPhaseCp.withoutInitiative),
          ];
    const actual = gains.map((e) => e.delta).sort((a, b) => a - b);
    const expectedSorted = [...expected].sort((a, b) => a - b);
    if (
      actual.length !== expectedSorted.length ||
      actual.some((value, i) => value !== expectedSorted[i])
    ) {
      errors.push(
        `cpLedger: TP${tp} 的 strategy_phase_gain 金额不符：应为 [${expectedSorted.join(", ")}]，实际 [${actual.join(", ")}]`,
      );
    }
  }

  // ---- 与当前 CP 对账 ----
  const actual: Record<TeamId, number> = {};
  const reconciled: Record<TeamId, number> = {};
  if (isRecord(state.cp)) {
    for (const key of Object.keys(state.cp)) {
      if (!teams.includes(key)) errors.push(`cp 含未知阵营 ${key}`);
    }
  } else {
    errors.push("cp 应为对象");
  }
  for (const team of teams) {
    reconciled[team] = running[team] ?? 0;
    const value = isRecord(state.cp) ? state.cp[team] : undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push(`cp.${team} 缺失或不是有限数值（收到 ${String(value)}）`);
      actual[team] = Number.NaN;
    } else {
      actual[team] = value;
      if (value !== reconciled[team]) {
        errors.push(
          `cp.${team}=${value} 与台账核对值 ${reconciled[team]}（开局 ${opening[team]} + 流水合计 ${reconciled[team]! - opening[team]!}）不符`,
        );
      }
    }
  }

  // ---- 累计获得 / 消耗与逐 TP 聚合 ----
  const gained: Record<TeamId, number> = {};
  const spent: Record<TeamId, number> = {};
  for (const team of teams) {
    gained[team] = 0;
    spent[team] = 0;
  }
  for (const ev of flowEvents) {
    if (ev.delta > 0) gained[ev.team] = (gained[ev.team] ?? 0) + ev.delta;
    else spent[ev.team] = (spent[ev.team] ?? 0) + -ev.delta;
  }

  const byTp: CpTpAudit[] = [];
  const curveBalances: Record<TeamId, number> = { ...opening };
  for (let tp = 1; tp <= tpLimit; tp++) {
    const flows: Record<TeamId, CpFlow> = {};
    for (const team of teams) flows[team] = { gained: 0, spent: 0, net: 0 };
    for (const ev of flowEvents) {
      if (ev.tp !== tp) continue;
      const flow = flows[ev.team]!;
      if (ev.delta > 0) flow.gained += ev.delta;
      else flow.spent += -ev.delta;
    }
    for (const team of teams) {
      const flow = flows[team]!;
      flow.net = flow.gained - flow.spent;
      curveBalances[team] = (curveBalances[team] ?? 0) + flow.net;
    }
    byTp.push({ tp, teams: flows, closing: { ...curveBalances } });
  }

  return {
    ok: errors.length === 0,
    errors,
    opening,
    actual,
    reconciled,
    gained,
    spent,
    entries,
    byTp,
  };
}

export interface VpEntryAudit {
  index: number;
  event: VpEvent;
  ok: boolean;
  errors: string[];
  /** 应用本条之后按流水重放的各阵营累计 VP。 */
  totals: Record<TeamId, number>;
}

export interface VpTpAudit {
  tp: number;
  /** 本 TP 各阵营新增 VP（只增不减）。 */
  delta: Record<TeamId, number>;
  /** 该 TP 结束时累计 VP。 */
  closing: Record<TeamId, number>;
}

export interface VpAudit {
  ok: boolean;
  errors: string[];
  opening: Record<TeamId, number>;
  actual: Record<TeamId, number>;
  reconciled: Record<TeamId, number>;
  entries: VpEntryAudit[];
  byTp: VpTpAudit[];
}

/**
 * 逐条核对 VP 台账并与当前 VP 对账（M3 验收；任务计分规则未接入，见 §14）。
 *
 * 检查项：每条 `tp` 为 1..min(state.tp, params.turningPoints)；`team` 为本局阵营；
 * `reason` 合法；`delta` 为正整数（VP 只增不减，v4 §4.3）；`tp` 不倒退；
 * `Σdelta === state.vp[team]`（开局 0）；`state.vp` 不含未知阵营。
 */
export function auditVpLedger(state: GameState, params: RuleParams = KT3_PARAMS): VpAudit {
  const teams = state.teams;
  const tpLimit = effectiveTpLimit(state, params);
  const opening: Record<TeamId, number> = {};
  const running: Record<TeamId, number> = {};
  for (const team of teams) {
    opening[team] = 0;
    running[team] = 0;
  }

  const errors: string[] = [];
  const entries: VpEntryAudit[] = [];
  const rawLedger: unknown[] = Array.isArray(state.vpLedger) ? state.vpLedger : [];
  if (!Array.isArray(state.vpLedger)) errors.push("vpLedger 应为数组");

  interface FlowEvent {
    tp: number;
    team: TeamId;
    delta: number;
  }
  const flowEvents: FlowEvent[] = [];
  const maxTp = Math.min(state.tp, tpLimit);
  let prevTp = 0;

  rawLedger.forEach((raw, index) => {
    const errs: string[] = [];
    const totals: Record<TeamId, number> = { ...running };
    if (!isRecord(raw)) {
      errs.push("事件应为对象");
      errors.push(...errs.map((m) => `vpLedger[${index}]: ${m}`));
      entries.push({ index, event: raw as VpEvent, ok: false, errors: errs, totals });
      return;
    }

    const teamValue = raw.team;
    const teamOk = typeof teamValue === "string" && teams.includes(teamValue);
    const team = teamOk ? (teamValue as TeamId) : null;
    if (!teamOk) errs.push(`未知阵营 ${String(teamValue)}`);

    const tpValue = raw.tp;
    const tpOk =
      typeof tpValue === "number" && Number.isInteger(tpValue) && tpValue >= 1 && tpValue <= maxTp;
    if (!tpOk) {
      if (maxTp >= 1) {
        errs.push(tpRangeError(state, params, maxTp, tpValue));
      } else {
        errs.push(`tp=${String(tpValue)} 非法：当前尚未进入 Turning Point（此时不应有 VP 流水）`);
      }
    }

    const reasonValue = raw.reason;
    const reasonOk =
      typeof reasonValue === "string" && (VP_REASONS as readonly string[]).includes(reasonValue);
    if (!reasonOk) errs.push(`未知 reason ${String(reasonValue)}`);

    const deltaValue = raw.delta;
    const deltaOk =
      typeof deltaValue === "number" &&
      Number.isFinite(deltaValue) &&
      Number.isInteger(deltaValue) &&
      deltaValue > 0;
    if (!deltaOk) errs.push(`VP 只增不减，delta 必须为正整数（收到 ${String(deltaValue)}）`);

    if (tpOk) {
      if ((tpValue as number) < prevTp) {
        errs.push(`tp=${String(tpValue)} 违反时间顺序（前一条 tp=${prevTp}）`);
      }
      prevTp = Math.max(prevTp, tpValue as number);
    }

    const deltaForTotals =
      typeof deltaValue === "number" && Number.isFinite(deltaValue) && Number.isInteger(deltaValue)
        ? deltaValue
        : null;
    if (team !== null && deltaForTotals !== null) {
      const nextTotal = (running[team] ?? 0) + deltaForTotals;
      running[team] = nextTotal;
      totals[team] = nextTotal;
      if (typeof tpValue === "number" && Number.isInteger(tpValue) && tpValue >= 1 && tpValue <= tpLimit) {
        flowEvents.push({ tp: tpValue, team, delta: deltaForTotals });
      }
    }

    const prefixed = errs.map((m) => `vpLedger[${index}]: ${m}`);
    errors.push(...prefixed);
    entries.push({ index, event: raw as unknown as VpEvent, ok: errs.length === 0, errors: errs, totals });
  });

  const actual: Record<TeamId, number> = {};
  const reconciled: Record<TeamId, number> = {};
  if (isRecord(state.vp)) {
    for (const key of Object.keys(state.vp)) {
      if (!teams.includes(key)) errors.push(`vp 含未知阵营 ${key}`);
    }
  } else {
    errors.push("vp 应为对象");
  }
  for (const team of teams) {
    reconciled[team] = running[team] ?? 0;
    const value = isRecord(state.vp) ? state.vp[team] : undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push(`vp.${team} 缺失或不是有限数值（收到 ${String(value)}）`);
      actual[team] = Number.NaN;
    } else {
      actual[team] = value;
      if (value !== reconciled[team]) {
        errors.push(
          `vp.${team}=${value} 与台账核对值 ${reconciled[team]}（开局 ${opening[team]} + 流水合计 ${reconciled[team]! - opening[team]!}）不符`,
        );
      }
    }
  }

  const byTp: VpTpAudit[] = [];
  const cumulative: Record<TeamId, number> = { ...opening };
  for (let tp = 1; tp <= tpLimit; tp++) {
    const delta: Record<TeamId, number> = {};
    for (const team of teams) delta[team] = 0;
    for (const ev of flowEvents) {
      if (ev.tp === tp) delta[ev.team] = (delta[ev.team] ?? 0) + ev.delta;
    }
    for (const team of teams) cumulative[team] = (cumulative[team] ?? 0) + delta[team]!;
    byTp.push({ tp, delta, closing: { ...cumulative } });
  }

  return {
    ok: errors.length === 0,
    errors,
    opening,
    actual,
    reconciled,
    entries,
    byTp,
  };
}

export interface ResultAudit {
  ok: boolean;
  errors: string[];
  result: BattleResult | null;
  /** 按当前终局 VP 计算出的期望结果（非 game_end 时为 null）。 */
  expected: BattleResult | null;
}

/**
 * 核对终局胜负：
 * - 非 `game_end` 阶段 `result` 必须为 null；
 * - `game_end` 阶段 `result` 必须存在，且与 `computeBattleResult(state)` 完全一致
 *   （口径为按终局 VP 比较、`basis: "vp_comparison"`，不是官方任务胜利规则，§14）。
 */
export function auditBattleResult(state: GameState): ResultAudit {
  const errors: string[] = [];
  if (state.phase !== "game_end") {
    if (state.result !== null) {
      errors.push(`result 仅允许在 phase === "game_end" 时存在（当前 phase=${state.phase}）`);
    }
    return { ok: errors.length === 0, errors, result: state.result ?? null, expected: null };
  }

  const terminal = state.eliminationRules === undefined || eliminationVerdict(state) !== null;
  const expected = terminal ? computeBattleResult(state) : null;
  const result = state.result;
  if (!isRecord(result)) {
    errors.push('phase === "game_end" 但 result 缺失或不是对象');
    return { ok: false, errors, result: null, expected };
  }
  if (expected === null) {
    errors.push("全灭决斗已进入 game_end，但双方仍有可行动干员");
    return { ok: false, errors, result: result as unknown as BattleResult, expected: null };
  }

  if (result.outcome !== expected.outcome) {
    errors.push(`result.outcome=${String(result.outcome)} 与按终局 VP 计算值 ${expected.outcome} 不符`);
  }
  if (result.winner !== expected.winner) {
    errors.push(`result.winner=${String(result.winner)} 与按终局 VP 计算值 ${String(expected.winner)} 不符`);
  }
  if (result.tp !== expected.tp) {
    errors.push(`result.tp=${String(result.tp)} 与 state.tp=${expected.tp} 不符`);
  }
  if (result.basis !== expected.basis) {
    errors.push(`result.basis=${String(result.basis)} 应为 ${expected.basis}`);
  }
  if (result.eliminationRuleVersion !== expected.eliminationRuleVersion) {
    errors.push(
      `result.eliminationRuleVersion=${String(result.eliminationRuleVersion)} 应为 ${String(expected.eliminationRuleVersion)}`,
    );
  }
  const resultVp = isRecord(result.vp) ? result.vp : {};
  for (const team of state.teams) {
    if (resultVp[team] !== expected.vp[team]) {
      errors.push(
        `result.vp.${team}=${String(resultVp[team])} 与 state.vp.${team}=${String(expected.vp[team])} 不符`,
      );
    }
  }
  for (const key of Object.keys(resultVp)) {
    if (!state.teams.includes(key)) errors.push(`result.vp 含未知阵营 ${key}`);
  }
  if (result.outcome === "draw" && result.winner !== null) {
    errors.push("平局时 result.winner 应为 null");
  }
  if (result.outcome === "win" && (typeof result.winner !== "string" || !state.teams.includes(result.winner))) {
    errors.push("胜负结果必须给出有效 winner");
  }

  return {
    ok: errors.length === 0,
    errors,
    result: result as unknown as BattleResult,
    expected,
  };
}

export interface StateAudit {
  ok: boolean;
  errors: string[];
  cp: CpAudit;
  vp: VpAudit;
  result: ResultAudit;
}

/** 整局审计：版本（N6）+ CP 台账 + VP 台账 + 终局胜负。快照导入也会调用它。 */
export function auditState(state: GameState, params: RuleParams = KT3_PARAMS): StateAudit {
  const errors: string[] = [];
  if (state.edition !== params.edition) {
    errors.push(`规则版本不符：state.edition=${String(state.edition)}，params.edition=${params.edition}`);
  }
  const cp = auditCpLedger(state, params);
  const vp = auditVpLedger(state, params);
  const result = auditBattleResult(state);
  errors.push(...cp.errors, ...vp.errors, ...result.errors);
  return { ok: errors.length === 0, errors, cp, vp, result };
}
