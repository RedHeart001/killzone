import { enumerateCandidates } from "../ai/candidates";
export type { CampaignBattleContext } from "../engine/types";
import {
  chooseAiAction,
  createAiTurnState,
  type AiChoice,
  type AiTurnState,
  type DecisionSource,
} from "../ai/driver";
import {
  LLM_WEIGHT_MAX,
  LLM_WEIGHT_MIN,
  assertTacticalSummarySafe,
  buildTacticalSummary,
  parseBoardIntentResult,
  type BoardIntentParseResult,
  type BoardIntentResult,
  type TacticalSummary,
} from "../ai/intent";
import { observe, perspectiveTeam, type OrderHistoryAction } from "../ai/observation";
import { DEFAULT_WEIGHTS, mergeWeights } from "../ai/utility";
import { createOpenPlayGame } from "../data/openPlay";
import { allowedApprovedOpsTacOpIds, createApprovedOpsGame, syntheticApprovedOpsRoster } from "../data/approvedOpsGame";
import { getApprovedOp } from "../data/approvedOps2026";
export { RULES as APPROVED_OPS_RULES, CRIT_OPS, KILL_OP, TAC_OPS, OPERATIONS, ACTION_DEFINITIONS, getApprovedOp, getActionDef, killThresholdsFor } from "../data/approvedOps2026";
import {
  DEFAULT_GAME_SEED,
  defaultOperativeLabel,
  defaultRosterForTeam,
} from "../data/defaultRosters";
import { AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS } from "../data/angelsOfDeath";
export { AOD_DATASHEETS } from "../data/angelsOfDeath";
export type { AngelOfDeathRole } from "../data/angelsOfDeath";
export {
  EXPEDITION_NODES, EXPEDITION_NODE_ORDER, armorForRoster, createExpeditionProfile,
  expeditionEnemyRoster, expeditionRank, loadoutDisplay, parseExpeditionProfile, planExpeditionBattle, returnToEntry, roleDisplay,
  setExpeditionPaint, settleExpeditionBattle, updateExpeditionRoster, visitExpeditionNode,
} from "../data/expedition";
export type { ExpeditionNodeId, ExpeditionOutcome, ExpeditionProfile } from "../data/expedition";
export { ARMOR_NAMES, EXPEDITION_RANKS, PAINT_NAMES, ROLE_ARMOR, rankAtXp, roleUnlockedAt } from "../data/expeditionRules";
export type { AstartesArmorClass } from "../data/expeditionRules";
import type { PloyKind } from "../data/team";
import { TEAM_CHAPTER_TACTICS, TEAM_REGISTRY } from "../data/teams";
import { normalizeChapterTactics, type Roster } from "../data/roster";
import { equipmentForTeam, MAX_EQUIPMENT_SELECTIONS } from "../data/equipment";
import { UNIVERSAL_PLOYS } from "../data/ploys";
import { exportRos, importRos } from "../data/ros";
import { exportRosz, importRosz, isZipArchive } from "../data/rosz";
import { accessPointWalls } from "../engine/access";
import {
  charge,
  commandReRoll,
  dash,
  deploy,
  effectiveMoveIn,
  fallBack,
  fight,
  finishMove,
  firefightPloy,
  heroicLeaderCombatDoctrine,
  infernalPact,
  onslaughtCharge,
  reposition,
  shoot,
  skipDevastatingOnslaught,
  strategicGambit,
  useTiltingShields,
} from "../engine/actions";
import { circleFitsOnBoard, pointOnBoard } from "../engine/board";
import { equipmentUsedThisTp, teamHasEquipment } from "../engine/equipment";
import { BOARD_EDGES, dropZonePolygon, type BoardEdge } from "../engine/dropZone";
import { eliminationCoverProfile, eliminationVisibilityRatio } from "../engine/eliminationArena";
export { eliminationRosterSurvivors, eliminationSurvivors } from "../engine/elimination";
import {
  actionCost,
  activationGate,
  aodCaptainInKillzone,
  aplRemaining,
  blockingWalls,
  commit,
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  effectiveApl,
  findOperative,
  inControlRange,
  inCover,
  isCounteractWindow,
  isDevastatingOnslaughtTarget,
  isVisible,
  legalActions,
  OBJECTIVE_MARKER_RADIUS_IN,
  overlapsAt,
  SHOCKWAVE_TOKEN,
} from "../engine/engine";
import { MARK_OF_CHAOS_KEYWORDS, markOfChaos } from "../engine/marks";
import { CHAPTER_TACTIC_IDS, tacticAllowsChargeInControlRange } from "../engine/chapterTactics";
import { KT3_PARAMS, type RuleParams } from "../engine/params";
import { appendStep, createReplay, createReplaySession, recordWeights, replayGame } from "../engine/replay";
import { buildReport, type BattleReport } from "../engine/report";
import { exportSnapshot, importSnapshot } from "../engine/snapshot";
import { stateHash } from "../engine/canonical";
import type {
  Action,
  ActionKind,
  ActionSpec,
  CampaignBattleContext,
  Context,
  EliminationArenaState,
  GameState,
  KillzoneEdge,
  MissionActionRuntime,
  MissionRuntimeRules,
  MissionVpConditionKind,
  MissionVpRule,
  ObjectiveState,
  Operative,
  Point,
  ReplayLog,
  ReplayStep,
  TeamId,
  Weights,
} from "../engine/types";
import {
  baseGap,
  circleFitsInZone,
  distance,
  pointInPolygon,
  visibilityRatio,
  type CoverGrade,
  type Obstacle,
} from "../geometry";

/**
 * 界面与引擎的唯一桥（M6，v4 §4.6「UI 与引擎之间只有 Action 一个入口」）。
 *
 * 架构约束（`tests/m6Architecture.test.ts` 静态断言）：
 * - `src/ui` 下除本文件外，任何模块都不得直接 import `src/engine/**` / `src/ai/**` / `src/data/**`；
 *   `src/app` 只能 import `src/ui/**` 与 Next/React 相关模块；
 * - 唯一改变对局状态的入口是 `applyAction(state, replay, action, params)`，它只调用引擎
 *   `commit(state, action, ctx)` 并把 `ReplayStep` 追加到回放；UI 不直接改 GameState、
 *   不调 Action 内部方法、不自己拼 Action 闭包；
 * - 其余导出全部是只读查询（合法动作列表、部署/移动落点预览、测距/视线/掩体、APL 余额等）。
 *   预览函数内部会调用引擎的正式动作工厂来构造候选 Action（仍走同一套 `activationGate` /
 *   `canExecute` 判定），但不会执行 apply，也不改任何状态。
 * - 界面上展示的所有规则数值都从这里拿到的引擎状态/参数派生，不在 UI 硬编码规则值。
 */

export type {
  Action,
  ActionKind,
  ActionSpec,
  BattleReport,
  GameState,
  KillzoneEdge,
  MissionActionRuntime,
  MissionRuntimeRules,
  MissionVpConditionKind,
  MissionVpRule,
  ObjectiveState,
  Operative,
  Point,
  ReplayLog,
  ReplayStep,
  RuleParams,
  TeamId,
  Weights,
};
export type { BoardEdge, CoverGrade };
export type { ApprovedOpsState } from "../engine/approvedOps";
export type { AiChoice, AiTurnState, DecisionSource };
export type { BoardIntentParseResult, BoardIntentResult, TacticalSummary };
export type { Roster };
export {
  BOARD_EDGES,
  DEFAULT_GAME_SEED,
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  KT3_PARAMS,
  OBJECTIVE_MARKER_RADIUS_IN,
  SHOCKWAVE_TOKEN,
  defaultOperativeLabel,
  isDevastatingOnslaughtTarget,
  onslaughtCharge,
  pointOnBoard,
  skipDevastatingOnslaught,
};

/** 默认队伍 id（无任务开放对战不选队伍时的双方）。 */
export const DEFAULT_TEAM_ID = "legionaries";

/** 可选队伍白名单（来自 TeamRegistry；Stage 41 界面按此列选项）。 */
export function availableTeamIds(): string[] {
  return Object.keys(TEAM_REGISTRY);
}

/** 队伍显示名（未知 id 回落 id 本身）。 */
export function teamDisplayName(teamId: string): string {
  if (Object.prototype.hasOwnProperty.call(TEAM_REGISTRY, teamId)) {
    return TEAM_REGISTRY[teamId]!.name;
  }
  return teamId;
}

/** 两队组合的简短说明（如「Legionaries vs Angels of Death」）。 */
export function matchTeamsLabel(alphaTeam: string, betaTeam: string): string {
  return `${teamDisplayName(alphaTeam)} vs ${teamDisplayName(betaTeam)}`;
}

export interface ChapterTacticChoice {
  id: string;
  /** 官方名（数据卡原文大写）。 */
  name: string;
  /** 官方原文。 */
  text: string;
  source: string;
  /** 是否已接入引擎（未接入项界面不提供选择）。 */
  implemented: boolean;
}

/** 某支队伍的 Chapter Tactics 选项表（来自数据层 `TEAM_CHAPTER_TACTICS`；没有则空数组）。 */
export function chapterTacticsForTeam(teamId: string): ChapterTacticChoice[] {
  const list = TEAM_CHAPTER_TACTICS[teamId];
  if (!list) return [];
  return list.map((t) => ({
    id: t.id,
    name: t.name,
    text: t.text,
    source: t.source,
    implemented: t.implemented,
  }));
}

/** 已接入引擎的 Chapter Tactic id 白名单（界面与校验共用）。 */
export function implementedChapterTacticIds(): string[] {
  return [...AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS];
}

/** Chapter Tactic 显示名（未知 id 回落 id 本身）。 */
export function chapterTacticName(tacticId: string): string {
  for (const list of Object.values(TEAM_CHAPTER_TACTICS)) {
    const found = list.find((t) => t.id === tacticId);
    if (found) return found.name;
  }
  return tacticId;
}

export interface EquipmentChoice {
  id: string;
  name: string;
  text: string;
  source: string;
  /** 是否已接入引擎（未接入项界面不提供选择）。 */
  implemented: boolean;
}

/**
 * 某侧默认军表是否含拥有 Chapter Veteran（[AOD] p.1–2）的干员（ASSAULT / INTERCESSOR SERGEANT）。
 * 界面据此决定是否显示「Chapter Veteran 额外战规」选择器。
 */
