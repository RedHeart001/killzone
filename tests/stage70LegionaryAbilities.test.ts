/** Stage 70 acceptance: official LEGIONARIES abilities Icon Bearer and Favoured of the Dark Gods. */
import { beforeAll, describe, expect, it } from "vitest";
import { hasLegionaryAbility } from "../src/engine/abilities";
import { auditState } from "../src/engine/audit";
import { hashJson, stateHash } from "../src/engine/canonical";
import { commit, enterTurningPoint } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { GameState, Operative, ReplayLog, TeamId } from "../src/engine/types";
import { chooseAiAction } from "../src/ai/driver";
import { createApprovedOpsGame, syntheticApprovedOpsRoster } from "../src/data/approvedOpsGame";
import { LEGIONARY_ABILITY_RULES, LEGIONARY_IMPLEMENTED_ABILITY_IDS } from "../src/data/legionaries";
import type { Roster } from "../src/data/roster";
import { applyAction, reportForSession, type UiGameSession } from "../src/ui/engineBridge";
import {
  AO_CENTRE_OBJECTIVE_ID,
  aoEffectiveApl,
  aoObjectiveTotals,
  aoOwnObjectiveId,
  aoRitualControl,
  aoWithinMarkerControl,
  applyApprovedOpsSpec,
  approvedOpsAction,
  objectiveCenterOnState,
  refreshApprovedOpsControllers,
  type ApprovedOpsActionSpec,
} from "../src/engine/approvedOps";

const P = KT3_PARAMS;
const ALPHA = "alpha";
const BETA = "beta";
const CRIT = "OP-CRIT-2026-01";
const ALPHA_TAC = "OP-TAC-2026-SECURITY-01";
const BETA_TAC = "OP-TAC-2026-SEEKANDDESTROY-01";
const CENTRE = AO_CENTRE_OBJECTIVE_ID;
const ALPHA_OBJ = aoOwnObjectiveId(ALPHA);
let seq = 0;

/** Same six legal Legionary roles as the synthetic roster, with the warrior replaced by the official ICON BEARER. */
function iconRoster(prefix: "alpha" | "beta"): Roster<string> {
  const base = syntheticApprovedOpsRoster(prefix);
  return { ...base, operatives: base.operatives.map((op) => op.role === "warrior"
    ? { ...op, role: "icon_bearer", loadout: ["boltgun", "fists"] }
    : op) };
}
function iconGame(seed = "stage70-fixture", legionaryAbilities = true): GameState {
  return createApprovedOpsGame({
    seed, alpha: iconRoster(ALPHA), beta: iconRoster(BETA), critOpId: CRIT,
    alphaTacOpId: ALPHA_TAC, betaTacOpId: BETA_TAC, legionaryAbilities,
  });
}
function iconOf(state: GameState, team: TeamId): Operative {
  const op = state.operatives.find((o) => o.team === team && hasLegionaryAbility(o, "favoured_of_the_dark_gods"));
  if (!op) throw new Error("fixture lacks Favoured operative for " + team);
  return op;
}
function nonIconOf(state: GameState, team: TeamId): Operative {
  const op = state.operatives.find((o) => o.team === team && !hasLegionaryAbility(o, "favoured_of_the_dark_gods"));
  if (!op) throw new Error("fixture lacks non-icon operative for " + team);
  return op;
}
function place(state: GameState, opId: string, x: number, y: number): Operative {
  const op = state.operatives.find((o) => o.id === opId)!;
  op.deployed = true; op.position = { x, y }; op.order = "engage"; op.activationState = "ready";
  op.activationStarted = false; op.aplSpent = 0; op.actionsUsed = new Set(); op.weaponsUsed = [];
  return op;
}
function specOf(input: Omit<ApprovedOpsActionSpec, "id" | "kind">): ApprovedOpsActionSpec {
  return { id: "stage70-test:" + (seq += 1), kind: "approved_ops", ...input };
}
function applySpec(state: GameState, input: Omit<ApprovedOpsActionSpec, "id" | "kind">): GameState {
  return applyApprovedOpsSpec(state, specOf(input), P);
}
function commitSpec(state: GameState, input: Omit<ApprovedOpsActionSpec, "id" | "kind">): GameState {
  const result = commit(state, approvedOpsAction(specOf(input), P), { params: P });
  if (!result.ok) throw new Error("Stage70 fixture rejected: " + result.reason + " " + result.detail);
  return result.state;
}
function abilityEntries(state: GameState): Array<{ tp: number; team: string; delta: number; reason: string }> {
  return state.cpLedger.filter((e) => e.reason === "approved_ops_ability")
    .map(({ tp, team, delta, reason }) => ({ tp, team, delta, reason }));
}
function rollToInitiativeDecide(state: GameState): GameState {
  let s = applySpec(state, { op: "tp_roll", actorId: "alpha" });
  for (let guard = 0; s.approvedOps!.flow === "initiative_cards"; guard += 1) {
    if (guard > 20) throw new Error("initiative pass loop did not settle");
    s = applySpec(s, { op: "tp_initiative_pass", actorId: s.activeTeam! });
  }
  if (s.approvedOps!.flow !== "initiative_decide" || !s.initiativeDecider) {
    throw new Error("fixture did not reach initiative_decide: " + s.approvedOps!.flow);
  }
  return s;
}
/** Opening through setup -> TP1 initiative_decide, with no operatives deployed by the setup flow. */
function readyToTaint(seed: string, abilities = true): GameState {
  let s = iconGame(seed, abilities);
  s = applySpec(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: ALPHA_TAC });
  s = applySpec(s, { op: "setup_choose_tac", actorId: BETA, tacOpId: BETA_TAC });
  s.rng = { seed, drawn: 0 };
  s = applySpec(s, { op: "setup_roll", actorId: "alpha" });
  s = applySpec(s, { op: "setup_decide", actorId: s.initiativeDecider!, chosenTeam: ALPHA });
  s = applySpec(s, { op: "setup_drop_zone", actorId: s.initiative!, edge: "top" });
  enterTurningPoint(s, 1);
  return rollToInitiativeDecide(s);
}
function contestCentreAtReady(state: GameState, alphaOffset = 0, betaOffset = 1): Operative[] {
  const center = objectiveCenterOnState(state, CENTRE)!;
  return [
    place(state, iconOf(state, ALPHA).id, center.x, center.y + alphaOffset),
    place(state, nonIconOf(state, BETA).id, center.x, center.y + betaOffset),
  ];
}
function decideInitiative(state: GameState): GameState {
  return commitSpec(state, { op: "tp_decide", actorId: state.initiativeDecider!, chosenTeam: ALPHA });
}

