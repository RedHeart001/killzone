// Approved Ops 2026 rules kernel (secondary-source transcription; synthetic board).
// This module is deliberately independent of the legacy mission/Hivestorm runtime.
import type { Action, GameState, Operative, Point, TeamId } from "./types";
import { KT3_PARAMS, type RuleParams } from "./params";
import type { BoardEdge } from "./dropZone";
import { dropZonePolygon, oppositeEdge } from "./dropZone";
import { baseGap, distance, pointInPolygon } from "../geometry";
import { preRoll, resolve } from "./rng";
import { advanceTurn } from "./engine";
import { hasLegionaryAbility } from "./abilities";

export type ApprovedOpsCategory = "crit" | "kill" | "tac";
export type ApprovedOpsCritOpId = string;
export type ApprovedOpsTacOpId = string;

export const AO_CRIT_IDS = [
  "OP-CRIT-2026-01","OP-CRIT-2026-02","OP-CRIT-2026-03","OP-CRIT-2026-04","OP-CRIT-2026-05",
  "OP-CRIT-2026-06","OP-CRIT-2026-07","OP-CRIT-2026-08","OP-CRIT-2026-09",
] as const;
export const AO_TAC_IMPLEMENTED = [
  "OP-TAC-2026-SECURITY-01","OP-TAC-2026-SECURITY-02","OP-TAC-2026-SECURITY-03",
  "OP-TAC-2026-SEEKANDDESTROY-01","OP-TAC-2026-SEEKANDDESTROY-03",
] as const;
export const AO_TAC_DATA_ONLY = [
  "OP-TAC-2026-INFILTRATION-01","OP-TAC-2026-INFILTRATION-02","OP-TAC-2026-INFILTRATION-03",
  "OP-TAC-2026-RECON-01","OP-TAC-2026-RECON-02","OP-TAC-2026-RECON-03",
  "OP-TAC-2026-SEEKANDDESTROY-02",
] as const;
export const AO_TROPHIES = "OP-TAC-2026-SEEKANDDESTROY-03";
export const AO_TAC_SEEKERS = "OP-TAC-2026-SECURITY-01";
export const AO_TAC_TARGETED = "OP-TAC-2026-SEEKANDDESTROY-01";
export const AO_TAC_SECURE_PERIMETER = "OP-TAC-2026-SECURITY-02";
export const AO_TAC_RITUAL = "OP-TAC-2026-SECURITY-03";
export const AO_CRIT_SECURE = "OP-CRIT-2026-01";
export const AO_CRIT_LOOT = "OP-CRIT-2026-02";
export const AO_CRIT_TRANSMISSION = "OP-CRIT-2026-03";
export const AO_CRIT_ALIGN = "OP-CRIT-2026-04";
export const AO_CRIT_SACRED = "OP-CRIT-2026-05";
export const AO_CRIT_KEY = "OP-CRIT-2026-06";
export const AO_CRIT_SIGNAL = "OP-CRIT-2026-07";
export const AO_CRIT_UNLOCK = "OP-CRIT-2026-08";
export const AO_CRIT_SEQUENCE = "OP-CRIT-2026-09";

// Five-to-fourteen starting enemy counts.  Single secondary transcription except grade 3 at six.
export const AO_KILL_THRESHOLDS: Readonly<Record<number, readonly number[]>> = {
  5: [1,2,3,4,5], 6: [1,2,3,5,6], 7: [1,3,4,6,7], 8: [2,3,5,6,8], 9: [2,4,5,7,9],
  10: [2,4,6,8,10], 11: [2,4,7,9,11], 12: [2,5,7,10,12], 13: [3,5,8,10,13], 14: [3,6,8,11,14],
};

export type ApprovedOpsFlow =
  | "setup_tac" | "setup_roll" | "setup_decide" | "setup_drop_zone" | "deploy"
  | "initiative_roll" | "initiative_cards" | "initiative_decide"
  | "primary" | "sequence" | "gambit" | "gambit_respond" | "firefight";

export interface InitiativeCard { id: string; kind: "reroll" | "modify"; magnitude?: number }
export interface ApprovedOpsInitiativeState {
  raw: Record<TeamId, number>;
  modifier: Record<TeamId, number>;
  passed: Record<TeamId, boolean>;
  rollLoser: TeamId | null;
  hands: Record<TeamId, InitiativeCard[]>;
}
export interface ApprovedOpsObjectiveState {
  id: string;
  securedBy: TeamId | null;
  lootedTp: number | null;
  transmittingBy: TeamId | null;
  alignedBy: TeamId | null;
  consecratedBy: TeamId | null;
  activatedBy: TeamId | null;
  sequenceCode: number | null;
  /** Favoured of the Dark Gods: permanent for the battle (absent on old snapshots / untriggered games). */
  taintedBy?: TeamId;
}
export interface ApprovedOpsTrophy { id: string; position: Point }
export interface ApprovedOpsTeamState {
  tacOpId: string | null;
  tacRevealed: boolean;
  primary: ApprovedOpsCategory | null;
  scores: Record<ApprovedOpsCategory, number>;
  primaryBonus: number;
  kills: number;
  killGrade: number;
  lootScoredThisTp: number;
  directSignalTp: number | null;
  usedGambits: string[];
  seekers: string[];
  targets: string[];
  ritualSite: Point | null;
  trophyMarkers: ApprovedOpsTrophy[];
  trophiesPlaced: number;
  trophiesClaimedTp: number;
  sequenceCodes: number[];
  creditedKillIds: string[];
}
export interface ApprovedOpsPendingGambit {
  kind: "seekers" | "targeted";
  actor: TeamId;
  responder: TeamId;
  options: string[];
}
export interface ApprovedOpsKeyMarker { extracted: boolean; carrierId: string | null; position: Point | null }
export interface ApprovedOpsLedgerEntry {
  seq: number; tp: number; team: TeamId; category: ApprovedOpsCategory | "primary_bonus";
  delta: number; source: string; capped: boolean;
}
export interface ApprovedOpsState {
  version: 1;
  critOpId: string;
  /** Archetype-filtered choices supplied by the synthetic-board factory. */
  allowedTacOpIds: Record<TeamId, string[]>;
  startingEnemyCounts: Record<TeamId, number>;
  flow: ApprovedOpsFlow;
  dropEdges: Record<TeamId, BoardEdge | null>;
  initiative: ApprovedOpsInitiativeState;
  initiativeWinner: TeamId | null;
  primaryRevealed: boolean;
  teams: Record<TeamId, ApprovedOpsTeamState>;
  objectives: Record<string, ApprovedOpsObjectiveState>;
  unlockTokenAt: Record<TeamId, string>;
  keyMarkers: Record<TeamId, ApprovedOpsKeyMarker>;
  pendingGambit: ApprovedOpsPendingGambit | null;
  /**
   * Core "each action once per activation" support: mission actions already performed by an
   * operative in its current activation / counteraction window. `activation` is used during a
   * normal activation, `counteraction` during a counteract (a separate action window that is
   * not an activation). Cleared at the Ready step [core: every operative has at most one
   * activation and at most one counteraction per turning point, so no epoch id is needed].
   */
  missionActionUse?: Record<string, { activation: string[]; counteraction: string[] }>;
  ledger: ApprovedOpsLedgerEntry[];
}

export type ApprovedOpsActionName =
  | "setup_choose_tac" | "setup_roll" | "setup_decide" | "setup_drop_zone"
  | "tp_roll" | "tp_initiative_card" | "tp_initiative_pass" | "tp_decide"
  | "primary_choose" | "sequence_choose" | "gambit_use" | "gambit_resolve" | "gambit_pass"
  | "secure" | "loot" | "transmit" | "convert" | "desecrate" | "extract_key"
  | "direct_signal" | "input_code" | "claim_trophy";

export interface ApprovedOpsActionSpec {
  id: string;
  kind: "approved_ops";
  actorId: string;
  op: ApprovedOpsActionName;
  tacOpId?: string;
  chosenTeam?: TeamId;
  edge?: BoardEdge;
  card?: "reroll" | "modify";
  delta?: number;
  category?: ApprovedOpsCategory;
  code?: number;
  operativeIds?: string[];
  point?: Point;
  objectiveId?: string;
  destinationId?: string;
  trophyId?: string;
}

export const AO_CENTRE_OBJECTIVE_ID = "ao-centre";
export const aoOwnObjectiveId = (team: TeamId): string => "ao-" + team;