export function teamDefaultHasChapterVeteran(teamId: string, side: "alpha" | "beta"): boolean {
  if (!Object.prototype.hasOwnProperty.call(TEAM_REGISTRY, teamId)) return false;
  const team = TEAM_REGISTRY[teamId as keyof typeof TEAM_REGISTRY];
  if (!team) return false;
  const roster = defaultRosterForTeam(teamId, side);
  return roster.operatives.some((op) => {
    const ds = team.datasheets[op.role as keyof typeof team.datasheets] as
      | { abilities?: readonly string[] }
      | undefined;
    return ds?.abilities?.includes("chapter_veteran") === true;
  });
}

/** 某支队伍的装备选项表（来自数据层 Faction Equipment；没有则空数组）。 */
export function equipmentForTeamUI(teamId: string): EquipmentChoice[] {
  return equipmentForTeam(teamId).map((e) => ({
    id: e.id,
    name: e.name,
    text: e.text,
    source: e.source,
    implemented: e.implemented,
  }));
}

/** 每队可携带的装备选项上限（界面展示与选择校验共用）。 */
export function maxEquipmentSelections(): number {
  return MAX_EQUIPMENT_SELECTIONS;
}

/** 装备显示名（未知 id 回落 id 本身）。 */
export function equipmentName(equipmentId: string): string {
  const found = equipmentForTeam("angels_of_death").find((e) => e.id === equipmentId);
  return found ? found.name : equipmentId;
}

/** 队伍 ploy 的只读展示数据（来自数据层 `TeamDefinition.ploys`；成本仍由动作/参数派生）。 */
export interface TeamPloyChoice {
  id: string;
  name: string;
  kind: PloyKind;
  cpCost: number;
  phase: string;
  text: string;
  source: string;
  implemented: boolean;
  effects: string[];
}

/** 某支队伍登记的 ploy 列表（没有则空数组）。 */
export function ploysForTeam(teamId: string): TeamPloyChoice[] {
  const team = Object.prototype.hasOwnProperty.call(TEAM_REGISTRY, teamId)
    ? TEAM_REGISTRY[teamId]
    : undefined;
  if (!team?.ploys) return [];
  return team.ploys.map((ploy) => ({
    id: ploy.id,
    name: ploy.name,
    kind: ploy.kind,
    cpCost: ploy.cpCost,
    phase: ploy.phase,
    text: ploy.text,
    source: ploy.source,
    implemented: ploy.implemented,
    effects: [...ploy.effects],
  }));
}

/** 按 id 查队伍 ploy（未知队伍或 ploy 返回 null）。 */
export function findTeamPloy(teamId: string, ployId: string): TeamPloyChoice | null {
  return ploysForTeam(teamId).find((ploy) => ploy.id === ployId) ?? null;
}

/**
 * 界面显示用 ploy 名：已登记 ploy 用官方名；未接入效果的 ploy 显式标注，
 * 未登记 id（如旧夹具的 gambit-demo）回落 id 本身。
 */
export function ployDisplayName(teamId: string, ployId: string): string {
  const ploy =
    findTeamPloy(teamId, ployId) ??
    (() => {
      const universal = UNIVERSAL_PLOYS.find((p) => p.id === ployId);
      return universal
        ? {
            id: universal.id,
            name: universal.name,
            kind: universal.kind,
            cpCost: universal.cpCost,
            phase: universal.phase,
            text: universal.text,
            source: universal.source,
            implemented: universal.implemented,
            effects: [...universal.effects],
          }
        : null;
    })();
  if (!ploy) return ployId;
  return ploy.implemented ? ploy.name : `${ploy.name}（效果未接入）`;
}

/** 按对局状态把 alpha/beta 映射到队伍定义 id 后显示 ploy 名（界面唯一入口）。 */
export function ployDisplayNameForSide(state: GameState, side: string, ployId: string): string {
  if (side !== "alpha" && side !== "beta") return ployDisplayName("", ployId);
  const pair = inferTeamsFromState(state);
  return ployDisplayName(side === "alpha" ? pair.alphaTeam : pair.betaTeam, ployId);
}

/** 军表摘要（Stage 50：界面只读展示，不参与状态哈希）。 */
export interface RosterSummary {
  name: string;
  team: string;
  teamLabel: string;
  operativeCount: number;
  /** `.ros` 声明的点数；null = 未声明（不推算点数）。 */
  points: number | null;
}

export function summarizeRoster(roster: Roster<string>): RosterSummary {
  return {
    name: roster.name,
    team: roster.team,
    teamLabel: teamDisplayName(roster.team),
    operativeCount: roster.operatives.length,
    points: roster.points,
  };
}

/** 军表摘要的界面文案（点数未声明时明确写「点数未声明」，不推算点数）。 */
export function rosterSummaryText(summary: RosterSummary): string {
  const points = summary.points === null ? "点数未声明" : `${summary.points} 分`;
  return `${summary.name} · ${summary.teamLabel} · ${summary.operativeCount} 枚 · ${points}`;
}

export interface RosterImportSuccess {
  ok: true;
  /** 已通过校验与规范化（loadout 按数据卡顺序）的军表。 */
  roster: Roster<string>;
  summary: RosterSummary;
  source: "ros" | "rosz";
}

export interface RosterImportFailure {
  ok: false;
  error: string;
}

export type RosterFileResult = RosterImportSuccess | RosterImportFailure;

/**
 * 按文件内容 / 扩展名解析 `.ros`（XML）或 `.rosz`（ZIP）军表字节（Stage 50，§55）。
 * ZIP 头优先识别；否则 `.rosz` 后缀仍交给 `importRosz` 给出明确 ZIP 错误。
 * 解析错误转成 `{ ok: false, error }`，不抛异常（由控制器写中文日志）。
 */