describe("Stage 70 LEGIONARIES official ability registration", () => {
  it("registers both official rule texts as implemented and leaves only Grisly Mark unimplemented", () => {
    const rules = new Map(LEGIONARY_ABILITY_RULES.map((r) => [r.id, r]));
    expect(rules.get("icon_bearer")).toMatchObject({
      name: "Icon Bearer", implemented: true,
      text: "Whenever determining control of a marker, treat this operative’s APL stat as 1 higher. Note this isn’t a change to its APL stat, so any changes are cumulative with this.",
      effects: ["approved_ops_objective_marker_control_total_plus_1_not_apl_stat_change"],
    });
    expect(rules.get("icon_bearer")!.source).toContain("本地官方 PDF 原文");
    expect(rules.get("favoured_of_the_dark_gods")).toMatchObject({
      name: "Favoured of the Dark Gods", implemented: true,
      text: "In the Ready step of each Strategy phase, if this operative controls an objective marker that isn’t tainted, that objective marker is tainted for the battle and you gain 1CP. Note that if any operative (including enemy operatives) has tainted an objective marker, you cannot taint that objective marker.",
      effects: ["approved_ops_ready_step_taint_controlled_untainted_objective_for_battle_gain_1cp"],
    });
    expect(rules.get("favoured_of_the_dark_gods")!.source).toContain("本地官方 PDF 原文");
    expect(LEGIONARY_ABILITY_RULES.filter((r) => !r.implemented).map((r) => r.id)).toEqual(["grisly_mark"]);
    expect(LEGIONARY_IMPLEMENTED_ABILITY_IDS).toContain("icon_bearer");
    expect(LEGIONARY_IMPLEMENTED_ABILITY_IDS).toContain("favoured_of_the_dark_gods");
  });
});