export function approvedOpsOtherTeam(state: GameState, team: TeamId): TeamId {
  const other = state.teams.find((t) => t !== team);
  if (!other) throw new Error("Approved Ops requires exactly two teams");
  return other;
}
function records<T>(teams: TeamId[], make: () => T): Record<TeamId, T> {
  return Object.fromEntries(teams.map((t) => [t, make()]));
}
function addRecordNumbers(a: Record<TeamId, number>, b: Record<TeamId, number>): Record<TeamId, number> {
  return { ...a, ...Object.fromEntries(Object.keys(a).map((t) => [t, (a[t] ?? 0) + (b[t] ?? 0)])) };
}
function emptyTeam(team: TeamId): ApprovedOpsTeamState {
  return { tacOpId: null, tacRevealed: false, primary: null, scores: { crit: 0, kill: 0, tac: 0 }, primaryBonus: 0,
    kills: 0, killGrade: 0, lootScoredThisTp: 0, directSignalTp: null, usedGambits: [], seekers: [], targets: [],
    ritualSite: null, trophyMarkers: [], trophiesPlaced: 0, trophiesClaimedTp: 0, sequenceCodes: [], creditedKillIds: [] };
}
export function createApprovedOpsState(state: GameState, critOpId: string, allowedTacOpIds?: Record<TeamId, string[]>): ApprovedOpsState {
  if (!(AO_CRIT_IDS as readonly string[]).includes(critOpId)) throw new Error("Unknown Approved Ops 2026 Crit Op: " + critOpId);
  const teams = state.teams;
  const counts: Record<TeamId, number> = {};
  for (const team of teams) counts[team] = state.operatives.filter((o) => o.team !== team).length;
  for (const count of Object.values(counts)) if (!(count >= 5 && count <= 14)) throw new Error("Kill Op table requires 5..14 enemy operatives");
  const objectives: Record<string, ApprovedOpsObjectiveState> = {};
  for (const objective of state.objectives) objectives[objective.id] = {
    id: objective.id, securedBy: null, lootedTp: null, transmittingBy: null, alignedBy: null,
    consecratedBy: null, activatedBy: null, sequenceCode: null,
  };
  return {
    version: 1, critOpId, allowedTacOpIds: Object.fromEntries(teams.map((t) => [t, [...(allowedTacOpIds?.[t] ?? AO_TAC_IMPLEMENTED)]])) as Record<TeamId, string[]>, startingEnemyCounts: counts, flow: "setup_tac", dropEdges: records(teams, () => null),
    initiative: { raw: records(teams, () => 0), modifier: records(teams, () => 0), passed: records(teams, () => false), rollLoser: null, hands: records(teams, () => []) },
    initiativeWinner: null, primaryRevealed: false, teams: records(teams, () => emptyTeam("")), objectives,
    unlockTokenAt: records(teams, () => ""), keyMarkers: records(teams, () => ({ extracted: false, carrierId: null, position: null })),
    pendingGambit: null, missionActionUse: {}, ledger: [],
  };
}

export function initializeApprovedOpsTokens(ao: ApprovedOpsState, teams: TeamId[]): void {
  for (const team of teams) ao.unlockTokenAt[team] = aoOwnObjectiveId(team);
}

export function aoObjectiveCenter(objective: { zone: Point[] }): Point {
  const n = Math.max(1, objective.zone.length);
  return objective.zone.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
}
export function objectiveCenterOnState(state: GameState, objectiveId: string): Point | null {
  const o = state.objectives.find((x) => x.id === objectiveId);
  if (!o) return null;
  const sum = aoObjectiveCenter(o);
  const n = Math.max(1, o.zone.length);
  return { x: sum.x / n, y: sum.y / n };
}

// Synthetic board approximation: visible is always true (no terrain); marker is 40mm.
// Synthetic board geometry only: replaces no official killzone/map.
export function aoSyntheticObjectiveZone(center: Point): Point[] {
  const r = 2.5;
  return [{ x: center.x - r, y: center.y - r }, { x: center.x + r, y: center.y - r }, { x: center.x + r, y: center.y + r }, { x: center.x - r, y: center.y + r }];
}
export function placeApprovedOpsObjectives(state: GameState, params: RuleParams): void {
  const [a, b] = state.teams; if (!a || !b) return;
  const w = params.board.widthIn, h = params.board.depthIn;
  const home = (edge: BoardEdge | null | undefined, fallback: Point): Point => {
    if (edge === "top") return { x: w / 2, y: 5 };
    if (edge === "bottom") return { x: w / 2, y: h - 5 };
    if (edge === "left") return { x: 5, y: h / 2 };
    if (edge === "right") return { x: w - 5, y: h / 2 };
    return fallback;
  };
  const ao = state.approvedOps;
  const zones: Record<string, Point> = {
    [aoOwnObjectiveId(a)]: home(ao?.dropEdges[a], { x: w / 2, y: 5 }),
    [aoOwnObjectiveId(b)]: home(ao?.dropEdges[b], { x: w / 2, y: h - 5 }),
    [AO_CENTRE_OBJECTIVE_ID]: { x: w / 2, y: h / 2 },
  };
  for (const objective of state.objectives) { const c = zones[objective.id]; if (c) objective.zone = aoSyntheticObjectiveZone(c); }
}
export const AO_MARKER_RADIUS_IN = 20 / 25.4;
export function aoEffectiveApl(op: Operative): number {
  const bonus = (op.aplBonusThisActivation ?? 0) + (op.aplBonusThisTp ?? 0);
  const penalty = op.aplPenalties.reduce((sum, p) => sum + p.amount, 0);
  return Math.max(0, op.aplBase + bonus - (op.statuses.has("stunned") ? 1 : 0) - penalty);
}
export function aoAliveOnBoard(state: GameState, team: TeamId): Operative[] {
  return state.operatives.filter((o) => o.team === team && o.deployed && o.woundsCurrent > 0);
}
export function aoWithinMarkerControl(op: Operative, center: Point, params: RuleParams, markerRadius = AO_MARKER_RADIUS_IN): boolean {
  if (!op.deployed || op.woundsCurrent <= 0) return false;
  return distance(op.position, center) <= op.baseRadius + markerRadius + params.controlRangeIn + 1e-9;
}
export function aoEnemyInControlRange(state: GameState, op: Operative, params: RuleParams): boolean {
  return state.operatives.some((e) => e.team !== op.team && e.deployed && e.woundsCurrent > 0 && baseGap(op, e) <= params.controlRangeIn + 1e-9);
}
export function aoObjectiveTotals(state: GameState, objectiveId: string, params: RuleParams, opts: { markerRadius?: number; center?: Point; filter?: (op: Operative) => boolean } = {}): Record<TeamId, number> {
  const center = opts.center ?? objectiveCenterOnState(state, objectiveId);
  const totals: Record<TeamId, number> = records(state.teams, () => 0);
  if (!center) return totals;
  for (const op of state.operatives) {
    if (!state.teams.includes(op.team) || !op.deployed || op.woundsCurrent <= 0) continue;
    if (opts.filter && !opts.filter(op)) continue;
    if (!aoWithinMarkerControl(op, center, params, opts.markerRadius)) continue;
    // Icon Bearer affects only the APL total used to determine objective-marker control.
    // It is not an APL-stat change, so AP, aoEffectiveApl and opportunity costs are unchanged.
    const iconBearer =
      state.legionaryAbilities === true && hasLegionaryAbility(op, "icon_bearer") ? 1 : 0;
    totals[op.team] = (totals[op.team] ?? 0) + aoEffectiveApl(op) + iconBearer;
  }
  return totals;
}
export function aoControllerFromTotals(teams: TeamId[], totals: Record<TeamId, number>): TeamId | null {
  let best = 0; let winner: TeamId | null = null; let tied = false;
  for (const t of teams) {
    const n = totals[t] ?? 0;
    if (n > best) { best = n; winner = t; tied = false; }
    else if (n === best && n > 0) tied = true;
  }
  return best > 0 && !tied ? winner : null;
}
export function refreshApprovedOpsControllers(state: GameState, params: RuleParams): boolean {
  const ao = state.approvedOps;
  if (!ao) return false;
  let changed = false;
  for (const objective of state.objectives) {
    const controller = aoControllerFromTotals(state.teams, aoObjectiveTotals(state, objective.id, params));
    if (objective.controller !== controller) { objective.controller = controller; changed = true; }
  }
  return changed;
}
export function aoContestors(state: GameState, objectiveId: string, team: TeamId, params: RuleParams): Operative[] {
  const center = objectiveCenterOnState(state, objectiveId);
  if (!center) return [];
  return aoAliveOnBoard(state, team).filter((op) => aoWithinMarkerControl(op, center, params));
}
export function aoControlledCount(state: GameState, team: TeamId): number {
  return state.objectives.filter((o) => o.controller === team).length;
}
export function aoSecuredCount(state: GameState, team: TeamId): number {
  const ao = state.approvedOps!;
  return state.objectives.filter((o) => ao.objectives[o.id]?.securedBy === team).length;
}
export function aoTransmittingCount(state: GameState, team: TeamId): number {
  const ao = state.approvedOps!;
  return state.objectives.filter((o) => ao.objectives[o.id]?.transmittingBy !== null && o.controller === team).length;
}