export function importRosterFile(fileName: string, bytes: Uint8Array): RosterFileResult {
  try {
    const treatAsZip = isZipArchive(bytes) || /\.rosz$/i.test(fileName);
    const roster = treatAsZip
      ? importRosz(bytes)
      : importRos(new TextDecoder("utf-8").decode(bytes));
    return {
      ok: true,
      roster,
      summary: summarizeRoster(roster),
      source: treatAsZip ? "rosz" : "ros",
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** 导出 `.ros` 文本（确定性 XML；校验失败抛 `RosterValidationError`）。目前只支持 Legionaries。 */
export function exportRosterRosText(roster: Roster<string>): string {
  if (roster.team !== "legionaries") {
    throw new Error(
      `导出 .ros 目前只支持 Legionaries 军表（当前：${teamDisplayName(roster.team)}）`,
    );
  }
  return exportRos(roster as Roster);
}

/** 导出 `.rosz` ZIP 字节（确定性；校验失败抛 `RosterValidationError`）。目前只支持 Legionaries。 */
export function exportRosterRoszBytes(roster: Roster<string>): Uint8Array {
  if (roster.team !== "legionaries") {
    throw new Error(
      `导出 .rosz 目前只支持 Legionaries 军表（当前：${teamDisplayName(roster.team)}）`,
    );
  }
  return new Uint8Array(exportRosz(roster as Roster));
}

export interface SessionRosters {
  alpha: Roster<string>;
  beta: Roster<string>;
}

export interface UiGameSession {
  state: GameState;
  replay: ReplayLog;
  params: RuleParams;
  seed: string;
  /**
   * 对局初始状态（M9：战报伤害输出/存活统计与回放查看需要从中重放）。
   * 由 createUiGame 或导入快照时（可复现时）填充；缺省时退化为只读终局快照口径。
   */
  initial?: GameState;
  /**
   * 建立本会话时使用的双方军表（Stage 50，§55）：只存界面会话，不写入 GameState/快照/回放；
   * 用于「导出当前军表」。由快照恢复时会话没有该字段（无法反推军表定义）。
   */
  rosters?: SessionRosters;
}

/** Alpha / Beta 两侧队伍 id（Stage 41 队伍选择；只存界面状态，不写入 GameState/快照/回放）。 */
export interface TeamPair {
  alphaTeam: string;
  betaTeam: string;
}

/**
 * 按快照内干员推断两侧队伍（Stage 41）：用于导入快照后重建 `initial` 与回填队伍选择。
 * 只看公开的 `keywords`（ANGEL OF DEATH / LEGIONARY）；推不出时返回默认队伍。
 */
export function inferTeamsFromState(state: GameState): TeamPair {
  const teamOf = (side: "alpha" | "beta"): string => {
    const ops = state.operatives.filter((o) => o.team === side);
    if (ops.length === 0) return DEFAULT_TEAM_ID;
    const first = ops[0]!;
    if (first.keywords.includes("ANGEL OF DEATH")) return "angels_of_death";
    if (first.keywords.includes("LEGIONARY")) return "legionaries";
    return DEFAULT_TEAM_ID;
  };
  return { alphaTeam: teamOf("alpha"), betaTeam: teamOf("beta") };
}

/**
 * 按快照内干员推断两侧已选的 Chapter Tactics（Stage 43）：
 * 取该侧第一名带 `chapterTactics` 的干员（同侧干员共享同一组选择）；推不出则为空数组。
 */
export function inferChapterTacticsFromState(state: GameState): {
  alphaChapterTactics: string[];
  betaChapterTactics: string[];
} {
  const ofSide = (side: "alpha" | "beta"): string[] => {
    const withTactics = state.operatives.filter(
      (o) => o.team === side && o.chapterTactics !== undefined && o.chapterTactics.length > 0,
    );
    if (withTactics.length === 0) return [];
    // Chapter Veteran（Stage 67 §73）军士会多带一项额外战规：队伍主/副取不带额外项者的列表，
    // 避免把第三项误当作战前选择的 Chapter Tactics。
    const typical = withTactics.find((o) => (o.chapterTactics?.length ?? 0) <= 2);
    if (typical?.chapterTactics) return [...typical.chapterTactics];
    const first = withTactics[0]!.chapterTactics!;
    return first.filter((t) => withTactics.every((o) => o.chapterTactics!.includes(t)));
  };
  return { alphaChapterTactics: ofSide("alpha"), betaChapterTactics: ofSide("beta") };
}

export interface CreateUiGameOptions {
  /** 战前装备选择（Stage 66 §72；仅对应队伍可用的 Faction Equipment 可填）。 */
  alphaEquipment?: readonly string[];
  betaEquipment?: readonly string[];
  seed?: string;
  params?: RuleParams;
  /** Alpha 侧队伍 id（缺省 "legionaries"；Stage 41 队伍选择）。 */
  alphaTeam?: string;
  /** Beta 侧队伍 id（缺省 "legionaries"；Stage 41 队伍选择）。 */
  betaTeam?: string;
  /** Alpha 侧 Chapter Tactics（Stage 43；仅对 Angels of Death 生效，缺省 = 未选）。 */
  alphaChapterTactics?: readonly string[];
  /** Beta 侧 Chapter Tactics（Stage 43；仅对 Angels of Death 生效，缺省 = 未选）。 */
  betaChapterTactics?: readonly string[];
  /** Alpha 侧 Chapter Veteran 额外战规（Stage 67 §73；仅对含 Chapter Veteran 干员的 AOD 军表生效）。 */
  alphaVeteranTactic?: string;
  /** Beta 侧 Chapter Veteran 额外战规（Stage 67 §73）。 */
  betaVeteranTactic?: string;
  /** Alpha 侧自定义军表（Stage 50：`.ros/.rosz` 导入；缺省 = 对应队伍默认军表）。 */
  alphaRoster?: Roster<string>;
  /** Beta 侧自定义军表（Stage 50：`.ros/.rosz` 导入；缺省 = 对应队伍默认军表）。 */
  betaRoster?: Roster<string>;
  /** 可选、显式开启的全灭决斗规则版本；省略时保持旧开放对战原样（含默认 4 TP）。 */
  eliminationRules?: { version: 1 };
  /** ★仅全灭决斗：内嵌决斗场；省略由 createOpenPlayGame 使用中立决斗场。旧模式不能带。 */
  eliminationArena?: EliminationArenaState;
  /** 远征全灭决斗的固化来源；省略时不写 state.campaign。 */
  campaign?: CampaignBattleContext;
}

/** 建立一局无任务开放对战（默认双方 Legionaries 军表）与空回放日志。 */
export function createUiGame(options: CreateUiGameOptions = {}): UiGameSession {
  const params = options.params ?? KT3_PARAMS;
  const seed = options.seed === undefined ? DEFAULT_GAME_SEED : options.seed.trim();
  if (seed === "") {
    throw new Error("随机种子不能为空（N2：同种子可复现）");
  }
  const alphaTeam = options.alphaTeam ?? DEFAULT_TEAM_ID;
  const betaTeam = options.betaTeam ?? DEFAULT_TEAM_ID;
  if (!Object.prototype.hasOwnProperty.call(TEAM_REGISTRY, alphaTeam)) {
    throw new Error(`未知队伍：${alphaTeam}（可选：${availableTeamIds().join(", ")}）`);
  }
  if (!Object.prototype.hasOwnProperty.call(TEAM_REGISTRY, betaTeam)) {
    throw new Error(`未知队伍：${betaTeam}（可选：${availableTeamIds().join(", ")}）`);
  }
  const alphaTactics =
    options.alphaChapterTactics === undefined ? [] : normalizeChapterTactics(options.alphaChapterTactics);
  const betaTactics =
    options.betaChapterTactics === undefined ? [] : normalizeChapterTactics(options.betaChapterTactics);
  const alphaRoster =
    options.alphaRoster ??
    defaultRosterForTeam(alphaTeam, "alpha", alphaTactics, options.alphaVeteranTactic ?? "");
  const betaRoster =
    options.betaRoster ??
    defaultRosterForTeam(betaTeam, "beta", betaTactics, options.betaVeteranTactic ?? "");
  if (alphaRoster.team !== alphaTeam) {
    throw new Error(
      `Alpha 自定义军表属于 ${teamDisplayName(alphaRoster.team)}，与所选队伍 ${teamDisplayName(alphaTeam)} 不一致`,
    );
  }
  if (betaRoster.team !== betaTeam) {
    throw new Error(
      `Beta 自定义军表属于 ${teamDisplayName(betaRoster.team)}，与所选队伍 ${teamDisplayName(betaTeam)} 不一致`,
    );
  }
  const state = createOpenPlayGame({
    seed,
    alpha: alphaRoster,
    beta: betaRoster,
    params,
    ...(options.alphaEquipment !== undefined || options.betaEquipment !== undefined
      ? {
          equipment: {
            ...(options.alphaEquipment !== undefined
              ? { alpha: options.alphaEquipment }
              : {}),
            ...(options.betaEquipment !== undefined ? { beta: options.betaEquipment } : {}),
          },
        }
      : {}),
    ...(options.eliminationRules !== undefined ? { eliminationRules: options.eliminationRules } : {}),
    ...(options.eliminationArena !== undefined ? { eliminationArena: options.eliminationArena } : {}),
    ...(options.campaign !== undefined ? { campaign: options.campaign } : {}),
  });
  const replay = createReplay(seed, params.edition);
  return { state, replay, params, seed, initial: state, rosters: { alpha: alphaRoster, beta: betaRoster } };
}

/** UI 展示用名称查询；未登记的编号原样显示，不静默伪装成已实现卡牌。 */
export function approvedOpsTitle(opId: string | null | undefined): string {
  return opId ? (getApprovedOp(opId)?.title ?? opId) : "—";
}

/** Approved Ops 合成试验场（非官方地图）：调用数据层合成夹具，不写入生产任务注册表。 */
export interface CreateApprovedOpsUiGameOptions {
  seed?: string;
  critOpId?: string;
  alphaTacOpId?: string;
  betaTacOpId?: string;
}

export function createApprovedOpsUiGame(options: CreateApprovedOpsUiGameOptions = {}): UiGameSession {
  const seed = (options.seed ?? "ao-synthetic-demo").trim();
  if (seed === "") throw new Error("随机种子不能为空（N2：同种子可复现）");
  const params = KT3_PARAMS;
  const alpha = syntheticApprovedOpsRoster("alpha");
  const beta = syntheticApprovedOpsRoster("beta");
  const allowed = allowedApprovedOpsTacOpIds(alpha, beta);
  const alphaTacOpId = options.alphaTacOpId ?? allowed.alpha[0] ?? "";
  const betaTacOpId = options.betaTacOpId ?? allowed.beta.find((id) => id !== (allowed.alpha[0] ?? "")) ?? allowed.beta[0] ?? "";
  const state = createApprovedOpsGame({
    seed, alpha, beta, params,
    critOpId: options.critOpId ?? "OP-CRIT-2026-01",
    alphaTacOpId, betaTacOpId,
  });
  // 此入口就是双方的秘密选卡屏：将表单实际选定的卡写入内核，避免界面展示与实际选择不一致。
  // 默认内核工厂仍从 null 开始并逐步执行 setup_choose_tac，供 API/内核测试覆盖该流程。
  state.approvedOps!.teams.alpha!.tacOpId = alphaTacOpId;
  state.approvedOps!.teams.beta!.tacOpId = betaTacOpId;
  state.approvedOps!.flow = "setup_roll";
  const replay = createReplay(seed, params.edition);
  return { state, replay, params, seed, initial: state, rosters: { alpha, beta } };
}

/**
 * 数据层已登记的 ploy 候选（UI 用；AI 候选枚举器保持不生成 ploy 动作，旧 AI 对局不变）。
 * - Strategy 轮次：activeTeam 的未用 strategy ploy（每个 STRATEGIC GAMBIT 每 TP 限一次）；
 * - Firefight 子阶段：双方未用的 firefight ploy（除 Command Re-roll 外每种每 TP 限一次）；
 *   MALIGNANT AURA 不生成独立 ploy，而为当前激活的 LEGIONARY NURGLE 干员追加 Shoot 变体。
 * 是否合法（CP、阶段、轮次）仍交给引擎 `legalActions` 的同一套闸门判定。
 */
function ployCandidates(state: GameState, params: RuleParams): Action[] {
  if (state.phase !== "turning_point") return [];
  const pair = inferTeamsFromState(state);
  const teamDefOf = (team: TeamId): string => (team === "alpha" ? pair.alphaTeam : pair.betaTeam);
  const out: Action[] = [];
  if (state.subPhase === "strategy" && state.strategyStep === "gambits") {
    const team = state.activeTeam;
    if (team !== null) {
      const used = state.gambitsUsed[team] ?? [];
      for (const ploy of ploysForTeam(teamDefOf(team))) {
        if (ploy.kind !== "strategy" || !ploy.implemented || used.includes(ploy.id)) continue;
        if (ploy.id === "combat_doctrine") {
          // COMBAT DOCTRINE（[AOD] p.6，Stage 64 §70）：三种 Doctrine 各一条候选。
          for (const doctrine of ["devastator", "tactical", "assault"] as const) {
            out.push(
              strategicGambit(team, ploy.id, params, {
                id: `rule:gambit:${team}:combat_doctrine:${doctrine}`,
                doctrine,
              }),
            );
          }
        } else if (ploy.id === "adaptive_tactics") {
          // ADAPTIVE TACTICS：改选副 Chapter Tactic（原战规 × 其他未持有战规）。
          const teamOps = state.operatives.filter(
            (o) => o.team === team && o.keywords.includes("ANGEL OF DEATH"),
          );
          const tactics = [
            ...new Set(teamOps.flatMap((o) => o.chapterTactics ?? [])),
          ];
          const others = CHAPTER_TACTIC_IDS.filter((id) => !tactics.includes(id));
          const eligibleFrom = tactics.filter((id) =>
            teamOps.some(
              (o) => (o.chapterTactics ?? []).includes(id) && (o.chapterTactics ?? []).length >= 2,
            ),
          );
          for (const from of eligibleFrom) {
            for (const to of others) {
              out.push(
                strategicGambit(team, ploy.id, params, {
                  id: `rule:gambit:${team}:adaptive_tactics:${from}:${to}`,
                  tacticFrom: from,
                  tacticTo: to,
                }),
              );
            }
          }
        } else {
          out.push(strategicGambit(team, ploy.id, params));
        }
      }
    }
  } else if (state.subPhase === "firefight") {
    // 掷骰响应窗口（Command Re-roll，Stage 61 §66）：为轮到的阵营生成对其可重掷骰子的候选；
    // 放弃候选由 AI enumerateCandidates（pass_command_reroll）提供；合法性与 CP 由引擎闸门过滤。
    if (state.pendingTiltingShields !== undefined) {
      // TILTING SHIELDS（[AOD] p.8, p.10）：为轮到的阵营提供「使用」候选；放弃候选由 AI/候选枚举器提供。
      const team = state.pendingTiltingShields.turn;
      out.push(useTiltingShields(team, `rule:useTiltingShields:${team}`));
      return out;
    }
    if (state.pendingRollWindow !== undefined) {
      const window = state.pendingRollWindow;
      const team = window.turn;
      const pool: "attack" | "defence" = window.kind === "shoot_defence" ? "defence" : "attack";
      const dice =
        window.kind === "shoot_attack"
          ? window.attackPool.dice
          : window.kind === "shoot_defence"
            ? window.defencePool.dice
            : team === window.attackerTeam
              ? window.attackerPool.dice
              : window.defenderPool.dice;
      dice.forEach((die, index) => {
        if (!die.rerolled && die.converted !== true) {
          out.push(commandReRoll(team, params, pool, index, `rule:commandReRoll:${team}:${pool}:${index}`));
        }
      });
      // TRANSHUMAN PHYSIOLOGY（[AOD] p.7，Stage 63 §69）：防御骰窗口内为防守方 AOD 追加候选；
      // 触发条件 / CP / 每 TP 一次由引擎同一套闸门过滤。
      if (window.kind === "shoot_defence") {
        const target = state.operatives.find((o) => o.id === window.targetId);
        if (
          target?.keywords.includes("ANGEL OF DEATH") &&
          !(state.firefightPloysUsed?.[team] ?? []).includes("transhuman_physiology")
        ) {
          out.push(firefightPloy(team, "transhuman_physiology", params));
        }
      }
      return out;
    }
    if (state.pendingWrathOfVengeance !== undefined) {
      const pending = state.pendingWrathOfVengeance;
      if (!(state.firefightPloysUsed?.[pending.team] ?? []).includes("wrath_of_vengeance")) {
        out.push(firefightPloy(pending.team, "wrath_of_vengeance", params));
      }
      return out;
    }
    if (state.pendingUnendingBloodshed !== undefined) {
      const pending = state.pendingUnendingBloodshed;
      const isAttacker = pending.operativeId === pending.attackerId;
      const normals = isAttacker ? pending.attackerNormals : pending.defenderNormals;
      const criticals = isAttacker ? pending.attackerCriticals : pending.defenderCriticals;
      if (!(state.firefightPloysUsed?.[pending.team] ?? []).includes("unending_bloodshed")) {
        if (normals > 0) {
          out.push(
            firefightPloy(pending.team, "unending_bloodshed", params, { success: "normal" }),
          );
        }
        if (criticals > 0) {
          out.push(
            firefightPloy(pending.team, "unending_bloodshed", params, { success: "critical" }),
          );
        }
      }
      return out;
    }
    // HEROIC LEADER（[AOD] p.1, p.10，Stage 67）选项 2：激活友方 AOD 干员（尚未执行任何动作）时，
    // 可由战场上的 Captain 使用 Combat Doctrine（正常付 CP）。条件合法性由引擎同一套闸门过滤；AI 不生成。
    if (
      state.guardWindow === null &&
      state.pendingMove === null &&
      !state.counteracting &&
      state.activeTeam !== null &&
      state.activeOperativeId !== null
    ) {
      const team = state.activeTeam;
      const activeOp = findOperative(state, state.activeOperativeId);
      if (
        activeOp &&
        activeOp.team === team &&
        activeOp.keywords.includes("ANGEL OF DEATH") &&
        activeOp.activationStarted &&
        activeOp.activationState === "ready" &&
        activeOp.actionsUsed.size === 0 &&
        activeOp.aplSpent === 0 &&
        activeOp.weaponsUsed.length === 0 &&
        !(state.gambitsUsed[team] ?? []).includes("combat_doctrine") &&
        state.heroicLeaderUsedThisTp?.[team] === undefined &&
        aodCaptainInKillzone(state, team) !== undefined
      ) {
        for (const doctrine of ["devastator", "tactical", "assault"] as const) {
          out.push(
            heroicLeaderCombatDoctrine(
              team,
              doctrine,
              params,
              `rule:heroicLeaderCombatDoctrine:${team}:${doctrine}`,
            ),
          );
        }
      }
    }
    for (const team of state.teams) {
      const used = state.firefightPloysUsed?.[team] ?? [];
      for (const ploy of ploysForTeam(teamDefOf(team))) {
        if (ploy.kind !== "firefight" || !ploy.implemented || used.includes(ploy.id)) continue;
        // Malignant Aura 的原文时点是 Shoot 选目标时：只生成 Shoot 变体，不生成独立 ploy。
        // Shock Assault 只在 Charge 后的 Fight 动作生成变体，不生成独立 ploy。
        // Unending Bloodshed 只在失能前响应窗口由上面生成带成功骰的候选。
        if (
          ploy.id === "malignant_aura" ||
          ploy.id === "shock_assault" ||
          ploy.id === "unending_bloodshed" ||
          ploy.id === "wrath_of_vengeance"
        ) {
          continue;
        }
        if (ploy.id === "adjust_doctrine") {
          // ADJUST DOCTRINE（[AOD] p.6，Stage 64 §70）：改选为其它 Doctrine 的候选；
          // 是否可用（已用 Combat Doctrine / 当前激活者为 AOD / 未用过等）由引擎闸门判定。
          const current = state.combatDoctrine?.[team];
          for (const doctrine of ["devastator", "tactical", "assault"] as const) {
            if (doctrine === current) continue;
            out.push(
              firefightPloy(team, ploy.id, params, {
                id: `rule:firefight:${team}:adjust_doctrine:${doctrine}`,
                doctrine,
              }),
            );
          }
        } else if (ploy.id === "sickening_captivation") {
          // 每个可能的敌方目标一个候选；可见性、4″ 距离与 SLAANESH 激活窗口由引擎过滤。
          const targets = state.operatives
            .filter((o) => o.team !== team && o.deployed && o.woundsCurrent > 0)
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
          for (const target of targets) {
            out.push(firefightPloy(team, ploy.id, params, { targetId: target.id }));
          }
        } else {
          out.push(firefightPloy(team, ploy.id, params));
        }
      }
    }
    const active =
      state.activeOperativeId !== null ? findOperative(state, state.activeOperativeId) : undefined;
    // MALIGNANT AURA（[LG] p.8, Stage 58 §63）：为当前激活/反制中的 NURGLE 干员
    // 追加与普通 Shoot 并存的带光环选项（每个目标 × 每件远程武器各一条）。
    // 是否可 Shoot、可见性、反制 AP、CP 与每 TP 一次仍由引擎同一套闸门过滤。
    if (
      active &&
      state.guardWindow === null &&
      state.pendingMove === null &&
      active.keywords.includes("LEGIONARY") &&
      active.keywords.includes("NURGLE") &&
      !(state.firefightPloysUsed?.[active.team] ?? []).includes("malignant_aura")
    ) {
      const targets = state.operatives
        .filter((o) => o.team !== active.team && o.deployed && o.woundsCurrent > 0)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const target of targets) {
        for (const weapon of active.weapons) {
          if (weapon.kind !== "ranged") continue;
          out.push(
            shoot(active.id, target.id, params, `rule:malignantAura:${active.id}:${target.id}:${weapon.id}`, {
              weaponId: weapon.id,
              malignantAura: true,
            }),
          );
        }
      }
    }
    // AUSPEX（[AOD] p.8，Stage 66 补齐）：为当前激活/反制中的 ANGEL OF DEATH 干员追加 Shoot 变体
    // （每个目标 × 远程武器各一条）；装备、每 TP 一次与触发时点由引擎同一套闸门过滤。AI 不生成该变体。
    if (
      active &&
      state.guardWindow === null &&
      state.pendingMove === null &&
      active.keywords.includes("ANGEL OF DEATH") &&
      teamHasEquipment(state, active.team, "auspex") &&
      !equipmentUsedThisTp(state, active.team, "auspex")
    ) {
      const targets = state.operatives
        .filter((o) => o.team !== active.team && o.deployed && o.woundsCurrent > 0)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const target of targets) {
        for (const weapon of active.weapons) {
          if (weapon.kind !== "ranged") continue;
          out.push(
            shoot(active.id, target.id, params, `rule:auspex:${active.id}:${target.id}:${weapon.id}`, {
              weaponId: weapon.id,
              auspex: true,
            }),
          );
        }
      }
    }
    // SHOCK ASSAULT（[AOD] p.7, Stage 60 §65）：本次激活已 Charge 的 ANGEL OF DEATH 干员
    // 在 Fight 时追加带变体选项（每个 control range 内敌方目标 × 双方近战武器各一条）。
    // 触发条件、CP、每 TP 一次与失能前窗口仍由引擎同一套闸门过滤；AI 不生成该变体。
    if (
      active &&
      state.guardWindow === null &&
      state.pendingMove === null &&
      !state.counteracting &&
      active.keywords.includes("ANGEL OF DEATH") &&
      active.actionsUsed.has("charge") &&
      !(state.firefightPloysUsed?.[active.team] ?? []).includes("shock_assault")
    ) {
      const targets = state.operatives
        .filter((o) => o.team !== active.team && o.deployed && o.woundsCurrent > 0)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const target of targets) {
        const defenderMelee = target.weapons.filter((w) => w.kind === "melee");
        for (const attackerWeapon of active.weapons) {
          if (attackerWeapon.kind !== "melee") continue;
          for (const defenderWeapon of defenderMelee) {
            out.push(
              fight(
                active.id,
                target.id,
                params,
                `rule:shockAssault:${active.id}:${target.id}:${attackerWeapon.id}:${defenderWeapon.id}`,
                {
                  weaponId: attackerWeapon.id,
                  defenderWeaponId: defenderWeapon.id,
                  shockAssault: true,
                },
              ),
            );
          }
        }
      }
    }
    // Infernal Pact（[LG] p.3, p.11）：当前激活的 LEGIONARY WARRIOR 可改 Mark。
    // 激活开始窗口、每队每场一次与 Mutability 的 WARRIOR 本 TP 锁交给引擎闸门过滤。
    if (
      active &&
      active.keywords.includes("LEGIONARY") &&
      active.keywords.includes("WARRIOR") &&
      state.infernalPactUsed?.[active.team] !== true &&
      active.marksLockedThisTp !== true
    ) {
      const current = markOfChaos(active);
      for (const mark of MARK_OF_CHAOS_KEYWORDS) {
        if (mark === current) continue;
        out.push(infernalPact(active.id, mark));
      }
    }
  }
  return out;
}