describe("Stage 70 Icon Bearer objective-marker totals", () => {
  it("breaks a marker-control tie with +1 only while the flag is on, cumulatively with other APL changes", () => {
    const s = iconGame("stage70-icon-totals");
    const center = objectiveCenterOnState(s, CENTRE)!;
    // Opposite sides of the same marker: both within marker reach, neither within the other's control range.
    const [icon, enemy] = contestCentreAtReady(s, -2.4, 2.4);
    expect(aoWithinMarkerControl(icon, center, P)).toBe(true);
    expect(aoWithinMarkerControl(enemy, center, P)).toBe(true);
    expect(icon).toBe(iconOf(s, ALPHA));
    expect(hasLegionaryAbility(icon, "favoured_of_the_dark_gods")).toBe(true);
    expect(aoEffectiveApl(icon)).toBe(3);
    expect(aoEffectiveApl(enemy)).toBe(3);
    expect(aoObjectiveTotals(s, CENTRE, P)).toEqual({ alpha: 4, beta: 3 });
    expect(refreshApprovedOpsControllers(s, P)).toBe(true);
    expect(s.objectives.find((o) => o.id === CENTRE)!.controller).toBe("alpha");
    // The 1 is not an APL-stat or resource change.
    expect(icon.aplBase).toBe(3);
    expect(icon.aplBonusThisTp).toBeUndefined();
    expect(icon.aplSpent).toBe(0);
    expect(icon.activationState).toBe("ready");
    // Changes to the real APL stat are cumulative with Icon Bearer: normal 3 + 1 APL + 1 marker bonus = 5.
    const buffed = structuredClone(s);
    buffed.operatives.find((o) => o.id === icon.id)!.aplBonusThisTp = 1;
    expect(aoEffectiveApl(buffed.operatives.find((o) => o.id === icon.id)!)).toBe(4);
    expect(aoObjectiveTotals(buffed, CENTRE, P)).toEqual({ alpha: 5, beta: 3 });
  });
  it("has no effect when legionaryAbilities is disabled, for dead/undeployed/out-of-range operatives, or on ritual control", () => {
    const off = iconGame("stage70-icon-off", false);
    expect(off.legionaryAbilities).toBeUndefined();
    const center = objectiveCenterOnState(off, CENTRE)!;
    contestCentreAtReady(off, -2.4, 2.4);
    expect(aoObjectiveTotals(off, CENTRE, P)).toEqual({ alpha: 3, beta: 3 });
    refreshApprovedOpsControllers(off, P);
    expect(off.objectives.find((o) => o.id === CENTRE)!.controller).toBeNull();

    const s = iconGame("stage70-icon-boundaries");
    const c = objectiveCenterOnState(s, CENTRE)!;
    const [icon, enemy] = contestCentreAtReady(s, -2.4, 2.4);
    // Ritual uses real APL: both are in the ritual site and each counts 3, so it is tied.
    s.approvedOps!.teams.alpha.ritualSite = { ...c };
    expect(aoRitualControl(s, ALPHA, P)).toEqual({ controller: null, enemyContests: true });
    expect(aoObjectiveTotals(s, CENTRE, P)).toEqual({ alpha: 4, beta: 3 });

    const dead = structuredClone(s);
    dead.operatives.find((o) => o.id === icon.id)!.woundsCurrent = 0;
    expect(aoObjectiveTotals(dead, CENTRE, P)).toEqual({ alpha: 0, beta: 3 });
    const away = structuredClone(s);
    away.operatives.find((o) => o.id === icon.id)!.position = { x: c.x + 4, y: c.y };
    expect(aoObjectiveTotals(away, CENTRE, P)).toEqual({ alpha: 0, beta: 3 });
    const undeployed = structuredClone(s);
    undeployed.operatives.find((o) => o.id === icon.id)!.deployed = false;
    expect(aoObjectiveTotals(undeployed, CENTRE, P)).toEqual({ alpha: 0, beta: 3 });
    expect(aoObjectiveTotals(s, CENTRE, { ...P, controlRangeIn: 0 } as typeof P).alpha).toBe(0);
    void enemy;
  });
});