export function aoTerritoryEdge(ao: ApprovedOpsState, team: TeamId): BoardEdge | null { return ao.dropEdges[team] ?? null; }
export function aoPointWhollyInTerritory(state: GameState, team: TeamId, p: Point, radius: number, params: RuleParams): boolean {
  const edge = state.approvedOps?.dropEdges[team];
  if (!edge) return false;
  const w = params.board.widthIn, h = params.board.depthIn, eps = 1e-9;
  if (p.x < radius - eps || p.x > w - radius + eps || p.y < radius - eps || p.y > h - radius + eps) return false;
  if (edge === "top") return p.y <= h / 2 - radius + eps;
  if (edge === "bottom") return p.y >= h / 2 + radius - eps;
  if (edge === "left") return p.x <= w / 2 - radius + eps;
  return p.x >= w / 2 + radius - eps;
}
export function aoOpWhollyInTerritory(state: GameState, op: Operative, teamTerritory: TeamId, params: RuleParams): boolean {
  return aoPointWhollyInTerritory(state, teamTerritory, op.position, op.baseRadius, params);
}
export function aoWithinCentreline(state: GameState, op: Operative, params: RuleParams): boolean {
  const edge = state.approvedOps?.dropEdges[op.team];
  if (!edge || !op.deployed || op.woundsCurrent <= 0) return false;
  // "Within 1 inch": measured from the base, using the unmodified APL stat separately.
  const reach = 1 + op.baseRadius + 1e-9;
  if (edge === "top" || edge === "bottom") return Math.abs(op.position.y - params.board.depthIn / 2) <= reach;
  return Math.abs(op.position.x - params.board.widthIn / 2) <= reach;
}
export function aoLegalRitualPoint(state: GameState, team: TeamId, p: Point, params: RuleParams, markerRadius = 1): boolean {
  const ao = state.approvedOps; const edge = ao?.dropEdges[team]; const other = approvedOpsOtherTeam(state, team);
  if (!ao || !edge || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  const w = params.board.widthIn, h = params.board.depthIn;
  if (!aoPointWhollyInTerritory(state, other, p, markerRadius, params)) return false;
  const margin = 5 + markerRadius + 1e-9;
  if (edge === "top" || edge === "bottom") return p.x >= margin && p.x <= w - margin;
  return p.y >= margin && p.y <= h - margin;
}
export function aoLegalRitualPositions(state: GameState, team: TeamId, params: RuleParams): Point[] {
  const ao = state.approvedOps; if (!ao || !ao.dropEdges[team]) return [];
  const other = approvedOpsOtherTeam(state, team);
  const edge = ao.dropEdges[team]!; const w = params.board.widthIn, h = params.board.depthIn, r = 1;
  const neutralVertical = edge === "top" || edge === "bottom";
  const out: Point[] = [];
  for (let y = 1; y < h; y += 1) for (let x = 1; x < w; x += 1) {
    const p = { x, y };
    if (!aoLegalRitualPoint(state, team, p, params, r)) continue;
    out.push(p);
  }
  return out;
}
export function aoRitualControl(state: GameState, team: TeamId, params: RuleParams): { controller: TeamId | null; enemyContests: boolean } {
  const ao = state.approvedOps!; const site = ao.teams[team]?.ritualSite; if (!site) return { controller: null, enemyContests: false };
  const totals: Record<TeamId, number> = records(state.teams, () => 0);
  for (const op of state.operatives) {
    if (!op.deployed || op.woundsCurrent <= 0 || !aoWithinMarkerControl(op, site, params)) continue;
    if (op.team === team && aoEnemyInControlRange(state, op, params)) continue;
    totals[op.team] = (totals[op.team] ?? 0) + aoEffectiveApl(op);
  }
  const other = approvedOpsOtherTeam(state, team);
  const enemyContests = state.operatives.some((o) => o.team === other && o.deployed && o.woundsCurrent > 0 && aoWithinMarkerControl(o, site, params));
  return { controller: aoControllerFromTotals(state.teams, totals), enemyContests };
}

export interface LongestStraightResult { unique: number[]; length: number }
export function aoLongestConsecutiveStraight(codes: readonly number[]): LongestStraightResult {
  const unique = Array.from(new Set(codes)).sort((a, b) => a - b);
  let best = 0, run = 0, prev = NaN;
  for (const n of unique) { run = n === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = n; }
  return { unique, length: best };
}

export function scoreApprovedOpsVp(state: GameState, team: TeamId, category: ApprovedOpsCategory, delta: number, source: string): number {
  const ao = state.approvedOps; if (!ao || delta <= 0) return 0;
  const st = ao.teams[team]; if (!st) return 0;
  const before = st.scores[category];
  const actual = Math.min(delta, Math.max(0, 6 - before));
  if (actual <= 0) return 0;
  st.scores[category] = before + actual;
  ao.ledger.push({ seq: ao.ledger.length, tp: state.tp, team, category, delta: actual, source, capped: actual < delta });
  state.vp = { ...state.vp, [team]: (state.vp[team] ?? 0) + actual };
  state.vpLedger = [...state.vpLedger, { tp: state.tp, team, delta: actual, reason: "approved_ops" }];
  return actual;
}

function grantApprovedOpsCp(state: GameState, chosenInitiative: TeamId, params: RuleParams): void {
  const add = (team: TeamId, delta: number) => {
    if (delta <= 0) return;
    state.cp = { ...state.cp, [team]: (state.cp[team] ?? 0) + delta };
    state.cpLedger = [...state.cpLedger, { tp: state.tp, team, delta, reason: "strategy_phase_gain" }];
  };
  if (state.tp === 1) for (const t of state.teams) add(t, params.firstStrategyPhaseCp);
  else for (const t of state.teams) add(t, t === chosenInitiative ? params.laterStrategyPhaseCp.withInitiative : params.laterStrategyPhaseCp.withoutInitiative);
}

function grantApprovedOpsAbilityCp(state: GameState, team: TeamId): void {
  state.cp = { ...state.cp, [team]: (state.cp[team] ?? 0) + 1 };
  state.cpLedger = [...state.cpLedger, { tp: state.tp, team, delta: 1, reason: "approved_ops_ability" }];
}

function drawD6(state: GameState): number {
  const r = preRoll(state.rng, 1); state.rng = r.next; return resolve(state.rng.seed, r.roll)[0]!;
}
function rollPair(state: GameState): Record<TeamId, number> {
  const vals = resolve(state.rng.seed, preRoll(state.rng, 2).roll);
  state.rng = { seed: state.rng.seed, drawn: state.rng.drawn + 2 };
  return { [state.teams[0]!]: vals[0]!, [state.teams[1]!]: vals[1]! };
}

export function enterApprovedOpsTurningPoint(state: GameState, tp: number): void {
  const ao = state.approvedOps; if (!ao) return;
  ao.flow = "initiative_roll";
  ao.initiative = { raw: records(state.teams, () => 0), modifier: records(state.teams, () => 0), passed: records(state.teams, () => false), rollLoser: null, hands: ao.initiative.hands };
  ao.initiativeWinner = null; ao.pendingGambit = null;
  for (const obj of Object.values(ao.objectives)) { obj.lootedTp = null; obj.transmittingBy = null; obj.alignedBy = null; obj.activatedBy = null; obj.sequenceCode = null; }
  for (const t of state.teams) {
    const st = ao.teams[t]!;
    st.lootScoredThisTp = 0; st.directSignalTp = null; st.usedGambits = []; st.seekers = []; st.targets = []; st.trophiesClaimedTp = 0;
  }
  ao.missionActionUse = {};
  // Defensive reset: legitimate snapshots have these fields, this is cheap and explicit.
  state.gambitPassed = records(state.teams, () => false);
  state.strategyStep = "roll";
  state.subPhase = "strategy";
}

/**
 * Ready step of a turning point. Approved Ops replaces the roll-off procedure only; the core
 * Ready step still applies: every deployed operative becomes ready, per-activation ledgers
 * (AP spent / actions used / weapons used / activation-only bonuses) clear, and per-TP flags
 * reset. The legacy mission flow performs these resets in `choose_initiative`; the Approved
 * Ops flow has no such action, so it is done here. Without it TP2+ starts with every
 * operative expended and the firefight phase has no legal action at all.
 */
function aoReadyStep(state: GameState, params: RuleParams): void {
  const ao = state.approvedOps!;
  for (const op of state.operatives) {
    if (!op.deployed) continue;
    op.activationState = "ready";
    op.activationStarted = false;
    op.aplSpent = 0;
    op.actionsUsed = new Set();
    op.weaponsUsed = [];
    delete op.astartesRepeatUsed;
    op.breachAtReducedCost = false;
    op.teleportedThisActivation = false;
    if (op.aplBonusThisActivation !== undefined) delete op.aplBonusThisActivation;
    if (op.repeatLockedThisActivation !== undefined) delete op.repeatLockedThisActivation;
    if (op.marksLockedThisTp !== undefined) delete op.marksLockedThisTp;
    if (op.aplBonusThisTp !== undefined) delete op.aplBonusThisTp;
    op.counteractedThisTp = false;
    op.onGuard = false;
    op.cannotCounteractThisTp = false;
    op.cannotRetaliate = false;
  }
  state.activeOperativeId = null;
  ao.missionActionUse = {};
  if (state.firefightPloysUsed !== undefined) delete state.firefightPloysUsed;
  if (state.movedThisTp !== undefined) delete state.movedThisTp;
  if (state.auspexEffect !== undefined) delete state.auspexEffect;
  if (state.eyesOfTheGodsUsed !== undefined) delete state.eyesOfTheGodsUsed;
  if (state.siphonLifeUsedThisTp !== undefined) delete state.siphonLifeUsedThisTp;
  // Favoured of the Dark Gods is evaluated once in each Strategy phase's Ready step,
  // including TP1. The controllers were refreshed before entering the initiative flow.
  if (state.legionaryAbilities === true) {
    for (const objective of state.objectives) {
      const marker = ao.objectives[objective.id];
      if (!marker || marker.taintedBy !== undefined || objective.controller === null) continue;
      const team = objective.controller;
      const center = objectiveCenterOnState(state, objective.id);
      if (!center) continue;
      const eligible = aoAliveOnBoard(state, team).some(
        (op) => hasLegionaryAbility(op, "favoured_of_the_dark_gods") &&
          aoWithinMarkerControl(op, center, params),
      );
      if (!eligible) continue;
      marker.taintedBy = team;
      grantApprovedOpsAbilityCp(state, team);
    }
  }
}

function beginGambits(state: GameState): void {
  const ao = state.approvedOps!;
  ao.flow = "gambit"; state.strategyStep = "gambits"; state.subPhase = "strategy";
  state.gambitPassed = records(state.teams, () => false); state.activeOperativeId = null; state.counteracting = false;
  if (state.initiative) state.activeTeam = state.initiative;
}
export function startApprovedOpsFirefight(state: GameState): void {
  const ao = state.approvedOps!; ao.flow = "firefight"; ao.pendingGambit = null;
  state.subPhase = "firefight"; state.strategyStep = null; state.activeTeam = state.initiative;
  state.gambitPassed = records(state.teams, () => false);
}
function afterApprovedOpsInitiative(state: GameState): void {
  const ao = state.approvedOps!;
  if (state.tp === 1) { ao.flow = "primary"; state.subPhase = "strategy"; state.strategyStep = "primary"; state.activeTeam = state.initiative; return; }
  if (ao.critOpId === AO_CRIT_ALIGN) for (const o of Object.values(ao.objectives)) if (o.alignedBy === null) { const ctl = state.objectives.find((x) => x.id === o.id)?.controller ?? null; if (ctl) o.alignedBy = ctl; }
  if (ao.critOpId === AO_CRIT_SEQUENCE) { ao.flow = "sequence"; state.subPhase = "strategy"; state.strategyStep = "sequence"; state.activeTeam = null; }
  else beginGambits(state);
}
export function approvedOpsSequenceChoice(state: GameState): { actor: TeamId; objectiveId: string } | null {
  const ao = state.approvedOps!; if (!state.initiative) return null;
  const init = state.initiative, other = approvedOpsOtherTeam(state, init);
  if (ao.objectives[aoOwnObjectiveId(init)]?.sequenceCode === null) return { actor: init, objectiveId: aoOwnObjectiveId(init) };
  if (ao.objectives[aoOwnObjectiveId(other)]?.sequenceCode === null) return { actor: other, objectiveId: aoOwnObjectiveId(other) };
  if (ao.objectives[AO_CENTRE_OBJECTIVE_ID]?.sequenceCode === null) return { actor: init, objectiveId: AO_CENTRE_OBJECTIVE_ID };
  return null;
}
function finishApprovedOpsGambitTurn(state: GameState, actor: TeamId): void {
  const ao = state.approvedOps!; ao.pendingGambit = null; ao.flow = "gambit"; state.strategyStep = "gambits"; state.subPhase = "strategy";
  state.gambitPassed = records(state.teams, () => false); state.activeTeam = approvedOpsOtherTeam(state, actor); state.activeOperativeId = null;
}
export function approvedOpsAvailableGambit(state: GameState, team: TeamId): string | null {
  const ao = state.approvedOps!; const st = ao.teams[team]; if (!st || state.tp < 2) return null;
  if (st.tacOpId === "OP-TAC-2026-SECURITY-01" || st.tacOpId === "OP-TAC-2026-SEEKANDDESTROY-01" || st.tacOpId === AO_TAC_RITUAL || st.tacOpId === AO_TAC_SECURE_PERIMETER) {
    if (st.usedGambits.includes(st.tacOpId)) return null;
    if ((st.tacOpId === AO_TAC_SECURE_PERIMETER || st.tacOpId === AO_TAC_RITUAL) && state.tp !== 2) return null;
    return st.tacOpId;
  }
  return null;
}

function completeApprovedOpsInitiativeRoll(state: GameState): void {
  const ao = state.approvedOps!;
  for (const t of state.teams) ao.initiative.passed[t] = false;
  const totalA = ao.initiative.raw[state.teams[0]!]! + ao.initiative.modifier[state.teams[0]!]!;
  const totalB = ao.initiative.raw[state.teams[1]!]! + ao.initiative.modifier[state.teams[1]!]!;
  let winner: TeamId;
  if (totalA === totalB) winner = state.initiative ? approvedOpsOtherTeam(state, state.initiative) : state.teams[1]!;
  else winner = totalA > totalB ? state.teams[0]! : state.teams[1]!;
  ao.initiativeWinner = winner; state.initiativeDecider = winner; ao.flow = "initiative_decide"; state.strategyStep = "decide"; state.activeTeam = winner;
}

export function applyApprovedOpsSpec(previous: GameState, spec: ApprovedOpsActionSpec, params: RuleParams): GameState {
  const state: GameState = structuredClone(previous); refreshApprovedOpsControllers(state, params); const ao = state.approvedOps!; const teams = state.teams; const [a,b] = teams as [TeamId, TeamId];
  switch (spec.op) {
    case "setup_choose_tac": {
      const st = ao.teams[spec.actorId]!; if (spec.tacOpId) { st.tacOpId = spec.tacOpId; st.tacRevealed = false; }
      if (teams.every((t) => ao.teams[t]!.tacOpId !== null)) ao.flow = "setup_roll";
      break;
    }
    case "setup_roll": {
      let r = rollPair(state); ao.initiative.raw = r;
      while (r[a] === r[b]) { r = rollPair(state); ao.initiative.raw = r; }
      ao.initiativeWinner = r[a]! > r[b]! ? a : b; state.initiativeDecider = ao.initiativeWinner; ao.flow = "setup_decide";
      break;
    }
    case "setup_decide": {
      state.initiative = spec.chosenTeam!; ao.initiativeWinner = null; state.initiativeDecider = null; ao.flow = "setup_drop_zone"; state.activeTeam = state.initiative;
      break;
    }
    case "setup_drop_zone": {
      const first = state.initiative!, other = approvedOpsOtherTeam(state, first);
      state.dropZones = {};
      for (const t of [first, other]) {
        const edge: BoardEdge = t === first ? spec.edge! : oppositeEdge(spec.edge!);
        ao.dropEdges[t] = edge;
        state.dropZones[t] = dropZonePolygon(edge, params);
      }
      placeApprovedOpsObjectives(state, params);
      if (!ao.initiative.hands[other]!.some((c) => c.kind === "reroll")) ao.initiative.hands[other]!.push({ id: "setup-reroll", kind: "reroll" });
      ao.flow = "deploy"; state.phase = "deploy"; state.activeTeam = first;
      break;
    }
    case "tp_roll": {
      // A tied roll-off is legal: the player without initiative is treated as the loser.
      const r = rollPair(state); ao.initiative.raw = r;
      const loser = r[a]! < r[b]! ? a : r[b]! < r[a]! ? b : (state.initiative ?? a);
      ao.initiative.rollLoser = loser;
      for (const t of teams) { ao.initiative.modifier[t] = 0; ao.initiative.passed[t] = false; }
      if (state.tp >= 1 && state.tp <= 3) ao.initiative.hands[loser]!.push({ id: "tp-modify-" + state.tp + "-" + ao.initiative.hands[loser]!.length, kind: "modify", magnitude: state.tp });
      ao.flow = "initiative_cards"; state.strategyStep = "roll"; state.activeTeam = loser;
      break;
    }
    case "tp_initiative_card": {
      const team = spec.actorId; const hand = ao.initiative.hands[team]!;
      if (spec.card === "reroll") {
        const ix = hand.findIndex((c) => c.kind === "reroll"); hand.splice(ix, 1); ao.initiative.raw[team] = drawD6(state); ao.initiative.modifier[team] = 0;
      } else {
        const ix = hand.findIndex((c) => c.kind === "modify" && c.magnitude === Math.abs(spec.delta ?? 0)); hand.splice(ix, 1); ao.initiative.modifier[team]! += spec.delta!;
      }
      for (const t of teams) ao.initiative.passed[t] = false; state.activeTeam = approvedOpsOtherTeam(state, team);
      break;
    }
    case "tp_initiative_pass": {
      const team = spec.actorId; ao.initiative.passed[team] = true;
      if (teams.every((t) => ao.initiative.passed[t])) completeApprovedOpsInitiativeRoll(state);
      else state.activeTeam = approvedOpsOtherTeam(state, team);
      break;
    }
    case "tp_decide": {
      state.initiative = spec.chosenTeam!; state.initiativeDecider = null; ao.initiativeWinner = null;
      grantApprovedOpsCp(state, state.initiative, params);
      // Ready step: gain CP above, then ready every operative (the legacy mission flow does this
      // inside choose_initiative; the Approved Ops flow has no choose_initiative action).
      aoReadyStep(state, params);
      afterApprovedOpsInitiative(state);
      break;
    }
    case "primary_choose": { const st = ao.teams[spec.actorId]!; st.primary = spec.category!; if (teams.every((t) => ao.teams[t]!.primary !== null)) startApprovedOpsFirefight(state); break; }
    case "sequence_choose": {
      const need = approvedOpsSequenceChoice(state); if (need) ao.objectives[need.objectiveId]!.sequenceCode = spec.code!;
      if (!approvedOpsSequenceChoice(state)) beginGambits(state);
      break;
    }
    case "gambit_pass": {
      state.gambitPassed[spec.actorId] = true;
      if (teams.every((t) => state.gambitPassed[t])) startApprovedOpsFirefight(state); else state.activeTeam = approvedOpsOtherTeam(state, spec.actorId);
      break;
    }
    case "gambit_use": {
      const st = ao.teams[spec.actorId]!; const team = spec.actorId, other = approvedOpsOtherTeam(state, team);
      if (st.tacOpId === "OP-TAC-2026-SECURITY-01") {
        const options = state.operatives.filter((o) => o.team === team && o.deployed && o.woundsCurrent > 0).map((o) => o.id);
        if (options.length > 2) { st.usedGambits.push(st.tacOpId); st.tacRevealed = true; ao.pendingGambit = { kind: "seekers", actor: team, responder: other, options: spec.operativeIds! }; ao.flow = "gambit_respond"; state.activeTeam = other; }
        else { st.seekers = options; st.usedGambits.push(st.tacOpId); st.tacRevealed = true; finishApprovedOpsGambitTurn(state, team); }
      } else if (st.tacOpId === "OP-TAC-2026-SEEKANDDESTROY-01") {
        const options = state.operatives.filter((o) => o.team === other && o.deployed && o.woundsCurrent > 0).map((o) => o.id);
        if (options.length > 2) { st.usedGambits.push(st.tacOpId); st.tacRevealed = true; ao.pendingGambit = { kind: "targeted", actor: team, responder: other, options: spec.operativeIds! }; ao.flow = "gambit_respond"; state.activeTeam = other; }
        else { st.targets = options; st.usedGambits.push(st.tacOpId); st.tacRevealed = true; finishApprovedOpsGambitTurn(state, team); }
      } else {
        if (st.tacOpId === AO_TAC_RITUAL) st.ritualSite = spec.point!;
        st.usedGambits.push(st.tacOpId!); st.tacRevealed = true; finishApprovedOpsGambitTurn(state, team);
      }
      break;
    }
    case "gambit_resolve": {
      const p = ao.pendingGambit!; const chosen = spec.operativeIds!;
      ao.teams[p.actor]![p.kind === "seekers" ? "seekers" : "targets"] = [...chosen];
      finishApprovedOpsGambitTurn(state, p.actor);
      break;
    }
    case "secure": case "loot": case "transmit": case "convert": case "desecrate": case "extract_key": case "direct_signal": case "input_code": case "claim_trophy": {
      applyApprovedOpsOperativeAction(state, spec, params);
      // Counteraction completion: engine.ts commit only refreshes control for approved_ops actions
      // (it never calls finishCounteractionAction), so finish the counteraction here.
      if (state.counteracting) aoAfterCounteractionAction(state, spec.actorId, params);
      break;
    }
  }
  return state;
}

// ---- Runtime validation and scoring (all official-rule claims remain pending official verification). ----
export const AO_OPERATIVE_ACTION_NAMES = ["secure","loot","transmit","convert","desecrate","extract_key","direct_signal","input_code","claim_trophy"] as const;
export function isApprovedOpsOperativeAction(op: ApprovedOpsActionName): boolean {
  return (AO_OPERATIVE_ACTION_NAMES as readonly string[]).includes(op);
}
function aoObjectiveControlledNow(state: GameState, id: string, team: TeamId, params: RuleParams): boolean {
  const ao = state.approvedOps!; const def = state.objectives.find((o) => o.id === id);
  if (!def || !ao.objectives[id]) return false;
  return aoControllerFromTotals(state.teams, aoObjectiveTotals(state, id, params)) === team;
}
function aoHasEnemyContest(state: GameState, id: string, team: TeamId, params: RuleParams): boolean {
  const center = objectiveCenterOnState(state, id); if (!center) return false;
  return state.operatives.some((o) => o.team !== team && o.deployed && o.woundsCurrent > 0 && aoWithinMarkerControl(o, center, params));
}
export function approvedOpsActivationGate(state: GameState, spec: ApprovedOpsActionSpec, params: RuleParams): string | null {
  const ao = state.approvedOps; if (!ao) return "当前对局不是 Approved Ops 2026 模式";
  const teams = state.teams; if (teams.length !== 2) return "Approved Ops 2026 合成模式需要恰好两个队伍";
  const [a, b] = teams as [TeamId, TeamId];
  const actorTeam = teams.includes(spec.actorId);
  const needTeam = (): string | null => actorTeam ? null : `未知队伍 ${spec.actorId}`;
  if (isApprovedOpsOperativeAction(spec.op)) {
    if (ao.flow !== "firefight" || state.phase !== "turning_point" || state.subPhase !== "firefight") return "任务动作只在 Firefight 子阶段合法";
    if (state.tp < 2) return "任务动作在第一回合被禁止";
    const op = state.operatives.find((o) => o.id === spec.actorId);
    if (!op) return `找不到干员 ${spec.actorId}`;
    if (!teams.includes(op.team) || !op.deployed || op.woundsCurrent <= 0) return `${op.id} 不在场且未失能`;
    if (state.activeOperativeId !== op.id) return `${op.id} 不是当前激活/反制中的干员`;
    if (state.counteracting && state.activeOperativeId !== op.id) return "当前反制方不匹配";
    // Core rule [LR] p.1: each operative can perform each action only once during its
    // activation. `actionsUsed` only carries the generic "approved_ops" kind, so each named
    // mission action is tracked per activation / counteraction window (a counteraction is a
    // separate one-action window, not an activation).
    const windowUse = ao.missionActionUse?.[op.id];
    const usedNames = state.counteracting ? windowUse?.counteraction : windowUse?.activation;
    if (usedNames?.includes(spec.op)) return `${op.id} 本次${state.counteracting ? "反制" : "激活"}已执行过 ${spec.op} 行动`;
    if (aoEnemyInControlRange(state, op, params)) return "敌人在控制范围内，不能执行此任务动作";
    const team = op.team, other = approvedOpsOtherTeam(state, team), st = ao.teams[team]!;
    const requiredCrit: Partial<Record<ApprovedOpsActionName, string>> = {
      secure: AO_CRIT_SECURE, loot: AO_CRIT_LOOT, transmit: AO_CRIT_TRANSMISSION, convert: AO_CRIT_ALIGN,
      desecrate: AO_CRIT_SACRED, extract_key: AO_CRIT_KEY, direct_signal: AO_CRIT_SIGNAL, input_code: AO_CRIT_UNLOCK,
    };
    const crit = requiredCrit[spec.op]; if (crit && ao.critOpId !== crit) return "此任务动作不属于本局 Crit Op";
    if (spec.op === "claim_trophy" && st.tacOpId !== AO_TROPHIES) return "此任务动作不属于本局 Tac Op";
    if (spec.op === "claim_trophy") {
      if (!spec.trophyId) return "Claim Trophy 缺少 trophyId";
      const trophy = st.trophyMarkers.find((m) => m.id === spec.trophyId); if (!trophy) return "找不到己方 Trophy 标记";
      if (!aoWithinMarkerControl(op, trophy.position, params)) return "当前干员不控制该 Trophy 标记";
      return null;
    }
    const id = spec.objectiveId; if (!id) return "任务动作缺少 objectiveId";
    const center = objectiveCenterOnState(state, id); if (!center || !ao.objectives[id]) return "未知 objectiveId";
    if (!aoWithinMarkerControl(op, center, params)) return "当前干员不控制该目标标记";
    if (!aoObjectiveControlledNow(state, id, team, params)) return "己方不控制该目标标记";
    if (spec.op === "convert" && ao.objectives[id]!.alignedBy === team) return "该标记本回合已经与己方同调";
    if (spec.op === "loot") { if (ao.objectives[id]!.lootedTp === state.tp) return "该标记本回合已被搜刮"; }
    if (spec.op === "desecrate") {
      if (ao.objectives[id]!.consecratedBy !== other) return "目标未被敌方祝圣";
      if (aoHasEnemyContest(state, id, team, params)) return "敌方争夺该目标，不能祛圣";
    }
    if (spec.op === "extract_key") {
      if (id !== aoOwnObjectiveId(other)) return "只能从对手的目标标记提取钥匙";
      if (ao.keyMarkers[team]!.extracted) return "己方本场已提取钥匙";
    }
    if (spec.op === "direct_signal") {
      if (ao.objectives[id]!.activatedBy !== null) return "该标记本回合已被激活";
      if (st.directSignalTp === state.tp) return "己方本回合已执行 Direct Signal";
    }
    if (spec.op === "input_code") {
      if (id !== aoOwnObjectiveId(team)) return "只能对本方目标标记输入代码";
      if (ao.unlockTokenAt[team] !== id) return "本方解锁标记不在此目标上";
      const dest = spec.destinationId; if (dest !== AO_CENTRE_OBJECTIVE_ID && dest !== aoOwnObjectiveId(other)) return "解锁标记只能移到中心或对手目标";
    }
    return null;
  }
  switch (spec.op) {
    case "setup_choose_tac": {
      if (ao.flow !== "setup_tac") return "现在不是选择 Tac Op 的阶段";
      const err = needTeam(); if (err) return err;
      if (ao.teams[spec.actorId]!.tacOpId !== null) return "该队已经选择 Tac Op";
      if (!spec.tacOpId || !ao.allowedTacOpIds[spec.actorId]?.includes(spec.tacOpId)) return "该 Tac Op 不在本队可用/已实现选项内";
      if (!AO_TAC_IMPLEMENTED.includes(spec.tacOpId as typeof AO_TAC_IMPLEMENTED[number])) return "该 Tac Op 尚未实现";
      return null;
    }
    case "setup_roll": return ao.flow === "setup_roll" ? null : "现在不是开局掷 initiative 的阶段";
    case "setup_decide": {
      if (ao.flow !== "setup_decide") return "现在不是决定开局 initiative 的阶段";
      if (spec.actorId !== state.initiativeDecider) return "只有掷骰胜者可以决定开局 initiative";
      return teams.includes(spec.chosenTeam as string) ? null : "chosenTeam 非法";
    }
    case "setup_drop_zone": {
      if (ao.flow !== "setup_drop_zone") return "现在不是选择部署区边缘的阶段";
      const err = needTeam(); if (err) return err;
      if (spec.actorId !== state.initiative) return "只有拥有 initiative 的一方选择自己的部署边";
      return ["top","bottom","left","right"].includes(spec.edge as string) ? null : "edge 非法";
    }
    case "tp_roll": {
      if (ao.flow !== "initiative_roll" || state.phase !== "turning_point") return "现在不是回合 initiative 掷骰阶段";
      return teams.every((t) => ao.initiative.raw[t] === 0 && ao.initiative.modifier[t] === 0) ? null : "本回 initiative 已经掷过";
    }
    case "tp_initiative_card": {
      if (ao.flow !== "initiative_cards") return "现在不是使用 initiative 卡的阶段";
      const err = needTeam(); if (err) return err;
      if (spec.actorId !== state.activeTeam) return `现在轮到 ${state.activeTeam ?? "无"} 使用卡或 pass`;
      const hand = ao.initiative.hands[spec.actorId] ?? [];
      if (spec.card === "reroll") return hand.some((c) => c.kind === "reroll") ? null : "没有可用的 reroll 卡";
      if (spec.card === "modify") {
        if (!Number.isInteger(spec.delta) || spec.delta === 0 || !hand.some((c) => c.kind === "modify" && c.magnitude === Math.abs(spec.delta!))) return "没有与 delta 匹配的 modify 卡";
        return null;
      }
      return "card 必须是 reroll 或 modify";
    }
    case "tp_initiative_pass": {
      if (ao.flow !== "initiative_cards") return "现在不是使用 initiative 卡或 pass 的阶段";
      const err = needTeam(); if (err) return err;
      return spec.actorId === state.activeTeam ? null : `现在轮到 ${state.activeTeam ?? "无"} 使用卡或 pass`;
    }
    case "tp_decide": {
      if (ao.flow !== "initiative_decide") return "现在不是决定回 initiative 的阶段";
      if (spec.actorId !== state.initiativeDecider) return "只有 initiative 决定者可以选择";
      return teams.includes(spec.chosenTeam as string) ? null : "chosenTeam 非法";
    }
    case "primary_choose": {
      if (ao.flow !== "primary") return "现在不是选择 Primary Op 的阶段";
      const err = needTeam(); if (err) return err;
      if (ao.teams[spec.actorId]!.primary !== null) return "该队已经选择 Primary Op";
      return spec.category === "crit" || spec.category === "kill" || spec.category === "tac" ? null : "category 非法";
    }
    case "sequence_choose": {
      if (ao.flow !== "sequence") return "现在不是 Sequence Code 分配阶段";
      const need = approvedOpsSequenceChoice(state); if (!need) return "本回合 Sequence Code 已分配完";
      if (spec.actorId !== need.actor) return "现在轮到另一方分配 Sequence Code";
      if (!Number.isInteger(spec.code) || spec.code! < 1 || spec.code! > 6) return "code 必须是 1..6 的整数";
      if (Object.values(ao.objectives).some((o) => o.sequenceCode === spec.code)) return "该 code 本回合已被使用";
      return null;
    }
    case "gambit_pass": {
      if (ao.flow !== "gambit") return "现在不是 STRATEGIC GAMBIT 轮次";
      const err = needTeam(); if (err) return err;
      return spec.actorId === state.activeTeam ? null : `现在轮到 ${state.activeTeam ?? "无"} 使用或 pass STRATEGIC GAMBIT`;
    }
    case "gambit_use": {
      if (ao.flow !== "gambit") return "现在不是使用 STRATEGIC GAMBIT 的阶段";
      const err = needTeam(); if (err) return err; if (spec.actorId !== state.activeTeam) return `现在轮到 ${state.activeTeam ?? "无"} 使用或 pass STRATEGIC GAMBIT`;
      const st = ao.teams[spec.actorId]!; const available = approvedOpsAvailableGambit(state, spec.actorId);
      if (available === null || st.usedGambits.includes(st.tacOpId ?? "")) return "当前没有可用的已实现 STRATEGIC GAMBIT";
      const other = approvedOpsOtherTeam(state, spec.actorId);
      if (available === AO_TAC_SEEKERS || available === AO_TAC_TARGETED) {
        const side = available === AO_TAC_SEEKERS ? spec.actorId : other;
        const eligible = state.operatives.filter((o) => o.team === side && o.deployed && o.woundsCurrent > 0).map((o) => o.id);
        if (eligible.length > 2) {
          const ids = spec.operativeIds; if (!ids || ids.length !== 3 || new Set(ids).size !== 3 || ids.some((id) => !eligible.includes(id))) return "需要选择三名不同的存活且未失能干员";
        } else if ((spec.operativeIds?.length ?? 0) !== 0) return "仅一至两名合格干员时自动全部成为目标，不能另选";
      } else if (available === AO_TAC_RITUAL) {
        if (!spec.point || !aoLegalRitualPoint(state, spec.actorId, spec.point, params)) return "Ritual Site 必须完全在对手领地、距中立边至少5英寸（且不超出杀区）";
      }
      return null;
    }
    case "gambit_resolve": {
      if (ao.flow !== "gambit_respond" || !ao.pendingGambit) return "现在没有待回应的 STRATEGIC GAMBIT 选择";
      const p = ao.pendingGambit; if (spec.actorId !== p.responder) return `应由 ${p.responder} 回应此选择`;
      const ids = spec.operativeIds; if (!ids || ids.length !== Math.min(2, p.options.length) || new Set(ids).size !== ids.length || ids.some((id) => !p.options.includes(id))) return "回应方须选择规定数量的不同候选项";
      if (p.options.length < 3) return "待回应选择状态非法";
      return null;
    }
    default: return `未知 Approved Ops 动作 ${String(spec.op)}`;
  }
}

/**
 * A mission action taken during a Counteract window ends that counteraction (one 1AP action, [LR] p.1):
 * the legacy tail (finishCounteractionAction) is bypassed for approved_ops actions, so mark the
 * operative as counteracted this TP and hand the turn over exactly like advanceTurn would.
 */
function aoAfterCounteractionAction(state: GameState, actorId: string, params: RuleParams): void {
  const op = state.operatives.find((o) => o.id === actorId);
  if (!op) return;
  op.counteractedThisTp = true;
  op.onGuard = false;
  advanceTurn(state, params, op.team);
}

function applyApprovedOpsOperativeAction(state: GameState, spec: ApprovedOpsActionSpec, params: RuleParams): void {
  const ao = state.approvedOps!; const op = state.operatives.find((o) => o.id === spec.actorId)!;
  const team = op.team, other = approvedOpsOtherTeam(state, team), st = ao.teams[team]!;
  const windows = (ao.missionActionUse ??= {});
  const use = (windows[op.id] ??= { activation: [], counteraction: [] });
  (state.counteracting ? use.counteraction : use.activation).push(spec.op);
  if (spec.op === "claim_trophy") {
    const ix = st.trophyMarkers.findIndex((m) => m.id === spec.trophyId); if (ix < 0) return;
    st.trophyMarkers.splice(ix, 1); st.trophiesClaimedTp += 1;
    if (st.trophiesClaimedTp <= 2) scoreApprovedOpsVp(state, team, "tac", 1, "tac:claim-trophy");
    return;
  }
  const id = spec.objectiveId!; const o = ao.objectives[id]!;
  switch (spec.op) {
    case "secure": o.securedBy = team; break;
    case "loot": {
      o.lootedTp = state.tp;
      if (st.lootScoredThisTp < 2) { st.lootScoredThisTp += 1; scoreApprovedOpsVp(state, team, "crit", 1, "crit:loot"); }
      break;
    }
    case "transmit": o.transmittingBy = team; break;
    case "convert": if (o.alignedBy === other) o.alignedBy = null; else if (o.alignedBy === null) o.alignedBy = team; break;
    case "desecrate": o.consecratedBy = null; scoreApprovedOpsVp(state, team, "crit", 1, "crit:sacred-ground:desecrate"); break;
    case "extract_key": {
      const km = ao.keyMarkers[team]!; km.extracted = true; km.carrierId = op.id; km.position = { ...op.position };
      scoreApprovedOpsVp(state, team, "crit", 1, "crit:key-extraction:extract"); break;
    }
    case "direct_signal": {
      o.activatedBy = team; st.directSignalTp = state.tp;
      const n = aoControlledCount(state, team);
      if (n === 3) scoreApprovedOpsVp(state, team, "crit", 2, "crit:signal-pulse:direct");
      else if (n === 2) scoreApprovedOpsVp(state, team, "crit", 1, "crit:signal-pulse:direct");
      break;
    }
    case "input_code": {
      const dest = spec.destinationId!; ao.unlockTokenAt[team] = dest;
      const delta = dest === AO_CENTRE_OBJECTIVE_ID ? 1 : dest === aoOwnObjectiveId(other) ? 2 : 0;
      if (delta > 0) scoreApprovedOpsVp(state, team, "crit", delta, "crit:unlock-archeotech:first-input");
      break;
    }
  }
}

/**
 * Maximum number (capped at 2) of distinct eligible seeker -> objective pairs. Secondary text:
 * "for each objective marker contested by one or more friendly seeker operatives that are not
 * within control range of enemy operatives, score 1VP. Each seeker must contest a different
 * objective to score 2VP from this op." Counting objectives alone would let one seeker
 * contesting two markers score 2VP; a small bipartite matching enforces the different-seeker
 * requirement. `eligible` is already filtered to living, enemy-control-range-free seekers.
 */
function aoSeekerObjectiveMatches(state: GameState, eligible: Operative[], params: RuleParams): number {
  const centers = state.objectives.map((o) => objectiveCenterOnState(state, o.id)).filter((c): c is Point => c !== null);
  if (eligible.length === 0 || centers.length === 0) return 0;
  const edges = eligible.map((op) => centers.map((c) => aoWithinMarkerControl(op, c, params)));
  const owner: number[] = new Array(centers.length).fill(-1);
  const augment = (s: number, seen: boolean[]): boolean => {
    for (let j = 0; j < centers.length; j += 1) {
      if (!edges[s]![j] || seen[j]) continue;
      seen[j] = true;
      if (owner[j] === -1 || augment(owner[j]!, seen)) { owner[j] = s; return true; }
    }
    return false;
  };
  let matched = 0;
  for (let s = 0; s < eligible.length && matched < 2; s += 1) {
    if (augment(s, new Array(centers.length).fill(false))) matched += 1;
  }
  return matched;
}

/**
 * Deterministic auto-placement point for a Trophies marker (engineering assumption for the
 * optional "you can" placement; the secondary card text only requires the marker to be within
 * the incapacitated enemy operative's control range). The former code always used the victim's
 * position, which after a ranged kill can be far from every friendly operative, so the marker
 * could never be claimed. We choose the point nearest the victim that is within both the
 * victim's control range and a friendly operative's control range (measured like
 * `aoWithinMarkerControl`: base radius + 20/25.4" marker radius + controlRangeIn), so the
 * marker is legal per the card and claimable. Ties prefer the killing operative, then id order.
 * Returns null when no point satisfies both reach constraints; the caller then places nothing.
 */
export function aoTrophyPlacementPoint(state: GameState, team: TeamId, victim: Operative, params: RuleParams, preferredFriendlyId?: string): Point | null {
  const w = params.board.widthIn, h = params.board.depthIn;
  const reachVictim = victim.baseRadius + AO_MARKER_RADIUS_IN + params.controlRangeIn;
  const friends = state.operatives
    .filter((o) => o.team === team && o.deployed && o.woundsCurrent > 0 && o.id !== victim.id)
    .sort((x, y) => (x.id === preferredFriendlyId ? 0 : 1) - (y.id === preferredFriendlyId ? 0 : 1) || x.id.localeCompare(y.id));
  let best: { point: Point; dist: number } | null = null;
  for (const f of friends) {
    const reachFriend = f.baseRadius + AO_MARKER_RADIUS_IN + params.controlRangeIn;
    const d = distance(victim.position, f.position);
    if (d > reachVictim + reachFriend + 1e-9) continue; // the two control discs cannot meet
    let point: Point;
    if (d <= reachFriend + 1e-9) point = { ...victim.position }; // victim position already in friendly control
    else {
      const t = (d - reachFriend) / d; // nearest point to the victim inside the friendly control disc
      point = { x: victim.position.x + (f.position.x - victim.position.x) * t, y: victim.position.y + (f.position.y - victim.position.y) * t };
    }
    if (point.x < 0 || point.y < 0 || point.x > w || point.y > h) continue; // marker must stay on the killzone floor
    const dist = distance(victim.position, point);
    if (!best || dist < best.dist - 1e-12) best = { point, dist };
  }
  return best ? best.point : null;
}

/** End-of-turning-point scoring and battle-end primary resolution. */
export function settleApprovedOpsTurnEnd(state: GameState, params: RuleParams): void {
  const ao = state.approvedOps; if (!ao || ao.primaryRevealed) return;
  refreshApprovedOpsControllers(state, params);
  const teams = state.teams; const [a, b] = teams as [TeamId, TeamId];
  const award = (team: TeamId, category: ApprovedOpsCategory, delta: number, source: string) => scoreApprovedOpsVp(state, team, category, delta, source);
  // Ready-step/end-step critical op effects happen before their VP checks.
  if (ao.critOpId === AO_CRIT_SACRED && state.tp >= 2) {
    for (const o of Object.values(ao.objectives)) if (o.consecratedBy === null) {
      const ctl = state.objectives.find((x) => x.id === o.id)?.controller ?? null; if (ctl) o.consecratedBy = ctl;
    }
  }
  if (ao.critOpId === AO_CRIT_TRANSMISSION) for (const o of Object.values(ao.objectives)) {
    // No periodic explicit clearing: Transmission lasts until the next TP start, where enterApprovedOpsTurningPoint clears it.
  }
  if (ao.critOpId === AO_CRIT_SEQUENCE) {
    for (const o of state.objectives) { const ast = ao.objectives[o.id]; if (ast?.sequenceCode !== null && o.controller && ast) ao.teams[o.controller]!.sequenceCodes.push(ast.sequenceCode); }
    for (const o of Object.values(ao.objectives)) o.sequenceCode = null;
  }
  for (const team of teams) {
    const other = approvedOpsOtherTeam(state, team); const st = ao.teams[team]!;
    const controlled = aoControlledCount(state, team), enemyControlled = aoControlledCount(state, other);
    if (state.tp >= 2) {
      switch (ao.critOpId) {
        case AO_CRIT_SECURE:
          if (aoSecuredCount(state, team) > 0) award(team, "crit", 1, "crit:secure:any");
          if (aoSecuredCount(state, team) > aoSecuredCount(state, other)) award(team, "crit", 1, "crit:secure:more"); break;
        case AO_CRIT_TRANSMISSION:
          if (aoTransmittingCount(state, team) > 0) award(team, "crit", 1, "crit:transmission:any");
          if (aoTransmittingCount(state, team) > aoTransmittingCount(state, other)) award(team, "crit", 1, "crit:transmission:more"); break;
        case AO_CRIT_ALIGN: {
          const aligned = state.objectives.filter((o) => ao.objectives[o.id]?.alignedBy === team).length;
          if (aligned > 0) award(team, "crit", Math.min(2, aligned), "crit:align-data-spirits:end"); break;
        }
        case AO_CRIT_SACRED: {
          const sacred = state.objectives.filter((o) => o.controller === team && ao.objectives[o.id]?.consecratedBy === team).length;
          if (sacred > 0) award(team, "crit", sacred, "crit:sacred-ground:end"); break;
        }
        case AO_CRIT_KEY: if (controlled > enemyControlled) award(team, "crit", 1, "crit:key-extraction:more-controlled"); break;
        case AO_CRIT_SIGNAL:
          if (state.objectives.some((o) => o.controller === team && ao.objectives[o.id]?.activatedBy !== null)) award(team, "crit", 1, "crit:signal-pulse:end"); break;
        case AO_CRIT_UNLOCK: if (controlled > enemyControlled) award(team, "crit", 1, "crit:unlock-archeotech:more-controlled"); break;
      }
    }
    if (st.tacOpId === AO_TAC_SEEKERS && st.tacRevealed) {
      const eligible = st.seekers.map((id) => state.operatives.find((o) => o.id === id)).filter((o): o is Operative => !!o && o.deployed && o.woundsCurrent > 0 && o.team === team && !aoEnemyInControlRange(state, o, params));
      const n = aoSeekerObjectiveMatches(state, eligible, params);
      if (n > 0) award(team, "tac", n, "tac:seekers");
    }
    if (st.tacOpId === AO_TAC_SECURE_PERIMETER && st.tacRevealed && state.tp >= 2) {
      const enemyInOwnTerritory = state.operatives.some((o) => o.team === other && o.deployed && o.woundsCurrent > 0 && aoOpWhollyInTerritory(state, o, team, params));
      if (!enemyInOwnTerritory) award(team, "tac", 1, "tac:secure-perimeter:territory");
      const stat = (side: TeamId) => state.operatives.filter((o) => o.team === side && aoWithinCentreline(state, o, params)).reduce((sum, o) => sum + o.aplBase, 0);
      if (stat(team) > stat(other)) award(team, "tac", 1, "tac:secure-perimeter:centreline");
    }
    if (st.tacOpId === AO_TAC_RITUAL && st.tacRevealed && st.ritualSite && state.tp >= 2) {
      const r = aoRitualControl(state, team, params);
      if (r.controller === team) { award(team, "tac", 1, "tac:ritual:control"); if (!r.enemyContests) award(team, "tac", 1, "tac:ritual:uncontested"); }
    }
  }
  if (state.tp < params.turningPoints) return;
  // End-of-battle extras. Higher Kill grade uses the grade comparison, not raw kill count.
  for (const team of teams) { const other = approvedOpsOtherTeam(state, team); const st = ao.teams[team]!;
    if (st.killGrade > ao.teams[other]!.killGrade) award(team, "kill", 1, "kill:higher-grade");
    if (ao.critOpId === AO_CRIT_KEY) {
      const km = ao.keyMarkers[team]!; let center: Point | null; let markerId: string;
      const carrier = km.carrierId ? state.operatives.find((o) => o.id === km.carrierId) : undefined;
      if (km.extracted) {
        center = carrier && carrier.deployed && carrier.woundsCurrent > 0 ? carrier.position : km.position; markerId = aoOwnObjectiveId(team);
      } else { markerId = aoOwnObjectiveId(other); center = objectiveCenterOnState(state, markerId); }
      if (center) {
        const totals = aoObjectiveTotals(state, markerId, params, { center });
        const mine = totals[team] ?? 0, theirs = totals[other] ?? 0;
        if (mine > theirs) award(team, "crit", 2, "crit:key-extraction:terminal-control");
        else if (mine > 0) award(team, "crit", 1, "crit:key-extraction:terminal-contest");
      }
    }
    if (ao.critOpId === AO_CRIT_UNLOCK) {
      const token = ao.unlockTokenAt[team]; const ctl = state.objectives.find((o) => o.id === token)?.controller;
      if (ctl === team) {
        if (token === AO_CENTRE_OBJECTIVE_ID) award(team, "crit", 2, "crit:unlock-archeotech:terminal-centre");
        else if (token === aoOwnObjectiveId(other)) award(team, "crit", 3, "crit:unlock-archeotech:terminal-opponent");
      }
    }
    if (ao.critOpId === AO_CRIT_SEQUENCE) {
      const n = aoLongestConsecutiveStraight(st.sequenceCodes).length; if (n > 0) award(team, "crit", n, "crit:sequence-code:end");
    }
  }
  ao.primaryRevealed = true;
  for (const team of teams) {
    const st = ao.teams[team]!; if (!st.primary) continue;
    const bonus = Math.ceil(st.scores[st.primary] / 2); st.primaryBonus = bonus;
    if (bonus > 0) {
      ao.ledger.push({ seq: ao.ledger.length, tp: state.tp, team, category: "primary_bonus", delta: bonus, source: "primary:revealed-bonus-assumption", capped: false });
      state.vp = { ...state.vp, [team]: (state.vp[team] ?? 0) + bonus };
      state.vpLedger = [...state.vpLedger, { tp: state.tp, team, delta: bonus, reason: "approved_ops" }];
    }
  }
}

/** Called while the victim is still present at zero wounds and before removal. */
export function approvedOpsOnKill(state: GameState, killerId: string, victimId: string, params: RuleParams = KT3_PARAMS): void {
  const ao = state.approvedOps; if (!ao) return;
  const victim = state.operatives.find((o) => o.id === victimId); const killer = state.operatives.find((o) => o.id === killerId);
  if (!victim || !killer || victim.woundsCurrent > 0 || killer.woundsCurrent <= 0 || victim.team === killer.team) return;
  const team = killer.team, other = approvedOpsOtherTeam(state, team), st = ao.teams[team]!;
  if (st.creditedKillIds.includes(victimId)) return; st.creditedKillIds.push(victimId);
  st.kills += 1;
  const row = AO_KILL_THRESHOLDS[ao.startingEnemyCounts[team]!];
  if (row) while (st.killGrade < row.length && st.kills >= row[st.killGrade]!) {
    st.killGrade += 1; scoreApprovedOpsVp(state, team, "kill", 1, "kill:threshold-" + st.killGrade);
  }
  if (st.tacOpId === AO_TAC_TARGETED && st.tacRevealed && st.targets.includes(victimId)) scoreApprovedOpsVp(state, team, "tac", 1, "tac:targeted-for-elimination");
  if (st.tacOpId === AO_TROPHIES && st.trophiesPlaced < 6) {
    // Optional placement is auto-exercised at the nearest legal point that is also within a
    // friendly operative's control range so the marker can actually be claimed; when no such
    // point exists the optional rule is simply not used (no marker, no counter increment).
    const point = aoTrophyPlacementPoint(state, team, victim, params, killerId);
    if (point) {
      st.trophyMarkers.push({ id: "ao-trophy-" + team + "-" + (st.trophiesPlaced + 1), position: point });
      st.trophiesPlaced += 1; st.tacRevealed = true;
    }
  }
  for (const owner of state.teams) { const km = ao.keyMarkers[owner]!; if (km.carrierId === victimId) { km.carrierId = null; km.position = { ...victim.position }; } }
}

/** Full validation for callers that invoke an Action without engine.commit's generic operative gate. */
export function approvedOpsCanExecute(state: GameState, spec: ApprovedOpsActionSpec, params: RuleParams): string | null {
  const err = approvedOpsActivationGate(state, spec, params); if (err) return err;
  if (!isApprovedOpsOperativeAction(spec.op)) return null;
  const op = state.operatives.find((o) => o.id === spec.actorId); if (!op) return "找不到干员";
  if (state.counteracting) return state.activeOperativeId === op.id ? null : `${op.id} 不是当前反制中的干员`;
  if (state.activeOperativeId !== op.id) return `${op.id} 不是当前激活中的干员`;
  if (!op.activationStarted) return `${op.id} 尚未开始激活`;
  if (op.activationState !== "ready") return `${op.id} 已 expended`;
  if (op.order === null) return `${op.id} 尚未选定 order`;
  if (aoEffectiveApl(op) - op.aplSpent < 1) return `${op.id} 的 APL 已用尽`;
  return null;
}

const AO_ACTION_NAMES: readonly ApprovedOpsActionName[] = [
  "setup_choose_tac", "setup_roll", "setup_decide", "setup_drop_zone",
  "tp_roll", "tp_initiative_card", "tp_initiative_pass", "tp_decide",
  "primary_choose", "sequence_choose", "gambit_use", "gambit_resolve", "gambit_pass",
  "secure", "loot", "transmit", "convert", "desecrate", "extract_key",
  "direct_signal", "input_code", "claim_trophy",
];
export function checkApprovedOpsActionSpec(raw: unknown): { ok: true; spec: ApprovedOpsActionSpec } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "Approved Ops 动作参数应为对象" };
  const r = raw as Record<string, unknown>;
  const bad = (key: string): { ok: false; error: string } => ({ ok: false, error: `Approved Ops 字段 ${key} 非法` });
  if (typeof r.id !== "string" || !r.id) return bad("id");
  if (typeof r.actorId !== "string" || !r.actorId) return bad("actorId");
  if (typeof r.op !== "string" || !(AO_ACTION_NAMES as readonly string[]).includes(r.op)) return bad("op");
  const spec: ApprovedOpsActionSpec = { id: r.id, kind: "approved_ops", actorId: r.actorId, op: r.op as ApprovedOpsActionName };
  const str = (key: "tacOpId"|"chosenTeam"|"objectiveId"|"destinationId"|"trophyId"): void | {ok:false;error:string} => {
    if (r[key] === undefined) return; if (typeof r[key] !== "string" || !r[key]) return bad(key); spec[key] = r[key] as string;
  };
  for (const key of ["tacOpId","chosenTeam","objectiveId","destinationId","trophyId"] as const) { const e = str(key); if (e) return e; }
  if (r.edge !== undefined) { if (!["top","bottom","left","right"].includes(String(r.edge))) return bad("edge"); spec.edge = r.edge as BoardEdge; }
  if (r.card !== undefined) { if (r.card !== "reroll" && r.card !== "modify") return bad("card"); spec.card = r.card; }
  if (r.delta !== undefined) { if (!Number.isInteger(r.delta)) return bad("delta"); spec.delta = r.delta as number; }
  if (r.category !== undefined) { if (!["crit","kill","tac"].includes(String(r.category))) return bad("category"); spec.category = r.category as ApprovedOpsCategory; }
  if (r.code !== undefined) { if (!Number.isInteger(r.code)) return bad("code"); spec.code = r.code as number; }
  if (r.operativeIds !== undefined) { if (!Array.isArray(r.operativeIds) || !r.operativeIds.every((id) => typeof id === "string" && id.length > 0)) return bad("operativeIds"); spec.operativeIds = [...r.operativeIds] as string[]; }
  if (r.point !== undefined) {
    const p = r.point as Record<string, unknown> | null;
    if (!p || typeof p !== "object" || typeof p.x !== "number" || typeof p.y !== "number" || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return bad("point");
    spec.point = { x: p.x, y: p.y };
  }
  return { ok: true, spec };
}

export function approvedOpsAction(spec: ApprovedOpsActionSpec, params: RuleParams): Action {
  const cost = { ap: isApprovedOpsOperativeAction(spec.op) ? 1 : 0 };
  return {
    id: spec.id, kind: "approved_ops", actorId: spec.actorId, cost, spec,
    canExecute: (state, ctx) => approvedOpsCanExecute(state, spec, ctx.params) === null,
    apply: (state, ctx) => {
      const err = approvedOpsCanExecute(state, spec, ctx.params) ?? approvedOpsActivationGate(state, spec, ctx.params);
      if (err) return { aborted: true, reason: err };
      return applyApprovedOpsSpec(state, spec, ctx.params);
    },
  };
}