/** 当前状态下引擎过滤后的合法动作（人类与 AI 共用同一套引擎闸门，AI 候选枚举器只做候选）。 */
export function legalActionsFor(state: GameState, params: RuleParams): Action[] {
  const ctx: Context = { params };
  return legalActions(
    [...enumerateCandidates(state, params), ...ployCandidates(state, params)],
    state,
    ctx,
  );
}

export interface ApplyActionResult {
  ok: boolean;
  state: GameState;
  replay: ReplayLog;
  reason?: "illegal" | "aborted";
  detail?: string;
}

/**
 * UI 唯一的对局状态写入口：只接受 `Action`，交给引擎 `commit` 判定并执行；
 * 成功才返回新状态并追加回放步，失败原样返回状态与回放（不扣成本、不改哈希）。
 * 回放日志按不可变方式复制，Zustand/React 的状态比较不会漏掉更新。
 */
export function applyAction(
  state: GameState,
  replay: ReplayLog,
  action: Action,
  params: RuleParams,
): ApplyActionResult {
  const ctx: Context = { params };
  const result = commit(state, action, ctx);
  if (!result.ok) {
    return {
      ok: false,
      state,
      replay,
      reason: result.reason,
      detail: result.detail,
    };
  }
  const nextReplay: ReplayLog = {
    ...replay,
    steps: [...replay.steps],
    llmWeights: { ...replay.llmWeights },
  };
  appendStep(nextReplay, result.step);
  return { ok: true, state: result.state, replay: nextReplay };
}