describe("Stage 70 Favoured of the Dark Gods Ready-step ability", () => {
  it("taints the controlled untainted marker in TP1 Ready step and grants exactly 1 CP through the real action gate", () => {
    let s = readyToTaint("stage70-favoured-tp1");
    const center = objectiveCenterOnState(s, CENTRE)!;
    const [icon] = contestCentreAtReady(s);
    expect(center.x).toBe(15);
    expect(icon.team).toBe(ALPHA);
    const beforeCp = { ...s.cp };
    const after = decideInitiative(s);
    expect(after.initiative).toBe(ALPHA);
    expect(after.approvedOps!.flow).toBe("primary");
    expect(after.approvedOps!.primaryRevealed).toBe(false);
    expect(after.strategyStep).toBe("primary");
    expect(after.objectives.find((o) => o.id === CENTRE)!.controller).toBe(ALPHA);
    expect(after.approvedOps!.objectives[CENTRE]!.taintedBy).toBe(ALPHA);
    expect(after.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBeUndefined();
    expect(after.approvedOps!.objectives[aoOwnObjectiveId(BETA)]!.taintedBy).toBeUndefined();
    expect(abilityEntries(after)).toEqual([{ tp: 1, team: ALPHA, delta: 1, reason: "approved_ops_ability" }]);
    expect(after.cp.alpha - beforeCp.alpha).toBe(P.firstStrategyPhaseCp + 1);
    expect(after.cp.beta - beforeCp.beta).toBe(P.firstStrategyPhaseCp);
    const audit = auditState(after, P);
    expect(audit.errors).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(audit.cp.errors).toEqual([]);
    // Ready-step cleanup ran, but the printed APL stat is still 3.
    const iconAfter = after.operatives.find((o) => o.id === icon.id)!;
    expect(aoEffectiveApl(iconAfter)).toBe(3);
    expect(iconAfter.aplSpent).toBe(0);
    expect(iconAfter.activationState).toBe("ready");
  });
  it("does not taint or grant CP when disabled, when only the enemy Favoured contests, or when the marker is already tainted", () => {
    let off = readyToTaint("stage70-favoured-off", false);
    contestCentreAtReady(off);
    let before = { ...off.cp };
    let after = decideInitiative(off);
    expect(after.objectives.find((o) => o.id === CENTRE)!.controller).toBeNull();
    expect(after.approvedOps!.objectives[CENTRE]!.taintedBy).toBeUndefined();
    expect(abilityEntries(after)).toEqual([]);
    expect(after.cp.alpha - before.alpha).toBe(P.firstStrategyPhaseCp);
    expect(after.cp.beta - before.beta).toBe(P.firstStrategyPhaseCp);
    expect(auditState(after, P).ok).toBe(true);

    let enemyContest = readyToTaint("stage70-favoured-enemy-contest");
    const center = objectiveCenterOnState(enemyContest, CENTRE)!;
    const [a1, a2] = enemyContest.operatives.filter((o) => o.team === ALPHA && !hasLegionaryAbility(o, "favoured_of_the_dark_gods"));
    place(enemyContest, a1!.id, center.x, center.y);
    place(enemyContest, a2!.id, center.x + 0.5, center.y);
    place(enemyContest, iconOf(enemyContest, BETA).id, center.x, center.y + 1);
    // Alpha controls 6 to Beta's 3 + 1 Icon bonus; Beta's Favoured operative is present but not in control.
    refreshApprovedOpsControllers(enemyContest, P);
    expect(enemyContest.objectives.find((o) => o.id === CENTRE)!.controller).toBe(ALPHA);
    expect(aoObjectiveTotals(enemyContest, CENTRE, P)).toEqual({ alpha: 6, beta: 4 });
    before = { ...enemyContest.cp };
    after = decideInitiative(enemyContest);
    expect(after.objectives.find((o) => o.id === CENTRE)!.controller).toBe(ALPHA);
    expect(after.approvedOps!.objectives[CENTRE]!.taintedBy).toBeUndefined();
    expect(abilityEntries(after)).toEqual([]);
    expect(after.cp.beta - before.beta).toBe(P.firstStrategyPhaseCp);
    expect(auditState(after, P).ok).toBe(true);

    for (const owner of [ALPHA, BETA] as const) {
      let prior = readyToTaint("stage70-favoured-prior-" + owner);
      contestCentreAtReady(prior);
      refreshApprovedOpsControllers(prior, P);
      prior.approvedOps!.objectives[CENTRE]!.taintedBy = owner;
      before = { ...prior.cp };
      after = decideInitiative(prior);
      expect(after.approvedOps!.objectives[CENTRE]!.taintedBy).toBe(owner);
      expect(abilityEntries(after)).toEqual([]);
      expect(after.cp.alpha - before.alpha).toBe(P.firstStrategyPhaseCp);
      expect(after.cp.beta - before.beta).toBe(P.firstStrategyPhaseCp);
      expect(auditState(after, P).ok).toBe(true);
    }
  });
  it("evaluates every controlled untainted marker separately and keeps a taint for the battle across TP2", () => {
    let s = readyToTaint("stage70-favoured-markers");
    const center = objectiveCenterOnState(s, CENTRE)!;
    // Synthetic overlapping-marker fixture: move Alpha's own objective centre onto the contested centre.
    s.objectives.find((o) => o.id === ALPHA_OBJ)!.zone = [
      { x: center.x - 2.5, y: center.y - 2.5 }, { x: center.x + 2.5, y: center.y - 2.5 },
      { x: center.x + 2.5, y: center.y + 2.5 }, { x: center.x - 2.5, y: center.y + 2.5 },
    ];
    contestCentreAtReady(s);
    const before = { ...s.cp };
    let after = decideInitiative(s);
    expect(after.objectives.find((o) => o.id === ALPHA_OBJ)!.controller).toBe(ALPHA);
    expect(after.objectives.find((o) => o.id === CENTRE)!.controller).toBe(ALPHA);
    expect(after.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(after.approvedOps!.objectives[CENTRE]!.taintedBy).toBe(ALPHA);
    expect(abilityEntries(after)).toEqual([
      { tp: 1, team: ALPHA, delta: 1, reason: "approved_ops_ability" },
      { tp: 1, team: ALPHA, delta: 1, reason: "approved_ops_ability" },
    ]);
    expect(after.cp.alpha - before.alpha).toBe(P.firstStrategyPhaseCp + 2);
    expect(after.cp.beta - before.beta).toBe(P.firstStrategyPhaseCp);
    expect(auditState(after, P).ok).toBe(true);

    const next = structuredClone(after);
    enterTurningPoint(next, 2);
    expect(next.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    const priorAbilityEntries = abilityEntries(next);
    // In TP2 the enemy now controls both tainted markers with its own Favoured operative. It cannot re-taint them.
    place(next, iconOf(next, ALPHA).id, 1, 1);
    place(next, iconOf(next, BETA).id, center.x, center.y);
    const readyToDecide = rollToInitiativeDecide(next);
    const cpBefore = { ...readyToDecide.cp };
    const ledgerLength = readyToDecide.cpLedger.length;
    const tp2 = decideInitiative(readyToDecide);
    expect(tp2.initiative).toBe(ALPHA);
    expect(tp2.operatives.find((o) => o.id === iconOf(tp2, BETA).id)!.team).toBe(BETA);
    expect(tp2.objectives.find((o) => o.id === ALPHA_OBJ)!.controller).toBe(BETA);
    expect(tp2.objectives.find((o) => o.id === CENTRE)!.controller).toBe(BETA);
    expect(tp2.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(tp2.approvedOps!.objectives[CENTRE]!.taintedBy).toBe(ALPHA);
    expect(abilityEntries(tp2)).toEqual(priorAbilityEntries);
    expect(abilityEntries(tp2)).toHaveLength(2);
    expect(tp2.cpLedger.slice(ledgerLength).some((e) => e.reason === "approved_ops_ability")).toBe(false);
    expect(tp2.cp.alpha - cpBefore.alpha).toBe(P.laterStrategyPhaseCp.withInitiative);
    expect(tp2.cp.beta - cpBefore.beta).toBe(P.laterStrategyPhaseCp.withoutInitiative);
    expect(auditState(tp2, P).ok).toBe(true);
  });
});

interface CompletedGame {
  state: GameState;
  replay: ReplayLog;
  initial: GameState;
  alpha: Roster<string>;
  beta: Roster<string>;
  session: UiGameSession;
  steps: number;
}
let completed: CompletedGame;
const FULL_GAME_HASH = "e449a2006b81da26ee79bbdf00ef623f4ee225256e96c5557280f71d8bae115c";
function playCompletedGame(): CompletedGame {
  const seed = "ao-lead-ai-probe";
  const alpha = iconRoster(ALPHA);
  const beta = iconRoster(BETA);
  const initial = createApprovedOpsGame({ seed, alpha, beta, critOpId: CRIT, alphaTacOpId: ALPHA_TAC, betaTacOpId: BETA_TAC, legionaryAbilities: true });
  let state = initial;
  let replay = createReplay(seed, P.edition);
  let steps = 0;
  for (; steps < 3000 && state.phase !== "game_end"; steps += 1) {
    const pick = chooseAiAction(state, P);
    const result = applyAction(state, replay, pick.action, P);
    if (!result.ok) throw new Error("accepted game candidate rejected at " + steps + ": " + result.reason + " " + result.detail);
    state = result.state;
    replay = result.replay;
  }
  const session: UiGameSession = { state, replay, params: P, seed, initial, rosters: { alpha, beta } };
  return { state, replay, initial, alpha, beta, session, steps };
}

describe("Stage 70 accepted seeded full game, snapshot and report", () => {
  beforeAll(() => { completed = playCompletedGame(); }, 30_000);
  it("produces the recorded deterministic battle with a natural Favoured taint and CP, accepted replay, export/import, and report", () => {
    const { state, replay, initial, session, steps } = completed;
    expect(steps).toBe(276);
    expect(state.phase).toBe("game_end");
    expect(state.tp).toBe(4);
    expect(replay.steps).toHaveLength(steps);
    expect(state.approvedOps!.primaryRevealed).toBe(true);
    expect(stateHash(state)).toBe(FULL_GAME_HASH);
    expect(stateHash(initial)).not.toBe(FULL_GAME_HASH);
    expect(state.cpLedger.some((e) => e.reason === "approved_ops_ability")).toBe(true);
    expect(abilityEntries(state)).toEqual([{ tp: 2, team: ALPHA, delta: 1, reason: "approved_ops_ability" }]);
    expect(state.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(state.approvedOps!.objectives[CENTRE]!.taintedBy).toBeUndefined();
    expect(state.approvedOps!.objectives[aoOwnObjectiveId(BETA)]!.taintedBy).toBeUndefined();
    const audit = auditState(state, P);
    expect(audit.errors).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(state.cp).toEqual(audit.cp.actual);
    expect(state.cp).toEqual(audit.cp.reconciled);

    const raw = exportSnapshot(state, replay, P);
    const restored = importSnapshot(raw, P.edition, P);
    expect(restored.state).toEqual(state);
    expect(restored.replay).toEqual(replay);
    expect(restored.state.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(exportSnapshot(restored.state, restored.replay, P)).toBe(raw);

    const report = reportForSession(session);
    expect(report.error).toBeNull();
    expect(report.replayed).toBe(true);
    expect(report.report.steps).toBe(steps);
    expect(report.report.damageSource).toBe("replay");
    expect(report.report.approvedOps).toEqual(state.approvedOps);
    expect(report.report.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(report.report.cpTotals.closing).toEqual(state.cp);
    expect(report.report.tp).toBe(4);
  }, 30_000);
  it("accepts optional taint absence but rejects unknown-team or null taint on an otherwise rehashed snapshot", () => {
    const { state, replay } = completed;
    const raw = exportSnapshot(state, replay, P);
    const parsed = JSON.parse(raw) as { state: { approvedOps: { objectives: Record<string, { taintedBy?: unknown }> } }; stateHash: string };
    expect(parsed.state.approvedOps.objectives[ALPHA_OBJ]!.taintedBy).toBe(ALPHA);
    expect(state.casualties).toContain("ao-beta-butcher");
    expect(state.operatives.some((o) => o.id === "ao-beta-butcher")).toBe(false);
    // Dead operatives remain valid historical references for kill credit, but invented ids do not.
    const ghost = structuredClone(parsed) as typeof parsed & { state: { approvedOps: { teams: { alpha: { creditedKillIds: string[] } } } } };
    ghost.state.approvedOps.teams.alpha.creditedKillIds.push("ao-ghost");
    ghost.stateHash = hashJson(ghost.state);
    expect(() => importSnapshot(JSON.stringify(ghost), P.edition, P)).toThrow(/creditedKillIds.*ao-ghost/);
    for (const invalid of ["charlie", null]) {
      const tampered = structuredClone(parsed);
      tampered.state.approvedOps.objectives[ALPHA_OBJ]!.taintedBy = invalid;
      tampered.stateHash = hashJson(tampered.state);
      expect(() => importSnapshot(JSON.stringify(tampered), P.edition, P)).toThrow(/taintedBy/);
    }
    // Existing snapshots do not contain this optional key. Removing a taint without changing CP still validates at the shape layer.
    const optional = structuredClone(parsed);
    delete optional.state.approvedOps.objectives[ALPHA_OBJ]!.taintedBy;
    optional.stateHash = hashJson(optional.state);
    expect(importSnapshot(JSON.stringify(optional), P.edition, P).state.approvedOps!.objectives[ALPHA_OBJ]!.taintedBy).toBeUndefined();
  }, 30_000);
});