/** 动作的实际成本（含 Breach 减费等动态成本，供 UI 显示）。 */
export function actionCostFor(action: Action, state: GameState, params: RuleParams): { ap: number; cp?: number } {
  return actionCost(action, state, params);
}

/** 生效 Move（含 Injured 惩罚与任务每 TP 修正），供移动范围高亮使用。 */
export function effectiveMoveFor(op: Operative, params: RuleParams, state?: GameState): number {
  return effectiveMoveIn(op, params, state);
}

/** 当前是否可以在反击（counteract）窗口里行动（只读派生，直接复用引擎同口径判定）。 */
export function inCounteractWindow(state: GameState): boolean {
  return state.activeTeam !== null && isCounteractWindow(state, state.activeTeam);
}

// ---------------------------------------------------------------------------
// 只读查询：部署落点预览 / 移动落点预览
// ---------------------------------------------------------------------------

export interface ActionPreview {
  /** 预览用的落点（保留两位小数）。 */
  point: Point;
  legal: boolean;
  /** 合法时是可直接 dispatch 的 Action；不合法为 null。 */
  action: Action | null;
  reason: string | null;
}

export type DeployPreview = ActionPreview;

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * 拖动/悬停时的实时部署合法性：在目标点构造一个 `deploy` Action（仍走 Action 入口），
 * 用引擎闸门与动作自身 `canExecute` 判定；不修改任何状态。
 */
export function previewDeploy(
  state: GameState,
  opId: string,
  to: Point,
  params: RuleParams,
): DeployPreview {
  const point = { x: round2(to.x), y: round2(to.y) };
  const op = findOperative(state, opId);
  if (!op) {
    return { point, legal: false, action: null, reason: `找不到干员 ${opId}` };
  }
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) {
    return { point, legal: false, action: null, reason: "落点坐标非法" };
  }
  const action = deploy(opId, point, `ui:deploy:${opId}:${point.x.toFixed(2)},${point.y.toFixed(2)}`);
  const ctx: Context = { params };
  const gate = activationGate(state, action, params);
  if (gate !== null) {
    return { point, legal: false, action: null, reason: gate };
  }
  if (action.canExecute(state, ctx)) {
    return { point, legal: true, action, reason: null };
  }
  const zone = state.dropZones[op.team];
  if (!zone) {
    return { point, legal: false, action: null, reason: "尚未选择部署区" };
  }
  if (!pointOnBoard(point, params)) {
    return { point, legal: false, action: null, reason: "落点超出棋盘范围" };
  }
  if (!circleFitsOnBoard(point, op.baseRadius, params)) {
    return { point, legal: false, action: null, reason: "基座超出棋盘边界" };
  }
  if (!circleFitsInZone({ position: point, baseRadius: op.baseRadius }, zone, params.deployEdgeBufferIn)) {
    return { point, legal: false, action: null, reason: "基座必须完全位于己方部署区内" };
  }
  if (overlapsAt(state, op.id, point, op.baseRadius)) {
    return { point, legal: false, action: null, reason: "与其他干员基座重叠" };
  }
  return { point, legal: false, action: null, reason: "该落点不满足部署条件" };
}

export type MovePreviewKind =
  | "reposition"
  | "dash"
  | "fall_back"
  | "charge"
  | "finish_move"
  | "onslaught_charge";

export interface MovePreview extends ActionPreview {
  kind: MovePreviewKind;
}

const MOVE_LABELS: Record<MovePreviewKind, string> = {
  reposition: "移动",
  dash: "冲刺",
  fall_back: "后撤",
  charge: "冲锋",
  finish_move: "完成移动",
  onslaught_charge: "Devastating Onslaught 冲锋",
};

function enemyControlRangeAt(
  state: GameState,
  op: Operative,
  point: Point,
  params: RuleParams,
): Operative[] {
  const moved: Operative = { ...op, position: point };
  return state.operatives.filter(
    (enemy) =>
      enemy.team !== op.team &&
      enemy.deployed &&
      enemy.woundsCurrent > 0 &&
      inControlRange({ ...state, operatives: [moved, enemy] }, moved, enemy, params.controlRangeIn),
  );
}

function buildMoveAction(
  opId: string,
  kind: MovePreviewKind,
  point: Point,
  params: RuleParams,
  targetId?: string | null,
): Action {
  const suffix = `${opId}:${point.x.toFixed(2)},${point.y.toFixed(2)}`;
  switch (kind) {
    case "reposition":
      return reposition(opId, point, params, `ui:reposition:${suffix}`);
    case "dash":
      return dash(opId, point, params, `ui:dash:${suffix}`);
    case "fall_back":
      return fallBack(opId, point, params, `ui:fallBack:${suffix}`);
    case "charge":
      return charge(opId, point, params, `ui:charge:${suffix}`);
    case "finish_move":
      return finishMove(opId, point, `ui:finishMove:${suffix}`);
    case "onslaught_charge":
      return onslaughtCharge(
        opId,
        targetId ?? "",
        point,
        params,
        `ui:onslaughtCharge:${suffix}:${targetId ?? ""}`,
      );
  }
}

function moveCapFor(
  state: GameState,
  op: Operative,
  kind: MovePreviewKind,
  params: RuleParams,
): number {
  if (kind === "onslaught_charge") return DEVASTATING_ONSLAUGHT_RANGE_IN;
  const move = effectiveMoveIn(op, params, state);
  let base: number;
  switch (kind) {
    case "reposition":
    case "fall_back":
      base = move;
      break;
    case "dash":
      base = Math.min(move, params.dashCapIn);
      break;
    case "charge":
      base = move + params.chargeBonusIn;
      break;
    case "finish_move":
      base = state.pendingMove
        ? Math.max(0, state.pendingMove.allowanceIn - state.pendingMove.movedIn)
        : 0;
      break;
  }
  if (state.counteracting && kind !== "finish_move") {
    return Math.min(base, params.counteract.moveCapIn);
  }
  return base;
}

/**
 * 拖动/悬停时的实时移动落点合法性（Reposition / Dash / Fall Back / Charge / finish_move）。
 * 与 `previewDeploy` 一样只构造正式 Action 并用引擎闸门、canExecute 与几何条件判定，不写状态。
 */
export function previewMove(
  state: GameState,
  actorId: string,
  kind: MovePreviewKind,
  to: Point,
  params: RuleParams,
  targetId?: string | null,
): MovePreview {
  const point = { x: round2(to.x), y: round2(to.y) };
  const op = findOperative(state, actorId);
  const illegal = (reason: string): MovePreview => ({
    kind,
    point,
    legal: false,
    action: null,
    reason,
  });
  if (!op) return illegal(`找不到干员 ${actorId}`);
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return illegal("落点坐标非法");
  if (kind === "onslaught_charge") {
    if (state.pendingDevastatingOnslaught === undefined) {
      return illegal("当前没有 Devastating Onslaught 响应窗口");
    }
    if (!targetId) return illegal("请先选择一个 2″ 内的敌方目标");
    const target = findOperative(state, targetId);
    if (!isDevastatingOnslaughtTarget(op, target)) {
      return illegal("所选目标必须是 Devastating Onslaught 的 2″ 内已部署且存活的敌方干员");
    }
  }
  const action = buildMoveAction(actorId, kind, point, params, targetId);
  const ctx: Context = { params };
  const gate = activationGate(state, action, params);
  if (gate !== null) return illegal(gate);
  // 引擎动作与界面预览共用 circleFitsOnBoard 口径；此处先行给出可读原因。
  if (!circleFitsOnBoard(point, op.baseRadius, params)) return illegal("基座超出棋盘边界");
  if (action.canExecute(state, ctx)) {
    return { kind, point, legal: true, action, reason: null };
  }

  if (kind === "onslaught_charge") {
    if (overlapsAt(state, op.id, point, op.baseRadius)) return illegal("与其他干员基座重叠");
    const cap = DEVASTATING_ONSLAUGHT_RANGE_IN;
    if (distance(op.position, point) > cap + 1e-9) {
      return illegal(`超过 Devastating Onslaught 的 ${cap.toFixed(0)}″ 上限`);
    }
    if (
      enemyControlRangeAt(state, op, op.position, params).length > 0 &&
      !tacticAllowsChargeInControlRange(op)
    ) {
      return illegal("不能从敌方 control range 内开始");
    }
    const moved: Operative = { ...op, position: point };
    const target = targetId ? findOperative(state, targetId) : undefined;
    if (
      !target ||
      !inControlRange(
        { ...state, operatives: [moved, target] },
        moved,
        target,
        params.controlRangeIn,
      )
    ) {
      return illegal("必须停在所选目标的 control range 内");
    }
    return illegal("不满足 Devastating Onslaught 条件（可能受地形、落点或 teleport pad 限制）");
  }

  const label = MOVE_LABELS[kind];
  if (overlapsAt(state, op.id, point, op.baseRadius)) return illegal("与其他干员基座重叠");
  if (kind === "finish_move") {
    const remaining = moveCapFor(state, op, kind, params);
    if (distance(op.position, point) > remaining + 1e-9) {
      return illegal(`剩余移动距离不足（剩 ${remaining.toFixed(2)}″）`);
    }
    if (enemyControlRangeAt(state, op, point, params).length > 0) {
      return illegal("不能停在敌方 control range 内");
    }
    return illegal("该落点不满足剩余移动条件");
  }
  const cap = moveCapFor(state, op, kind, params);
  if (distance(op.position, point) > cap + 1e-9) {
    return illegal(`超过${label}距离上限 ${cap.toFixed(2)}″`);
  }
  const startsInEnemyRange = enemyControlRangeAt(state, op, op.position, params).length > 0;
  const inEnemyRange = enemyControlRangeAt(state, op, point, params).length > 0;
  if (kind === "charge" && op.order === "conceal") {
    return illegal("Conceal order 不能 Charge");
  }
  if (kind === "fall_back") {
    if (!startsInEnemyRange) return illegal("Fall Back 必须从敌方 control range 内开始");
  } else if (startsInEnemyRange) {
    return illegal(`${label}不能从敌方 control range 内开始`);
  }
  if (kind === "charge") {
    if (!inEnemyRange) return illegal("Charge 必须停在某名敌方的 control range 内");
  } else if (inEnemyRange) {
    return illegal(`不能停在敌方 control range 内`);
  }
  return illegal(`不满足${label}条件（可能受 order、行动限次或地形限制）`);
}

// ---------------------------------------------------------------------------
// 只读查询：部署区 / APL / 测距 / 视线 / 掩体
// ---------------------------------------------------------------------------

/** 开放对战四条棋盘边对应的部署区多边形（选边预览用）。 */
export function edgeDropZones(params: RuleParams): Record<BoardEdge, Point[]> {
  return {
    top: dropZonePolygon("top", params),
    bottom: dropZonePolygon("bottom", params),
    left: dropZonePolygon("left", params),
    right: dropZonePolygon("right", params),
  };
}

export interface OperativeApl {
  effective: number;
  remaining: number;
}

export function operativeApl(op: Operative): OperativeApl {
  return { effective: effectiveApl(op), remaining: aplRemaining(op) };
}

/** 与引擎 `inCover` 相同的掩体墙线集合（Blocking/Heavy 地形轮廓 + access point 墙线）。 */
function coverObstacles(state: GameState): Obstacle[] {
  const walls: Obstacle[] = [];
  for (const terrain of state.terrain) {
    if (terrain.kind !== "blocking" && terrain.kind !== "heavy") continue;
    for (let i = 0; i < terrain.outline.length; i++) {
      walls.push({
        kind: "wall",
        a: terrain.outline[i]!,
        b: terrain.outline[(i + 1) % terrain.outline.length]!,
      });
    }
  }
  for (const ap of state.accessPoints) {
    for (const seg of accessPointWalls(ap)) {
      walls.push({ kind: "wall", a: seg.a, b: seg.b });
    }
  }
  return walls;
}

export interface CoverInfo {
  visible: boolean;
  inCover: boolean;
  grade: CoverGrade;
  label: string;
}

const COVER_LABELS: Record<CoverGrade, string> = {
  none: "无掩体",
  light: "轻掩体",
  heavy: "重掩体",
};

function coverageGrade(covered: boolean, ratio: number, params: RuleParams): CoverGrade {
  if (!covered) return "none";
  return ratio < params.cover.heavyRatio ? "heavy" : "light";
}

/** 目标相对攻击者的视线与掩体状态（只读，规则判定复用引擎）。 */
export function coverInfo(
  state: GameState,
  attackerId: string,
  targetId: string,
  params: RuleParams,
): CoverInfo | null {
  const attacker = findOperative(state, attackerId);
  const target = findOperative(state, targetId);
  if (!attacker || !target) return null;
  const visible = isVisible(state, attacker, target);
  const covered = inCover(state, attacker, target, params);
  // 全灭决斗的竞技场几何只有全高实心掩体；不要用旧 Terrain 的空白轮廓重算成轻掩体。
  const grade =
    state.eliminationRules !== undefined
      ? covered
        ? "heavy"
        : "none"
      : coverageGrade(
          covered,
          visibilityRatio(
            attacker.position,
            { position: target.position, baseRadius: target.baseRadius },
            coverObstacles(state),
          ),
          params,
        );
  return { visible, inCover: covered, grade, label: COVER_LABELS[grade] };
}

export interface MeasureWeaponCheck {
  weaponId: string;
  name: string;
  rangeIn: number | null;
  inRange: boolean;
}

export type MeasureVerdict = "ok" | "partial" | "fail" | "neutral";

export interface MeasureResult {
  /** 原始输入点（世界英寸坐标）。 */
  rawFrom: Point;
  rawTo: Point;
  /** 吸附到干员基座中心后的线段端点。 */
  from: Point;
  to: Point;
  /** 线段长度（英寸，中心到中心）。 */
  distanceIn: number;
  /** 基座边缘间距（英寸）；无攻击者时为 null。 */
  gapIn: number | null;
  fromOperativeId: string | null;
  toOperativeId: string | null;
  /** 用于判定射程/视线的干员：显式指定，或起点吸附到的干员。 */
  attackerId: string | null;
  targetId: string | null;
  rangeOk: boolean | null;
  losOk: boolean | null;
  cover: CoverGrade | null;
  weapons: MeasureWeaponCheck[];
  verdict: MeasureVerdict;
  color: string;
  /** 画在测距线旁的简短标签。 */
  label: string;
  statusText: string;
}

export interface MeasureOptions {
  /** 显式指定攻击者 id；指定且有效时起点吸附到该干员。不传则用起点吸附到的干员。 */
  attackerId?: string | null;
  params?: RuleParams;
  /** 端点吸附到干员圆心的半径（英寸，默认 1.5）。 */
  snapIn?: number;
}

const MEASURE_COLORS: Record<MeasureVerdict, string> = {
  ok: "#2ecc71",
  partial: "#f1c40f",
  fail: "#e74c3c",
  neutral: "#9fb3c8",
};

function nearestOperative(
  state: GameState,
  point: Point,
  maxIn: number,
  excludeId?: string,
): Operative | null {
  let best: Operative | null = null;
  let bestDist = maxIn;
  for (const op of state.operatives) {
    if (!op.deployed || op.woundsCurrent <= 0) continue;
    if (excludeId && op.id === excludeId) continue;
    const d = distance(op.position, point);
    if (d <= bestDist) {
      best = op;
      bestDist = d;
    }
  }
  return best;
}

export function measureColor(verdict: MeasureVerdict): string {
  return MEASURE_COLORS[verdict];
}

/**
 * 测距线：拖一条线给出英寸距离；若起点（或指定攻击者）是干员，再按引擎几何/规则给出
 * 射程与视线判定（绿色 = 射程与视线都满足、黄色 = 只满足其一、红色 = 都不满足、灰蓝 = 仅测距）。
 * 起点会自动吸附到 1.5" 内的已部署干员；指定 attackerId 时强制以该干员为起点与判定者。
 */
export function measureLine(
  state: GameState,
  rawFrom: Point,
  rawTo: Point,
  options: MeasureOptions = {},
): MeasureResult {
  const params = options.params ?? KT3_PARAMS;
  const snapIn = options.snapIn ?? 1.5;
  const requested = options.attackerId ? findOperative(state, options.attackerId) : undefined;
  const requestedAttacker =
    requested && requested.deployed && requested.woundsCurrent > 0 ? requested : null;
  const nearFrom = nearestOperative(state, rawFrom, snapIn);
  const attacker = requestedAttacker ?? nearFrom;
  const from = attacker ? { ...attacker.position } : { ...rawFrom };
  const nearTo = nearestOperative(state, rawTo, snapIn, attacker?.id);
  const to = nearTo ? { ...nearTo.position } : { ...rawTo };
  const distanceIn = distance(from, to);

  const weapons: MeasureWeaponCheck[] = [];
  let gapIn: number | null = null;
  let rangeOk: boolean | null = null;
  let losOk: boolean | null = null;
  let cover: CoverGrade | null = null;

  if (attacker) {
    if (nearTo) {
      gapIn = baseGap(attacker, nearTo);
    } else {
      gapIn = Math.max(0, distance(attacker.position, rawTo) - attacker.baseRadius);
    }
    for (const weapon of attacker.weapons) {
      if (weapon.kind !== "ranged") continue;
      weapons.push({
        weaponId: weapon.id,
        name: weapon.name,
        rangeIn: weapon.rangeIn,
        inRange: weapon.rangeIn === null || gapIn <= weapon.rangeIn,
      });
    }
    rangeOk = weapons.length > 0 && weapons.some((w) => w.inRange);
    if (nearTo) {
      losOk = isVisible(state, attacker, nearTo);
      const info = coverInfo(state, attacker.id, nearTo.id, params);
      cover = info?.grade ?? null;
    } else if (state.eliminationRules !== undefined) {
      // 视线/掩体都看同一块内嵌实心轮廓，不使用为空的旧 TerrainFeature。
      const arena = state.eliminationArena;
      if (arena) {
        const targetBase = { position: rawTo, baseRadius: 0.01 };
        losOk =
          eliminationVisibilityRatio(
            arena,
            { position: attacker.position, baseRadius: 0 },
            targetBase,
          ) > 0;
        cover = eliminationCoverProfile(
          arena,
          { position: attacker.position, baseRadius: attacker.baseRadius },
          targetBase,
          params,
        ).inCover
          ? "heavy"
          : "none";
      } else {
        losOk = false;
        cover = null;
      }
    } else {
      // 视线只看 Blocking 地形/access point 墙线（与引擎 isVisible 一致）；掩体等级看 Blocking+Heavy。
      const losRatio = visibilityRatio(
        attacker.position,
        { position: rawTo, baseRadius: 0.01 },
        blockingWalls(state),
      );
      losOk = losRatio > 0;
      const coverRatio = visibilityRatio(
        attacker.position,
        { position: rawTo, baseRadius: 0.01 },
        coverObstacles(state),
      );
      cover = coverageGrade(coverRatio < 1, coverRatio, params);
    }
  }

  let verdict: MeasureVerdict = "neutral";
  if (attacker) {
    if (rangeOk && losOk) verdict = "ok";
    else if (rangeOk || losOk) verdict = "partial";
    else verdict = "fail";
  }

  const coverText =
    cover === null ? "—" : cover === "none" ? "无" : cover === "light" ? "轻" : "重";
  let statusText: string;
  if (!attacker) {
    statusText = "仅测距（起点不在干员旁，未判定射程/视线）";
  } else {
    const rangeText =
      weapons.length === 0
        ? "无远程武器"
        : rangeOk
          ? `满足（${weapons
              .filter((w) => w.inRange)
              .map((w) => w.name)
              .join("、")}）`
          : "不足";
    const gapText = gapIn === null ? "" : ` · 基座间距 ${gapIn.toFixed(2)}″`;
    statusText = `射程：${rangeText}${gapText} · 视线：${losOk ? "通" : "阻挡"} · 掩体：${coverText}`;
  }

  return {
    rawFrom: { ...rawFrom },
    rawTo: { ...rawTo },
    from,
    to,
    distanceIn,
    gapIn,
    fromOperativeId: attacker?.id ?? null,
    toOperativeId: nearTo?.id ?? null,
    attackerId: attacker?.id ?? null,
    targetId: nearTo?.id ?? null,
    rangeOk,
    losOk,
    cover,
    weapons,
    verdict,
    color: MEASURE_COLORS[verdict],
    label: `${distanceIn.toFixed(2)}″`,
    statusText,
  };
}

/** 仅用于界面展示动作参数的纯函数：动作 spec 的坐标/边/目标等只读读取。 */
export function actionSpecOf(action: Action): ActionSpec | undefined {
  return action.spec;
}

/** 选边阶段：点落在哪条棋盘边的部署带内（多条边重叠时优先面积最小/第一条命中）。 */
export function edgeForPoint(point: Point, params: RuleParams): BoardEdge | null {
  if (!pointOnBoard(point, params)) return null;
  const zones = edgeDropZones(params);
  for (const edge of BOARD_EDGES) {
    if (pointInPolygon(point, zones[edge])) return edge;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 只读查询：战报 / 回放逐步查看 / 快照导出导入（M9，UI 接入）
// ---------------------------------------------------------------------------

export interface SessionReportResult {
  /** 战报本体（buildReport 产物）。 */
  report: BattleReport;
  /** true = 用 initial + replay 完整重放统计（存活与伤害来自重放，§22）；false = 退化为终局快照口径。 */
  replayed: boolean;
  /** 重放校验失败时的降级原因；正常为 null。 */
  error: string | null;
}

/**
 * 生成当前会话的战报（只读）。有 `initial` 时先重放整段回放校验并统计存活/伤害；
 * 重放不合法（例如日志与初始状态不匹配）不抛错，改为退化为终局快照口径并带上 error，
 * 让界面显式提示而不是悄悄给出不可信统计。
 */
export function reportForSession(session: UiGameSession): SessionReportResult {
  const params = session.params;
  if (session.initial) {
    try {
      const report = buildReport(session.state, {
        initial: session.initial,
        log: session.replay,
        params,
      });
      return { report, replayed: true, error: null };
    } catch (error) {
      return {
        report: buildReport(session.state, { params }),
        replayed: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return { report: buildReport(session.state, { params }), replayed: false, error: null };
}

/** 导出会话快照（确定性 JSON；与引擎 snapshot.exportSnapshot 同一口径）。 */
export function exportSessionSnapshot(session: UiGameSession): string {
  return exportSnapshot(session.state, session.replay, session.params);
}

/**
 * 从快照 JSON 恢复会话（N6：跨版本拒绝；篡改由引擎 importSnapshot 抛 SnapshotError）。
 * 若能按同种子重建初始状态并完整重放回放日志得到同一终局哈希，则带上 `initial`，
 * 使恢复后的会话也能出战报/逐步回放；否则不带 `initial`（战报退化为终局快照口径）。
 */
export function restoreSessionSnapshot(raw: string, params: RuleParams = KT3_PARAMS, rosters?: SessionRosters): UiGameSession {
  const restored = importSnapshot(raw, params.edition, params);
  const seed = restored.state.rng.seed;
  const { alphaTeam, betaTeam } = inferTeamsFromState(restored.state);
  const { alphaChapterTactics, betaChapterTactics } = inferChapterTacticsFromState(restored.state);
  const veteran = { alpha: "", beta: "" };
  for (const team of restored.state.teams) {
    const aod = restored.state.operatives.filter(
      (o) => o.team === team && o.keywords.includes("ANGEL OF DEATH"),
    );
    const veteranOp = aod.find((o) => (o.chapterTactics?.length ?? 0) >= 3);
    if (!veteranOp?.chapterTactics) continue;
    const shared = (aod[0]!.chapterTactics ?? []).filter((t) => aod.every((o) => o.chapterTactics?.includes(t)));
    const extra = veteranOp.chapterTactics.find((t) => !shared.includes(t));
    if (extra && team === "alpha") veteran.alpha = extra;
    else if (extra && team === "beta") veteran.beta = extra;
  }
  const elimination = restored.state.eliminationRules !== undefined;
  const equipment = restored.state.equipment;
  let initial: GameState | undefined;
  try {
    let candidate: GameState;
    if (restored.state.mode === "approved_ops") {
      const ao = restored.state.approvedOps;
      if (!ao || !ao.teams.alpha?.tacOpId || !ao.teams.beta?.tacOpId) throw new Error("AO 快照缺少已选 Tac Op");
      // 合成入口初始会记录双方已秘密选卡；无回放时也必须与实际初始状态一致，不能借用旧开放对战工厂。
      candidate = createApprovedOpsUiGame({ seed, critOpId: ao.critOpId, alphaTacOpId: ao.teams.alpha.tacOpId, betaTacOpId: ao.teams.beta.tacOpId }).state;
    } else {
      const campaign = restored.state.campaign;
      candidate = createUiGame({
        seed,
        params,
        alphaTeam,
        betaTeam,
        alphaChapterTactics,
        betaChapterTactics,
        ...(equipment !== undefined
          ? { alphaEquipment: equipment.alpha ?? [], betaEquipment: equipment.beta ?? [] }
          : {}),
        ...(veteran.alpha !== "" ? { alphaVeteranTactic: veteran.alpha } : {}),
        ...(veteran.beta !== "" ? { betaVeteranTactic: veteran.beta } : {}),
        ...(elimination
          ? {
              eliminationRules: { version: 1 as const },
              ...(restored.state.eliminationArena !== undefined
                ? { eliminationArena: restored.state.eliminationArena }
                : {}),
            }
          : {}),
        ...(rosters ? { alphaRoster: rosters.alpha, betaRoster: rosters.beta } : {}),
        ...(campaign ? { campaign } : {}),
      }).state;
    }
    const replayed = replayGame(candidate, restored.replay, params);
    if (stateHash(replayed.state) === stateHash(restored.state)) initial = candidate;
  } catch {
    initial = undefined;
  }
  return {
    state: restored.state,
    replay: restored.replay,
    params,
    seed,
    ...(initial ? { initial } : {}),
    ...(initial && rosters ? { rosters } : {}),
  };
}

/**
 * 把会话截断到回放第 index 步并从这里分叉继续（Stage 39，§44）：
 * - 只保留前 index 步（`seq` 重编为 0..index-1），丢弃之后的步骤与 `llmWeights` 中大于该处 TP 的记录；
 * - 状态由 `initial + 前缀步骤` 重放得到（引擎纯函数 ⇒ 与实战第 index 步后的状态逐字节一致）；
 * - `initial`、`params`、`seed` 不变，因此新会话仍可重放、可导出快照（N2/N6）；
 * - 缺 `initial`、序号越界或中间步骤重放失败时返回 null（不抛错）。
 */
export function forkSessionAt(
  session: UiGameSession,
  index: number,
): UiGameSession | null {
  if (!session.initial) return null;
  const total = session.replay.steps.length;
  if (!Number.isInteger(index) || index < 0 || index > total) return null;
  try {
    const state = createReplaySession(session.initial, session.replay, session.params).runTo(index);
    const keptSteps = session.replay.steps.slice(0, index).map((step, seq) => ({ ...step, seq }));
    const maxTp = state.tp;
    const keptWeights: ReplayLog["llmWeights"] = {};
    for (const key of Object.keys(session.replay.llmWeights)) {
      const tp = Number(key);
      // 回到第 0 步（setup）时清空全部权重；否则只保留不晚于该处 TP 的权重记录。
      if (index === 0) continue;
      if (Number.isInteger(tp) && tp <= maxTp) keptWeights[tp] = { ...session.replay.llmWeights[tp]! };
    }
    const replay: ReplayLog = {
      ...session.replay,
      steps: keptSteps,
      llmWeights: keptWeights,
    };
    return {
      state,
      replay,
      params: session.params,
      seed: session.seed,
      initial: session.initial,
      ...(session.rosters ? { rosters: session.rosters } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * 由回放前缀重建公开动作历史（Stage 39）：回退/跳到第 index 步后，AI 的 `history` 与
 * 实战同一步时完全一致（信念更新与 LLM 摘要视角都按同一份公开历史计算）。
 * `tp` 取该步提交前的 `state.tp`（与 `dispatchAction` 的 `extendAiTurn(state.ai, action, prev.tp)` 同口径）。
 */
export function aiHistoryFromReplay(session: UiGameSession, index: number): OrderHistoryAction[] {
  if (!session.initial) return [];
  const total = session.replay.steps.length;
  const limit = Math.max(0, Math.min(index, total));
  if (limit === 0) return [];
  const out: OrderHistoryAction[] = [];
  try {
    const run = createReplaySession(session.initial, session.replay, session.params);
    for (let i = 0; i < limit; i++) {
      const step = session.replay.steps[i]!;
      out.push({ actorId: step.actorId, kind: step.actionKind, tp: run.state.tp });
      run.advance();
    }
  } catch {
    return [];
  }
  return out;
}

/** 回放第 index 步的状态（完整 GameState；用于从回放分叉/恢复公开历史；失败返回 null）。 */
export function replayStateAt(session: UiGameSession, index: number): GameState | null {
  if (!session.initial) return null;
  const total = session.replay.steps.length;
  if (!Number.isInteger(index) || index < 0 || index > total) return null;
  try {
    return createReplaySession(session.initial, session.replay, session.params).runTo(index);
  } catch {
    return null;
  }
}

export interface ReplayFrameOperative {
  id: string;
  woundsCurrent: number;
  position: Point;
  deployed: boolean;
  activationState: "ready" | "expended";
  order: "engage" | "conceal" | null;
}

export interface ReplayFrame {
  /** 已重放的步数（0 = 初始状态，total = 回放末尾）。 */
  index: number;
  total: number;
  phase: GameState["phase"];
  tp: number;
  subPhase: GameState["subPhase"];
  activeTeam: TeamId | null;
  activeOperativeId: string | null;
  stateHash: string;
  casualties: string[];
  operatives: ReplayFrameOperative[];
}

/**
 * 查看回放到第 index 步的状态（只读，不改会话状态）。
 * 缺 initial、序号非法或重放校验失败时返回 null（不抛错）。
 */
export function replayFrameAt(session: UiGameSession, index: number): ReplayFrame | null {
  if (!session.initial) return null;
  const total = session.replay.steps.length;
  if (!Number.isInteger(index) || index < 0 || index > total) return null;
  try {
    const frameState = createReplaySession(session.initial, session.replay, session.params).runTo(index);
    return {
      index,
      total,
      phase: frameState.phase,
      tp: frameState.tp,
      subPhase: frameState.subPhase,
      activeTeam: frameState.activeTeam,
      activeOperativeId: frameState.activeOperativeId,
      stateHash: stateHash(frameState),
      casualties: [...frameState.casualties],
      operatives: frameState.operatives.map((op) => ({
        id: op.id,
        woundsCurrent: op.woundsCurrent,
        position: { ...op.position },
        deployed: op.deployed,
        activationState: op.activationState,
        order: op.order,
      })),
    };
  } catch {
    return null;
  }
}

/** 回放列表中某一步的中文可读摘要（动作类型 + 行动者 + 成本），供回放查看面板使用。 */
export function replayStepLabel(session: UiGameSession, index: number): string | null {
  const step = session.replay.steps[index];
  if (!step) return null;
  const cost = step.cost.cp
    ? `${step.cost.ap}AP + ${step.cost.cp}CP`
    : step.cost.ap > 0
      ? `${step.cost.ap}AP`
      : "免费";
  return `#${step.seq} ${step.phase} · ${step.actionKind}（${step.actorId} · ${cost}）`;
}

/** 回放总步数（供界面显示进度而不用碰 engine 类型）。 */
export function replayLength(session: UiGameSession): number {
  return session.replay.steps.length;
}

// ---------------------------------------------------------------------------
// AI 推演（§31 / §39）：只**选**动作，提交仍走 dispatchAction → applyAction → commit 单入口
// ---------------------------------------------------------------------------

/**
 * AI 接管设置（Stage 34，§39）：
 * - `"off"`：不按阵营接管，沿用 §31 口径（AI 推演当前行动方）；
 * - 某个 TeamId：AI 只接管该阵营的回合，另一方由玩家操作。
 */
export type AiControl = "off" | TeamId;

/**
 * 当前待行动阵营（只读派生；Stage 34 单阵营接管闸门）：
 * - setup / game_end / Strategy 的 roll 掷骰是系统流程，返回 null（不属于任何阵营）；
 * - guardWindow 归窗口持有方；pendingMove / 当前激活干员优先取其所属阵营；
 * - Strategy decide 归 initiativeDecider；gambits / deploy / firefight 归 activeTeam；
 * - deploy 尚未选部署区时归 initiative 方（开放对战 [LR] p.1）。
 * 与引擎闸门 `activationGate` 的归属判定同口径：只用于限制 AI 何时可推演，不放宽任何合法性。
 */
export function pendingTeam(state: GameState): TeamId | null {
  if (state.phase === "setup" || state.phase === "game_end") return null;
  if (state.phase === "deploy") {
    if (Object.keys(state.dropZones).length === 0) return state.initiative ?? state.activeTeam;
    return state.activeTeam ?? state.initiative;
  }
  // 响应窗口优先：窗口可能属于非当前激活方（如防守方使用 Command Re-roll / 己方 KHORNE 失能前响应）。
  if (state.pendingDevastatingOnslaught !== undefined) return state.pendingDevastatingOnslaught.team;
  if (state.pendingTiltingShields !== undefined) return state.pendingTiltingShields.turn;
  if (state.pendingRollWindow !== undefined) return state.pendingRollWindow.turn;
  if (state.pendingWrathOfVengeance !== undefined) return state.pendingWrathOfVengeance.team;
  if (state.pendingUnendingBloodshed !== undefined) return state.pendingUnendingBloodshed.team;
  if (state.guardWindow !== null) return state.guardWindow;
  if (state.pendingMove !== null) {
    const op = findOperative(state, state.pendingMove.actorId);
    if (op) return op.team;
  }
  if (state.activeOperativeId !== null) {
    const op = findOperative(state, state.activeOperativeId);
    if (op) return op.team;
  }
  if (state.subPhase === "strategy") {
    if (state.strategyStep === "roll") return null;
    if (state.strategyStep === "decide") return state.initiativeDecider;
    return state.activeTeam;
  }
  return state.activeTeam;
}

/**
 * 为当前对局状态挑一个 AI 动作（只读：不提交、不改状态、不掷骰）。
 * 与整局 AI 驱动共用同一套行为树 + 效用评分 + 兜底策略（§16/§17/§27）。
 * `control` 非 "off" 时以被接管阵营为 Observation 视角（守卫打断窗口等场景下
 * `activeTeam` 可能仍是对手，视角必须跟被接管阵营走）。
 */
export function aiNextAction(
  session: UiGameSession,
  turn: AiTurnState = createAiTurnState(session.replay),
  control: AiControl = "off",
): AiChoice {
  const options =
    control !== "off" && session.state.teams.includes(control)
      ? { perspective: control }
      : {};
  return chooseAiAction(session.state, session.params, turn, options);
}

/** 建一份 AI 推演运行时（权重来自回放日志的 llmWeights，无 LLM 时为空）。 */
export function newAiTurn(session: UiGameSession): AiTurnState {
  return createAiTurnState(session.replay);
}

/** 把刚提交的 AI 动作记进公开历史（§27 的 order 信念用）。 */
export function extendAiTurn(turn: AiTurnState, action: Action, tp: number): AiTurnState {
  return {
    tpWeights: turn.tpWeights,
    history: [...turn.history, { actorId: action.actorId, kind: action.kind, tp }],
  };
}

// ---------------------------------------------------------------------------
// 棋盘会话 LLM 战术意图（Stage 35，§40）
// ---------------------------------------------------------------------------

/**
 * 棋盘会话的 LLM 意图记录（仅 UI 展示与核对用；不写入 GameState/快照/回放）。
 * 生效权重已合并默认值并写入 `ReplayLog.llmWeights[tp]` 与 `AiTurnState.tpWeights[tp]`。
 */
export interface AiLlmRecord {
  tp: number;
  perspective: TeamId;
  ok: boolean;
  fallback: boolean;
  intent: string | null;
  reason: string | null;
  error: string | null;
  attempts: number;
  provider: string | null;
  llmUsed: boolean;
  weights: Weights;
}

/** 与整局 AI 驱动 `prepareLlmIntent` 同口径：LLM 意图只在每个 TP 开场的 Strategy 掷骰前请求。 */
export function llmIntentWindow(state: GameState): boolean {
  return (
    state.phase === "turning_point" &&
    state.subPhase === "strategy" &&
    state.strategyStep === "roll"
  );
}

/**
 * 从当前棋盘会话构造上送服务端的脱敏战况摘要：
 * 经 `observe`（敌方无 order/隐藏台账/骰点，随机性只有不可逆承诺哈希）再 `buildTacticalSummary`
 * 只保留公开字段，最后跑 `assertTacticalSummarySafe` 兜底。视角与 AI 决策同口径：
 * 接管某阵营时取被接管阵营，否则取 `perspectiveTeam(state)`。
 */
export function boardTacticalSummary(
  session: UiGameSession,
  turn: AiTurnState = createAiTurnState(session.replay),
  control: AiControl = "off",
): TacticalSummary {
  const state = session.state;
  const perspective =
    control !== "off" && state.teams.includes(control) ? control : perspectiveTeam(state);
  const legal = legalActionsFor(state, session.params);
  const obs = observe(state, perspective, legal, session.params, {
    history: { actions: turn.history },
  });
  const summary = buildTacticalSummary(obs);
  assertTacticalSummarySafe(summary);
  return summary;
}

/** 合并 LLM 权重覆盖与默认权重（只接受默认表的键与 0..5 有限数字；无覆盖/非法时即默认权重）。 */
export function mergeLlmWeights(weights?: Record<string, number>): Weights {
  const normalized: Weights = {};
  if (weights) {
    for (const key of Object.keys(DEFAULT_WEIGHTS)) {
      const value = weights[key];
      if (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= LLM_WEIGHT_MIN &&
        value <= LLM_WEIGHT_MAX
      ) {
        normalized[key] = value;
      }
    }
  }
  return mergeWeights(normalized);
}

/** 校验服务端 `POST /api/llm/board-intent` 响应（与 ai 层共用同一解析器）。 */
export function parseBoardIntentResponse(raw: unknown): BoardIntentParseResult {
  return parseBoardIntentResult(raw);
}

/**
 * 把某个 TP 的生效权重记入回放日志（不可变复制，Zustand/React 能察觉更新）。
 * 只写 `ReplayLog.llmWeights`，不改 GameState 与回放步骤；同一 TP 重复记录覆盖旧值。
 */
export function recordLlmWeightsForSession(
  session: UiGameSession,
  tp: number,
  weights: Weights,
): UiGameSession {
  if (!Number.isInteger(tp) || tp < 0) {
    throw new Error(`LLM 权重记录的 TP 序号非法：${String(tp)}`);
  }
  const nextReplay: ReplayLog = {
    ...session.replay,
    llmWeights: { ...session.replay.llmWeights },
  };
  recordWeights(nextReplay, tp, weights);
  return { ...session, replay: nextReplay };
}

/** 把某个 TP 的生效权重同步到 AI 推演运行时（效用评分用），历史保持不变。 */
export function recordLlmWeightsForTurn(
  turn: AiTurnState,
  tp: number,
  weights: Weights,
): AiTurnState {
  return {
    tpWeights: { ...turn.tpWeights, [tp]: { ...weights } },
    history: turn.history,
  };
}
