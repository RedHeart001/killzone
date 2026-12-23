/**
 * Approved Ops 2026 kernel tests — synthetic board, secondary-source transcription.
 *
 * These tests exercise the engine kernel's behaviour against the secondary-source card
 * summaries in src/data/approvedOps2026.ts (official: false) on the synthetic board only.
 * They are NOT an official-conformance suite; see rules-notes.md §76 for provenance and
 * the list of open assumptions. Tests marked "engineering assumption" pin an implementation
 * choice that is not confirmed by official rules text.
 */
import { describe, expect, it } from "vitest";
import type { Action, GameState, Operative, TeamId } from "../src/engine/types";
import { commit, enterTurningPoint, legalActions } from "../src/engine/engine";
import { enumerateCandidates } from "../src/ai/candidates";
import { stateHash } from "../src/engine/canonical";
import { d6At } from "../src/engine/rng";
import { KT3_PARAMS } from "../src/engine/params";
import { createApprovedOpsGame, syntheticApprovedOpsRoster } from "../src/data/approvedOpsGame";
import {
  AO_CENTRE_OBJECTIVE_ID, AO_CRIT_ALIGN, AO_CRIT_KEY, AO_CRIT_LOOT, AO_CRIT_SACRED, AO_CRIT_SECURE, AO_MARKER_RADIUS_IN,
  AO_CRIT_SEQUENCE, AO_CRIT_SIGNAL, AO_CRIT_TRANSMISSION, AO_CRIT_UNLOCK, AO_KILL_THRESHOLDS, AO_TAC_RITUAL,
  AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, AO_TAC_TARGETED, AO_TROPHIES,
  aoEffectiveApl, aoEnemyInControlRange, aoLegalRitualPoint, aoLongestConsecutiveStraight, aoObjectiveTotals, aoOwnObjectiveId, aoRitualControl, aoWithinCentreline,
  aoTrophyPlacementPoint, aoWithinMarkerControl, applyApprovedOpsSpec, approvedOpsAction,
  approvedOpsActivationGate, approvedOpsAvailableGambit, approvedOpsCanExecute, approvedOpsOnKill, checkApprovedOpsActionSpec,
  approvedOpsOtherTeam, approvedOpsSequenceChoice, enterApprovedOpsTurningPoint,
  placeApprovedOpsObjectives, refreshApprovedOpsControllers, scoreApprovedOpsVp,
  settleApprovedOpsTurnEnd,
  type ApprovedOpsActionSpec, type InitiativeCard,
} from "../src/engine/approvedOps";

const P = KT3_PARAMS;
const ctx = { params: P };
const ALPHA = "alpha";
const BETA = "beta";
let seq = 0;

type SpecInput = Omit<ApprovedOpsActionSpec, "id" | "kind">;
function specOf(input: SpecInput): ApprovedOpsActionSpec { return { id: "ao-test:" + (seq += 1), kind: "approved_ops", ...input }; }
/** Narrow an Action to its Approved Ops spec (optional chaining alone does not narrow a union property). */
function aoSpecOf(a: Action): ApprovedOpsActionSpec | null { return a.spec && a.spec.kind === "approved_ops" ? a.spec : null; }
function applySpec(state: GameState, input: SpecInput): GameState { return applyApprovedOpsSpec(state, specOf(input), P); }
function gate(state: GameState, input: SpecInput): string | null { return approvedOpsActivationGate(state, specOf(input), P); }
function canDo(state: GameState, input: SpecInput): string | null { return approvedOpsCanExecute(state, specOf(input), P); }
function act(state: GameState, input: SpecInput): GameState {
  const r = commit(state, approvedOpsAction(specOf(input), P), ctx);
  if (!r.ok) throw new Error("commit failed: " + r.reason + " " + r.detail);
  return r.state;
}
function legal(state: GameState): Action[] { return legalActions(enumerateCandidates(state, P), state, ctx); }
function commitOk(state: GameState, action: Action): GameState {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error("commit failed: " + r.reason + " " + r.detail);
  return r.state;
}

function fresh(critOpId: string, alphaTac: string = AO_TAC_SEEKERS, betaTac: string = AO_TAC_SECURE_PERIMETER, seed = "ao-kernel"): GameState {
  return createApprovedOpsGame({ seed, alpha: syntheticApprovedOpsRoster("alpha"), beta: syntheticApprovedOpsRoster("beta"), critOpId, alphaTacOpId: alphaTac, betaTacOpId: betaTac });
}

/** Deterministic search for a seed with the wanted first dice (d6At(seed, 0..)). */
function findSeed(pred: (seed: string) => boolean): string {
  for (let i = 0; i < 20000; i += 1) { const seed = "ao-seed-" + i; if (pred(seed)) return seed; }
  throw new Error("no deterministic seed found");
}

/** After Tac Ops are chosen: setup roll-off (ties re-rolled) → flow setup_decide. */
function setupRollState(seed: string, crit = AO_CRIT_SECURE, alphaTac = AO_TAC_SEEKERS, betaTac = AO_TAC_SECURE_PERIMETER): GameState {
  let s = fresh(crit, alphaTac, betaTac, seed);
  s = applySpec(s, { op: "setup_choose_tac", actorId: "alpha", tacOpId: alphaTac });
  s = applySpec(s, { op: "setup_choose_tac", actorId: "beta", tacOpId: betaTac });
  s.rng = { seed, drawn: 0 };
  s = applySpec(s, { op: "setup_roll", actorId: "alpha" });
  return s;
}

/** setup roll-off / decide / drop zone done: phase deploy with both drop zones + objective zones. */
function setupToDeploy(seed = "ao-setup", chosenInitiative: TeamId = "alpha", edge: "top" | "bottom" | "left" | "right" = "top", crit = AO_CRIT_SECURE, alphaTac = AO_TAC_SEEKERS, betaTac = AO_TAC_SECURE_PERIMETER): GameState {
  let s = setupRollState(seed, crit, alphaTac, betaTac);
  s = applySpec(s, { op: "setup_decide", actorId: s.initiativeDecider!, chosenTeam: chosenInitiative });
  s = applySpec(s, { op: "setup_drop_zone", actorId: s.initiative!, edge });
  return s;
}

/** A state parked at the start of `tp`'s initiative roll-off (no operatives were deployed). */
function initiativeRollState(tp: number, crit = AO_CRIT_SECURE, alphaTac = AO_TAC_SEEKERS, betaTac = AO_TAC_SECURE_PERIMETER): GameState {
  const s = setupToDeploy("ao-init", "alpha", "top", crit, alphaTac, betaTac);
  enterTurningPoint(s, tp);
  return s;
}

/** Loads a deterministic RNG state so the next `tp_roll` uses d6At(seed, 0..1). */
function withRollRng(state: GameState, seed: string): GameState { state.rng = { seed, drawn: 0 }; return state; }

/** Drive the opening through real candidates/commits (deploy included) to TP1 firefight. */
function reachFirefight(seed = "ao-kernel-ff", crit = AO_CRIT_SECURE, alphaTac = AO_TAC_SEEKERS, betaTac = AO_TAC_SECURE_PERIMETER): GameState {
  let s = fresh(crit, alphaTac, betaTac, seed);
  for (let guard = 0; guard < 300 && s.approvedOps!.flow !== "firefight"; guard += 1) {
    const list = legal(s);
    if (!list.length) throw new Error("no legal candidate at flow " + s.approvedOps!.flow + " phase " + s.phase);
    const flow = s.approvedOps!.flow;
    const ao = (a: Action) => (a.spec?.kind === "approved_ops" ? a.spec : null);
    let pick: Action | undefined;
    if (flow === "setup_tac") pick = list.find((a) => ao(a)?.tacOpId === alphaTac) ?? list.find((a) => ao(a)?.tacOpId === betaTac) ?? list[0];
    else if (flow === "setup_decide" || flow === "initiative_decide") pick = list.find((a) => ao(a)?.chosenTeam === "alpha") ?? list[0];
    else if (flow === "primary") pick = list.find((a) => a.actorId === "alpha") ?? list[0];
    else if (flow === "initiative_cards") pick = list.find((a) => ao(a)?.op === "tp_initiative_pass") ?? list[0];
    else if (s.phase === "deploy") pick = list.find((a) => a.kind === "deploy");
    else pick = list[0];
    if (!pick) throw new Error("no pick at flow " + flow);
    s = commitOk(s, pick);
  }
  if (s.approvedOps!.flow !== "firefight") throw new Error("did not reach firefight");
  return s;
}

/** In firefight: activate / immediately end activation until both teams are expended and the TP ends. */
function expendAll(state: GameState): GameState {
  let s = state;
  for (let guard = 0; guard < 200 && s.phase === "turning_point" && s.subPhase === "firefight"; guard += 1) {
    const list = legal(s);
    let pick: Action | undefined;
    if (s.activeOperativeId) pick = list.find((a) => a.kind === "end_activation");
    else pick = list.find((a) => a.kind === "activate") ?? list.find((a) => a.kind === "skip_counteract") ?? list.find((a) => a.kind === "counteract");
    if (!pick) throw new Error("no firefight candidate at tp " + s.tp + " active " + s.activeTeam);
    s = commitOk(s, pick);
  }
  return s;
}

/** Direct combat state: TP `tp`, firefight, alpha has initiative; objectives placed for top/bottom zones. */
function combatState(critOpId: string, alphaTac: string = AO_TAC_SEEKERS, betaTac: string = AO_TAC_SECURE_PERIMETER, tp = 2): GameState {
  const s = fresh(critOpId, alphaTac, betaTac, "ao-combat-" + critOpId + "-" + tp);
  s.approvedOps!.dropEdges = { alpha: "top", beta: "bottom" };
  placeApprovedOpsObjectives(s, P);
  s.approvedOps!.flow = "firefight";
  s.phase = "turning_point"; s.tp = tp; s.subPhase = "firefight"; s.strategyStep = null;
  s.initiative = "alpha"; s.activeTeam = "alpha"; s.initiativeDecider = null;
  s.activeOperativeId = null; s.counteracting = false;
  return s;
}

/** Deploy + position one operative. */
function place(s: GameState, opId: string, x: number, y: number): Operative {
  const op = s.operatives.find((o) => o.id === opId)!;
  op.deployed = true; op.position = { x, y }; op.order = "engage"; op.activationState = "ready";
  op.activationStarted = false; op.aplSpent = 0; op.actionsUsed = new Set(); op.weaponsUsed = [];
  return op;
}

/** Start a normal activation for one operative (direct state setup, not through setOrder). */
function activate(s: GameState, opId: string): GameState {
  const op = s.operatives.find((o) => o.id === opId)!;
  s.activeOperativeId = opId; s.counteracting = false; s.activeTeam = op.team;
  op.activationStarted = true; op.activationState = "ready"; op.order = "engage"; op.aplSpent = 0;
  op.actionsUsed = new Set(); op.weaponsUsed = [];
  return s;
}

/** Start a counteraction for one expended operative (direct state setup). */
function counteractWith(s: GameState, opId: string): GameState {
  const op = s.operatives.find((o) => o.id === opId)!;
  s.activeOperativeId = opId; s.counteracting = true; s.activeTeam = op.team;
  op.activationState = "expended"; op.activationStarted = false; op.order = "engage";
  return s;
}

function refresh(s: GameState): GameState { refreshApprovedOpsControllers(s, P); return s; }

/** Replace an objective's synthetic zone so its centre sits at (x, y). */
function setObjectiveCenter(s: GameState, id: string, x: number, y: number): void {
  const o = s.objectives.find((o) => o.id === id)!;
  o.zone = [{ x: x - 2.5, y: y - 2.5 }, { x: x + 2.5, y: y - 2.5 }, { x: x + 2.5, y: y + 2.5 }, { x: x - 2.5, y: y + 2.5 }];
}

// Board: 30 x 22 in. Default objective centres: alpha (15,5), centre (15,11), beta (15,17).
const ALPHA_OBJ = aoOwnObjectiveId("alpha");
const BETA_OBJ = aoOwnObjectiveId("beta");
const CENTRE = AO_CENTRE_OBJECTIVE_ID;

describe("setup & initiative flow (TP1-4)", () => {
  it("setup_tac only allows implemented, archetype-allowed Tac Ops and advances after both teams choose", () => {
    let s = fresh(AO_CRIT_SECURE);
    expect(s.approvedOps!.flow).toBe("setup_tac");
    expect(gate(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: AO_TAC_SEEKERS })).toBeNull();
    expect(gate(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: "OP-TAC-2026-RECON-01" })).not.toBeNull(); // data-only, not allowed
    expect(gate(s, { op: "setup_choose_tac", actorId: BETA, tacOpId: AO_TROPHIES })).toBeNull();
    expect(gate(s, { op: "setup_choose_tac", actorId: "gamma", tacOpId: AO_TAC_SEEKERS })).not.toBeNull();
    s = applySpec(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: AO_TAC_SEEKERS });
    expect(s.approvedOps!.flow).toBe("setup_tac");
    expect(gate(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: AO_TAC_SECURE_PERIMETER })).not.toBeNull();
    s = applySpec(s, { op: "setup_choose_tac", actorId: BETA, tacOpId: AO_TAC_SECURE_PERIMETER });
    expect(s.approvedOps!.flow).toBe("setup_roll");
    expect(s.approvedOps!.teams.alpha!.tacOpId).toBe(AO_TAC_SEEKERS);
    expect(s.approvedOps!.teams.beta!.tacOpId).toBe(AO_TAC_SECURE_PERIMETER);
    expect(s.approvedOps!.initiative.hands.alpha).toEqual([]);
    expect(s.approvedOps!.initiative.hands.beta).toEqual([]);
  });

  it("setup roll-off re-rolls ties and hands out no initiative card yet", () => {
    const seed = findSeed((x) => d6At(x, 0) === d6At(x, 1) && d6At(x, 2) !== d6At(x, 3));
    let s = fresh(AO_CRIT_SECURE);
    s = applySpec(s, { op: "setup_choose_tac", actorId: ALPHA, tacOpId: AO_TAC_SEEKERS });
    s = applySpec(s, { op: "setup_choose_tac", actorId: BETA, tacOpId: AO_TAC_SECURE_PERIMETER });
    s.rng = { seed, drawn: 0 };
    s = applySpec(s, { op: "setup_roll", actorId: ALPHA });
    expect(s.rng.drawn).toBe(4); // first pair tied and was re-rolled
    const expected = d6At(seed, 2) > d6At(seed, 3) ? ALPHA : BETA;
    expect(s.approvedOps!.initiativeWinner).toBe(expected);
    expect(s.initiativeDecider).toBe(expected);
    expect(s.approvedOps!.flow).toBe("setup_decide");
    expect(s.approvedOps!.initiative.raw).toEqual({ alpha: d6At(seed, 2), beta: d6At(seed, 3) });
    expect(s.approvedOps!.initiative.hands.alpha).toEqual([]);
    expect(s.approvedOps!.initiative.hands.beta).toEqual([]);
  });

  it("setup_decide: only the roll-off winner chooses; the opponent of the initiative holder gets the Re-roll card", () => {
    const seed = findSeed((x) => d6At(x, 0) !== d6At(x, 1));
    let s = setupRollState(seed);
    const winner = s.initiativeDecider!;
    const loser = winner === ALPHA ? BETA : ALPHA;
    expect(s.approvedOps!.flow).toBe("setup_decide");
    expect(gate(s, { op: "setup_decide", actorId: loser, chosenTeam: ALPHA })).not.toBeNull();
    expect(gate(s, { op: "setup_decide", actorId: winner, chosenTeam: "gamma" })).not.toBeNull();
    expect(gate(s, { op: "setup_decide", actorId: winner, chosenTeam: ALPHA })).toBeNull();
    expect(gate(s, { op: "setup_decide", actorId: winner, chosenTeam: BETA })).toBeNull();
    s = applySpec(s, { op: "setup_decide", actorId: winner, chosenTeam: ALPHA });
    expect(s.initiative).toBe(ALPHA);
    expect(s.approvedOps!.flow).toBe("setup_drop_zone");
    expect(s.activeTeam).toBe(ALPHA);
    expect(gate(s, { op: "setup_drop_zone", actorId: BETA, edge: "top" })).not.toBeNull();
    expect(gate(s, { op: "setup_drop_zone", actorId: ALPHA, edge: "top" })).toBeNull();
    s = applySpec(s, { op: "setup_drop_zone", actorId: ALPHA, edge: "left" });
    expect(s.approvedOps!.dropEdges).toEqual({ alpha: "left", beta: "right" });
    expect(Object.keys(s.dropZones).sort()).toEqual(["alpha", "beta"]);
    expect(s.approvedOps!.flow).toBe("deploy");
    expect(s.phase).toBe("deploy");
    expect(s.approvedOps!.initiative.hands.alpha).toEqual([]);
    expect(s.approvedOps!.initiative.hands.beta).toMatchObject([{ kind: "reroll" }]);
    const centers = s.objectives.map((o) => ({ x: o.zone.reduce((a, p) => a + p.x, 0) / o.zone.length, y: o.zone.reduce((a, p) => a + p.y, 0) / o.zone.length }));
    expect(centers).toEqual([{ x: 5, y: 11 }, { x: 15, y: 11 }, { x: 25, y: 11 }]); // left/right drop zones relocate the markers
    // The other choice of initiative holder flips who gets the Re-roll card and the drop edges.
    let t = setupRollState(seed);
    t = applySpec(t, { op: "setup_decide", actorId: t.initiativeDecider!, chosenTeam: BETA });
    t = applySpec(t, { op: "setup_drop_zone", actorId: BETA, edge: "top" });
    expect(t.approvedOps!.initiative.hands.alpha.map((c) => c.kind)).toEqual(["reroll"]);
    expect(t.approvedOps!.initiative.hands.beta).toEqual([]);
    expect(t.approvedOps!.dropEdges).toEqual({ alpha: "bottom", beta: "top" });
  });

  it("TP roll-off: a tie is legal (no re-roll) and the player who currently has initiative loses it", () => {
    const tieSeed = findSeed((x) => d6At(x, 0) === d6At(x, 1));
    let s = initiativeRollState(1);
    expect(s.initiative).toBe(ALPHA); // chosen in setup by setupToDeploy
    s = withRollRng(s, tieSeed);
    expect(gate(s, { op: "tp_roll", actorId: ALPHA })).toBeNull();
    s = applySpec(s, { op: "tp_roll", actorId: ALPHA });
    expect(s.rng.drawn).toBe(2); // tie is kept; the roll-off is not repeated
    expect(s.approvedOps!.initiative.raw.alpha).toBe(d6At(tieSeed, 0));
    expect(s.approvedOps!.initiative.raw.alpha).toBe(s.approvedOps!.initiative.raw.beta);
    expect(s.approvedOps!.initiative.rollLoser).toBe(ALPHA); // tied player with initiative is the loser
    expect(s.approvedOps!.flow).toBe("initiative_cards");
    expect(s.activeTeam).toBe(ALPHA); // loser acts first
    const modCard = s.approvedOps!.initiative.hands.alpha.find((c) => c.kind === "modify");
    expect(modCard?.magnitude).toBe(1);
    // beta still holds the Re-roll card from setup (non-initiative player at setup)
    expect(s.approvedOps!.initiative.hands.beta.map((c) => c.kind)).toEqual(["reroll"]);
    s = applySpec(s, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(s.approvedOps!.flow).toBe("initiative_cards");
    expect(s.activeTeam).toBe(BETA);
    s = applySpec(s, { op: "tp_initiative_pass", actorId: BETA });
    expect(s.approvedOps!.flow).toBe("initiative_decide");
    expect(s.approvedOps!.initiativeWinner).toBe(BETA); // tie winner = the player without initiative
    expect(s.initiativeDecider).toBe(BETA);
  });

  it("TP1-3 roll-off loser gains the modifier card equal to the TP number; TP4 grants none", () => {
    for (const tp of [1, 2, 3, 4] as const) {
      let s = initiativeRollState(tp);
      const seed = findSeed((x) => d6At(x, 0) !== d6At(x, 1));
      s = withRollRng(s, seed);
      const before: Record<TeamId, InitiativeCard[]> = { alpha: [...s.approvedOps!.initiative.hands.alpha], beta: [...s.approvedOps!.initiative.hands.beta] };
      s = applySpec(s, { op: "tp_roll", actorId: ALPHA });
      const loser: TeamId = d6At(seed, 0) < d6At(seed, 1) ? ALPHA : BETA;
      const other: TeamId = loser === ALPHA ? BETA : ALPHA;
      expect(s.approvedOps!.initiative.rollLoser).toBe(loser);
      expect(s.activeTeam).toBe(loser);
      expect(s.approvedOps!.flow).toBe("initiative_cards");
      const beforeMods = before[loser].filter((c) => c.kind === "modify");
      const afterMods = s.approvedOps!.initiative.hands[loser].filter((c) => c.kind === "modify");
      if (tp <= 3) {
        expect(afterMods.length).toBe(beforeMods.length + 1);
        expect(afterMods[afterMods.length - 1]!.magnitude).toBe(tp);
      } else {
        expect(afterMods.length).toBe(beforeMods.length); // no TP4 card
      }
      expect(s.approvedOps!.initiative.hands[other]).toEqual(before[other]); // winner gets no card
    }
  });

  it("numeric modifiers are unclamped: totals may exceed 6 or fall below 1", () => {
    let s = initiativeRollState(3);
    const ao = s.approvedOps!;
    ao.flow = "initiative_cards"; s.activeTeam = ALPHA;
    ao.initiative.raw = { alpha: 5, beta: 1 }; ao.initiative.modifier = { alpha: 0, beta: 0 }; ao.initiative.passed = { alpha: false, beta: false };
    ao.initiative.hands.alpha = [{ id: "m3", kind: "modify", magnitude: 3 }];
    ao.initiative.hands.beta = [];
    expect(gate(s, { op: "tp_initiative_card", actorId: ALPHA, card: "modify", delta: 4 })).not.toBeNull();
    expect(gate(s, { op: "tp_initiative_card", actorId: ALPHA, card: "modify", delta: 0 })).not.toBeNull();
    expect(gate(s, { op: "tp_initiative_card", actorId: ALPHA, card: "modify", delta: 3 })).toBeNull();
    s = applySpec(s, { op: "tp_initiative_card", actorId: ALPHA, card: "modify", delta: 3 });
    expect(s.approvedOps!.initiative.modifier.alpha).toBe(3);
    expect(s.approvedOps!.initiative.raw.alpha).toBe(5);
    expect(s.activeTeam).toBe(BETA);
    expect(s.approvedOps!.initiative.passed.alpha).toBe(false);
    s = applySpec(s, { op: "tp_initiative_pass", actorId: BETA });
    s = applySpec(s, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(s.approvedOps!.flow).toBe("initiative_decide");
    expect(s.approvedOps!.initiativeWinner).toBe(ALPHA); // 5+3=8 beats 1

    let t = initiativeRollState(3);
    const bo = t.approvedOps!;
    bo.flow = "initiative_cards"; t.activeTeam = ALPHA;
    bo.initiative.raw = { alpha: 2, beta: 6 }; bo.initiative.modifier = { alpha: 0, beta: 0 }; bo.initiative.passed = { alpha: false, beta: false };
    bo.initiative.hands.alpha = [{ id: "m3", kind: "modify", magnitude: 3 }];
    bo.initiative.hands.beta = [];
    t = applySpec(t, { op: "tp_initiative_card", actorId: ALPHA, card: "modify", delta: -3 });
    expect(t.approvedOps!.initiative.modifier.alpha).toBe(-3);
    t = applySpec(t, { op: "tp_initiative_pass", actorId: BETA });
    t = applySpec(t, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(t.approvedOps!.initiativeWinner).toBe(BETA); // 2-3=-1 is a legal, losing total
  });

  it("using the Re-roll card after a numeric modifier replaces the modification with the new die", () => {
    const seed = findSeed((x) => d6At(x, 0) < 4);
    let s = initiativeRollState(1);
    const ao = s.approvedOps!;
    ao.flow = "initiative_cards"; s.activeTeam = ALPHA;
    ao.initiative.raw = { alpha: 2, beta: 4 }; ao.initiative.modifier = { alpha: 3, beta: 0 }; ao.initiative.passed = { alpha: false, beta: false };
    ao.initiative.hands.alpha = [{ id: "r", kind: "reroll" }];
    ao.initiative.hands.beta = [];
    s = withRollRng(s, seed);
    s = applySpec(s, { op: "tp_initiative_card", actorId: ALPHA, card: "reroll" });
    expect(s.approvedOps!.initiative.raw.alpha).toBe(d6At(seed, 0));
    expect(s.approvedOps!.initiative.modifier.alpha).toBe(0); // +3 no longer applies
    expect(s.approvedOps!.initiative.hands.alpha).toEqual([]);
    expect(s.activeTeam).toBe(BETA);
    expect(s.rng.drawn).toBe(1);
    expect(gate(s, { op: "tp_initiative_card", actorId: BETA, card: "reroll" })).not.toBeNull(); // no Re-roll in hand
    s = applySpec(s, { op: "tp_initiative_pass", actorId: BETA });
    s = applySpec(s, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(s.approvedOps!.flow).toBe("initiative_decide");
    expect(s.approvedOps!.initiativeWinner).toBe(BETA); // the new die (<4) loses; the old 2+3 would have won
  });

  it("cards and passes alternate; a card resets the pass sequence and the setup Re-roll is usable in TP1", () => {
    const seed = findSeed((x) => d6At(x, 0) < d6At(x, 1)); // alpha loses the TP1 roll-off
    let s = initiativeRollState(1);
    s = withRollRng(s, seed);
    s = applySpec(s, { op: "tp_roll", actorId: ALPHA });
    expect(s.activeTeam).toBe(ALPHA);
    expect(s.approvedOps!.initiative.hands.beta.map((c) => c.kind)).toEqual(["reroll"]); // Re-roll from setup
    expect(gate(s, { op: "tp_initiative_pass", actorId: BETA })).not.toBeNull();
    expect(gate(s, { op: "tp_initiative_card", actorId: BETA, card: "reroll" })).not.toBeNull();
    s = applySpec(s, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(s.approvedOps!.flow).toBe("initiative_cards");
    expect(s.activeTeam).toBe(BETA);
    expect(s.approvedOps!.initiative.passed.alpha).toBe(true);
    // beta uses the setup Re-roll: both pass flags reset and the turn returns to alpha
    s.rng = { seed: "ao-alt-rr", drawn: 0 };
    const newBeta = d6At("ao-alt-rr", 0);
    s = applySpec(s, { op: "tp_initiative_card", actorId: BETA, card: "reroll" });
    expect(s.approvedOps!.initiative.raw.beta).toBe(newBeta);
    expect(s.activeTeam).toBe(ALPHA);
    expect(s.approvedOps!.initiative.passed.alpha).toBe(false);
    expect(s.approvedOps!.initiative.passed.beta).toBe(false);
    expect(s.approvedOps!.initiative.hands.beta).toEqual([]);
    s = applySpec(s, { op: "tp_initiative_pass", actorId: ALPHA });
    expect(s.approvedOps!.flow).toBe("initiative_cards");
    s = applySpec(s, { op: "tp_initiative_pass", actorId: BETA });
    expect(s.approvedOps!.flow).toBe("initiative_decide");
    const ra = s.approvedOps!.initiative.raw.alpha, rb = newBeta;
    const expectedWinner = ra === rb ? BETA : ra > rb ? ALPHA : BETA; // tie → player without prior initiative
    expect(s.approvedOps!.initiativeWinner).toBe(expectedWinner);
  });

  it("CP: TP1 both +1; TP2+ follows KT3_PARAMS laterStrategyPhaseCp (+1 initiative / +2 non-initiative)", () => {
    const seed = findSeed((x) => d6At(x, 0) !== d6At(x, 1));
    let s = initiativeRollState(1);
    s = withRollRng(s, seed);
    s = applySpec(s, { op: "tp_roll", actorId: ALPHA });
    while (s.approvedOps!.flow === "initiative_cards") s = applySpec(s, { op: "tp_initiative_pass", actorId: s.activeTeam! });
    expect(s.approvedOps!.flow).toBe("initiative_decide");
    const decider = s.initiativeDecider!;
    const before = { ...s.cp };
    expect(gate(s, { op: "tp_decide", actorId: decider === ALPHA ? BETA : ALPHA, chosenTeam: ALPHA })).not.toBeNull();
    s = applySpec(s, { op: "tp_decide", actorId: decider, chosenTeam: ALPHA });
    expect(s.cp.alpha).toBe(before.alpha + 1);
    expect(s.cp.beta).toBe(before.beta + 1);
    expect(s.cpLedger.filter((e) => e.reason === "strategy_phase_gain")).toEqual([
      { tp: 1, team: ALPHA, delta: 1, reason: "strategy_phase_gain" },
      { tp: 1, team: BETA, delta: 1, reason: "strategy_phase_gain" },
    ]);
    expect(s.approvedOps!.flow).toBe("primary"); // TP1: primary selection precedes the firefight

    let t = initiativeRollState(2);
    t.cp = { alpha: 5, beta: 5 }; t.cpLedger = [];
    t = withRollRng(t, seed);
    t = applySpec(t, { op: "tp_roll", actorId: ALPHA });
    while (t.approvedOps!.flow === "initiative_cards") t = applySpec(t, { op: "tp_initiative_pass", actorId: t.activeTeam! });
    t = applySpec(t, { op: "tp_decide", actorId: t.initiativeDecider!, chosenTeam: BETA });
    expect(P.laterStrategyPhaseCp).toEqual({ withInitiative: 1, withoutInitiative: 2 });
    expect(t.cp.beta).toBe(5 + P.laterStrategyPhaseCp.withInitiative);
    expect(t.cp.alpha).toBe(5 + P.laterStrategyPhaseCp.withoutInitiative);
    expect(t.initiative).toBe(BETA);
    expect(t.approvedOps!.flow).toBe("gambit");
    expect(t.strategyStep).toBe("gambits");
    expect(t.activeTeam).toBe(BETA);
  });

  it("a new turning point runs the Ready step: operatives become ready and TP2 firefight has legal actions", () => {
    let s = reachFirefight("ao-ready", AO_CRIT_SECURE);
    expect(s.tp).toBe(1);
    s = expendAll(s);
    expect(s.tp).toBe(2);
    expect(s.approvedOps!.flow).toBe("initiative_roll");
    expect(s.operatives.filter((o) => o.deployed).every((o) => o.activationState === "expended")).toBe(true);
    s = commitOk(s, legal(s).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "tp_roll")!);
    while (s.approvedOps!.flow === "initiative_cards") {
      s = commitOk(s, legal(s).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "tp_initiative_pass")!);
    }
    s = commitOk(s, legal(s).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "tp_decide" && a.spec.chosenTeam === "alpha")!);
    expect(s.tp).toBe(2);
    const deployed = s.operatives.filter((o) => o.deployed);
    expect(deployed.length).toBe(12);
    expect(deployed.every((o) => o.activationState === "ready")).toBe(true);
    expect(deployed.every((o) => !o.activationStarted && o.aplSpent === 0 && o.actionsUsed.size === 0 && o.weaponsUsed.length === 0)).toBe(true);
    expect(s.approvedOps!.flow).toBe("gambit");
    while (s.approvedOps!.flow === "gambit") {
      s = commitOk(s, legal(s).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_pass")!);
    }
    expect(s.approvedOps!.flow).toBe("firefight");
    expect(s.activeTeam).toBe("alpha");
    expect(legal(s).some((a) => a.kind === "activate")).toBe(true);
  });
});

function setTac(s: GameState, team: TeamId, tacOpId: string, revealed = true): GameState {
  const st = s.approvedOps!.teams[team]!;
  st.tacOpId = tacOpId; st.tacRevealed = revealed;
  return s;
}
function obj(s: GameState, id: string) { return s.approvedOps!.objectives[id]!; }
function scores(s: GameState, team: TeamId) { return s.approvedOps!.teams[team]!.scores; }
function ledger(s: GameState, source: string) { return s.approvedOps!.ledger.filter((e) => e.source === source); }

describe("mission-action gate: repeat guard, counteraction window, AP cost & enemy control range", () => {
  it("a named mission action is once per activation; a different mission action in the same activation stays legal", () => {
    let s = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SECURE_PERIMETER);
    setTac(s, "alpha", AO_TROPHIES, true);
    place(s, "ao-alpha-lead", 15, 5);
    setObjectiveCenter(s, CENTRE, 16, 5);
    s.approvedOps!.teams.alpha!.trophyMarkers.push({ id: "tro-1", position: { x: 15.5, y: 5 } });
    refresh(s);
    activate(s, "ao-alpha-lead");
    expect(gate(s, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "tro-1" })).toBeNull();
    s = act(s, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "tro-1" });
    expect(scores(s, "alpha").tac).toBe(1);
    expect(gate(s, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toBeNull();
    s = act(s, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(obj(s, ALPHA_OBJ).securedBy).toBe("alpha");
    expect(gate(s, { op: "secure", actorId: "ao-alpha-lead", objectiveId: CENTRE })).toContain("已执行过 secure 行动");
    expect(gate(s, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "tro-1" })).toContain("已执行过 claim_trophy 行动");
    // a different operative opens its own activation window
    place(s, "ao-alpha-anointed", 16, 5); refresh(s);
    activate(s, "ao-alpha-anointed");
    expect(gate(s, { op: "secure", actorId: "ao-alpha-anointed", objectiveId: CENTRE })).toBeNull();
    s = act(s, { op: "secure", actorId: "ao-alpha-anointed", objectiveId: CENTRE });
    expect(obj(s, CENTRE).securedBy).toBe("alpha");
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(2);
    expect(s.approvedOps!.missionActionUse!["ao-alpha-lead"]!.activation).toEqual(["claim_trophy", "secure"]);
  });

  it("a mission action taken while counteracting ends the counteraction, marks the operative counteracted, and cannot be repeated that TP", () => {
    let s = combatState(AO_CRIT_SECURE);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-beta-lead", 15, 17);
    s.operatives.find((o) => o.id === "ao-alpha-lead")!.activationState = "expended";
    s.activeTeam = "alpha"; s.activeOperativeId = null; s.counteracting = false; refresh(s);
    const list = legal(s);
    expect(list.some((a) => a.kind === "counteract" && a.actorId === "ao-alpha-lead")).toBe(true);
    s = commitOk(s, list.find((a) => a.kind === "counteract" && a.actorId === "ao-alpha-lead")!);
    expect(s.counteracting).toBe(true);
    expect(s.activeOperativeId).toBe("ao-alpha-lead");
    const secure = legal(s).filter((a) => aoSpecOf(a)?.op === "secure");
    expect(secure.some((a) => aoSpecOf(a)?.objectiveId === ALPHA_OBJ)).toBe(true);
    s = commitOk(s, secure.find((a) => aoSpecOf(a)?.objectiveId === ALPHA_OBJ)!);
    const lead = s.operatives.find((o) => o.id === "ao-alpha-lead")!;
    expect(obj(s, ALPHA_OBJ).securedBy).toBe("alpha");
    expect(lead.counteractedThisTp).toBe(true);
    expect(lead.aplSpent).toBe(0); // counteraction actions carry no APL bookkeeping (legacy treatment)
    expect(s.counteracting).toBe(false);
    expect(s.activeOperativeId).toBeNull();
    expect(s.activeTeam).toBe("beta"); // advanceTurn handed the turn to the team with ready operatives
    expect(s.approvedOps!.missionActionUse!["ao-alpha-lead"]!.counteraction).toContain("secure");
    expect(s.approvedOps!.missionActionUse!["ao-alpha-lead"]!.activation).toEqual([]);
    // no second counteraction this TP: the window offers only skip_counteract for alpha
    s.activeTeam = "alpha"; s.activeOperativeId = null;
    const after = legal(s);
    expect(after.some((a) => a.kind === "counteract")).toBe(false);
    expect(after.some((a) => a.kind === "skip_counteract")).toBe(true);
  });

  it("mission actions need TP2+, an active operative, no enemy in its control range, and spend 1AP from the APL budget", () => {
    const one = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 1);
    place(one, "ao-alpha-lead", 15, 5); refresh(one); activate(one, "ao-alpha-lead");
    expect(gate(one, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toContain("第一回合");

    let s = combatState(AO_CRIT_SECURE);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 6); place(s, "ao-beta-lead", 15.5, 5); refresh(s);
    activate(s, "ao-alpha-lead");
    expect(gate(s, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toContain("控制范围");
    expect(gate(s, { op: "secure", actorId: "ao-alpha-anointed", objectiveId: ALPHA_OBJ })).toContain("激活");
    s.operatives.find((o) => o.id === "ao-alpha-lead")!.woundsCurrent = 0;
    expect(gate(s, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).not.toBeNull();

    let a = combatState(AO_CRIT_SECURE);
    place(a, "ao-alpha-lead", 15, 5); setObjectiveCenter(a, CENTRE, 16, 5); refresh(a);
    activate(a, "ao-alpha-lead");
    a = act(a, { op: "secure", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(a.operatives.find((o) => o.id === "ao-alpha-lead")!.aplSpent).toBe(1);
    expect(a.operatives.find((o) => o.id === "ao-alpha-lead")!.actionsUsed.has("approved_ops")).toBe(true);
    place(a, "ao-alpha-anointed", 16, 5); refresh(a);
    activate(a, "ao-alpha-anointed");
    expect(canDo(a, { op: "secure", actorId: "ao-alpha-anointed", objectiveId: CENTRE })).toBeNull();
    a.operatives.find((o) => o.id === "ao-alpha-anointed")!.aplSpent = 3;
    expect(canDo(a, { op: "secure", actorId: "ao-alpha-anointed", objectiveId: CENTRE })).toContain("APL");
  });
});

// ---------------------------------------------------------------------------
// Crit Ops 01-09: all cards through direct state setup, end-of-TP scoring, caps
// ---------------------------------------------------------------------------
describe("Crit Ops 01-09: actions, end-of-TP scoring, caps and primary bonus", () => {
  it("01 Secure: 1VP for any secured marker + 1VP for securing more than the opponent; 6VP category cap", () => {
    const s = combatState(AO_CRIT_SECURE);
    obj(s, ALPHA_OBJ).securedBy = "alpha"; obj(s, CENTRE).securedBy = "alpha"; obj(s, BETA_OBJ).securedBy = "beta";
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(2);
    expect(scores(s, "beta").crit).toBe(1);
    expect(ledger(s, "crit:secure:any").length).toBe(2);
    expect(ledger(s, "crit:secure:more").length).toBe(1);

    const c = combatState(AO_CRIT_SECURE);
    expect(scoreApprovedOpsVp(c, "alpha", "crit", 5, "unit")).toBe(5);
    expect(scoreApprovedOpsVp(c, "alpha", "crit", 4, "unit")).toBe(1);
    expect(scores(c, "alpha").crit).toBe(6);
    expect(scoreApprovedOpsVp(c, "alpha", "crit", 1, "unit")).toBe(0);
    expect(scores(c, "alpha").crit).toBe(6);
    expect(scores(c, "alpha").kill).toBe(0);
    expect(scores(c, "alpha").tac).toBe(0);
    expect(ledger(c, "unit").length).toBe(2);
    expect(ledger(c, "unit")[1]!.capped).toBe(true);
    expect(c.vp.alpha).toBe(6);
    expect(c.vpLedger.filter((e) => e.team === "alpha" && e.reason === "approved_ops").length).toBe(2);
  });

  it("02 Loot: 1VP per Loot action, max 2VP per turning point, same marker only once per TP", () => {
    let s = combatState(AO_CRIT_LOOT);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); place(s, "ao-alpha-gunner", 15, 17); refresh(s);
    activate(s, "ao-alpha-lead");
    s = act(s, { op: "loot", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(scores(s, "alpha").crit).toBe(1);
    expect(obj(s, ALPHA_OBJ).lootedTp).toBe(2);
    activate(s, "ao-alpha-anointed");
    expect(gate(s, { op: "loot", actorId: "ao-alpha-anointed", objectiveId: CENTRE })).toBeNull();
    s = act(s, { op: "loot", actorId: "ao-alpha-anointed", objectiveId: CENTRE });
    expect(scores(s, "alpha").crit).toBe(2);
    activate(s, "ao-alpha-gunner");
    s = act(s, { op: "loot", actorId: "ao-alpha-gunner", objectiveId: BETA_OBJ });
    expect(obj(s, BETA_OBJ).lootedTp).toBe(2);
    expect(scores(s, "alpha").crit).toBe(2);
    expect(ledger(s, "crit:loot").length).toBe(2);
    expect(s.approvedOps!.teams.alpha!.lootScoredThisTp).toBe(2);

    let t = combatState(AO_CRIT_LOOT);
    place(t, "ao-alpha-lead", 15, 5); place(t, "ao-alpha-anointed", 15, 5); refresh(t);
    activate(t, "ao-alpha-lead");
    t = act(t, { op: "loot", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    activate(t, "ao-alpha-anointed");
    expect(gate(t, { op: "loot", actorId: "ao-alpha-anointed", objectiveId: ALPHA_OBJ })).toContain("已被搜刮");
  });

  it("03 Transmission: 1VP for any controlled transmitting marker, +1VP for more than the enemy", () => {
    let s = combatState(AO_CRIT_TRANSMISSION);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); refresh(s);
    activate(s, "ao-alpha-lead");
    s = act(s, { op: "transmit", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(obj(s, ALPHA_OBJ).transmittingBy).toBe("alpha");
    expect(scores(s, "alpha").crit).toBe(0);
    activate(s, "ao-alpha-anointed");
    s = act(s, { op: "transmit", actorId: "ao-alpha-anointed", objectiveId: CENTRE });
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(2);
    expect(ledger(s, "crit:transmission:any").length).toBe(1);
    expect(ledger(s, "crit:transmission:more").length).toBe(1);
    expect(scores(s, "beta").crit).toBe(0);
  });

  it("04 Align Data-Spirits: Convert sets alignedBy, end of TP scores 1VP per aligned marker capped at 2VP", () => {
    let s = combatState(AO_CRIT_ALIGN);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); place(s, "ao-alpha-gunner", 15, 17); refresh(s);
    activate(s, "ao-alpha-lead");
    expect(gate(s, { op: "convert", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toBeNull();
    s = act(s, { op: "convert", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(obj(s, ALPHA_OBJ).alignedBy).toBe("alpha");
    expect(gate(s, { op: "convert", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toContain("已执行过 convert");
    activate(s, "ao-alpha-anointed");
    s = act(s, { op: "convert", actorId: "ao-alpha-anointed", objectiveId: CENTRE });
    activate(s, "ao-alpha-gunner");
    s = act(s, { op: "convert", actorId: "ao-alpha-gunner", objectiveId: BETA_OBJ });
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(2);
    expect(ledger(s, "crit:align-data-spirits:end").reduce((n, e) => n + e.delta, 0)).toBe(2);
    expect(scores(s, "beta").crit).toBe(0);
  });

  it("05 Sacred Ground: controlled markers are consecrated at end of TP and scored; Desecrate scores 1VP and clears consecration", () => {
    const s = combatState(AO_CRIT_SACRED);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); place(s, "ao-beta-lead", 15, 17); refresh(s);
    settleApprovedOpsTurnEnd(s, P);
    expect(obj(s, ALPHA_OBJ).consecratedBy).toBe("alpha");
    expect(obj(s, CENTRE).consecratedBy).toBe("alpha");
    expect(obj(s, BETA_OBJ).consecratedBy).toBe("beta");
    expect(scores(s, "alpha").crit).toBe(2);
    expect(scores(s, "beta").crit).toBe(1);
    expect(ledger(s, "crit:sacred-ground:end").length).toBe(2);

    let d = combatState(AO_CRIT_SACRED);
    obj(d, BETA_OBJ).consecratedBy = "beta";
    place(d, "ao-alpha-lead", 15, 17); refresh(d);
    activate(d, "ao-alpha-lead");
    expect(gate(d, { op: "desecrate", actorId: "ao-alpha-lead", objectiveId: BETA_OBJ })).toBeNull();
    d = act(d, { op: "desecrate", actorId: "ao-alpha-lead", objectiveId: BETA_OBJ });
    expect(obj(d, BETA_OBJ).consecratedBy).toBeNull();
    expect(scores(d, "alpha").crit).toBe(1);
    expect(ledger(d, "crit:sacred-ground:desecrate").length).toBe(1);
  });

  it("06 Key Extraction: Extract Key 1VP, control comparison 1VP, and terminal key-marker contest 1VP / control 2VP", () => {
    const w = combatState(AO_CRIT_KEY);
    place(w, "ao-alpha-lead", 15, 5); refresh(w);
    activate(w, "ao-alpha-lead");
    expect(gate(w, { op: "extract_key", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ })).toContain("对手的目标标记");

    let s = combatState(AO_CRIT_KEY, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 4);
    place(s, "ao-alpha-lead", 15, 17); refresh(s);
    activate(s, "ao-alpha-lead");
    s = act(s, { op: "extract_key", actorId: "ao-alpha-lead", objectiveId: BETA_OBJ });
    expect(s.approvedOps!.keyMarkers.alpha!.extracted).toBe(true);
    expect(s.approvedOps!.keyMarkers.alpha!.carrierId).toBe("ao-alpha-lead");
    expect(scores(s, "alpha").crit).toBe(1);
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(4);
    expect(ledger(s, "crit:key-extraction:extract").length).toBe(1);
    expect(ledger(s, "crit:key-extraction:more-controlled").length).toBe(1);
    expect(ledger(s, "crit:key-extraction:terminal-control")[0]!.delta).toBe(2);

    const t = combatState(AO_CRIT_KEY, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 4);
    place(t, "ao-alpha-lead", 15, 17); place(t, "ao-beta-lead", 15, 17); refresh(t);
    settleApprovedOpsTurnEnd(t, P);
    expect(scores(t, "alpha").crit).toBe(1);
    expect(ledger(t, "crit:key-extraction:terminal-contest").length).toBe(1);
    expect(scores(t, "beta").crit).toBe(0);
  });

  it("07 Signal Pulse: Direct Signal gives 1VP for 2 controlled markers and 2VP for 3; activated controlled marker gives 1VP at TP end", () => {
    let s = combatState(AO_CRIT_SIGNAL);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); place(s, "ao-alpha-gunner", 15, 17); refresh(s);
    expect(s.objectives.every((o) => o.controller === "alpha")).toBe(true);
    activate(s, "ao-alpha-lead");
    s = act(s, { op: "direct_signal", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(scores(s, "alpha").crit).toBe(2);
    expect(obj(s, ALPHA_OBJ).activatedBy).toBe("alpha");
    expect(gate(s, { op: "direct_signal", actorId: "ao-alpha-lead", objectiveId: CENTRE })).toContain("已执行过 direct_signal");
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(3);
    expect(ledger(s, "crit:signal-pulse:end").length).toBe(1);

    let t = combatState(AO_CRIT_SIGNAL);
    place(t, "ao-alpha-lead", 15, 5); place(t, "ao-alpha-anointed", 15, 11); refresh(t);
    activate(t, "ao-alpha-lead");
    t = act(t, { op: "direct_signal", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(scores(t, "alpha").crit).toBe(1); // only 2 controlled markers

    const u = combatState(AO_CRIT_SIGNAL);
    place(u, "ao-alpha-lead", 15, 5); place(u, "ao-alpha-anointed", 15.2, 5); refresh(u);
    activate(u, "ao-alpha-lead");
    const u2 = act(u, { op: "direct_signal", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ });
    expect(scores(u2, "alpha").crit).toBe(0); // only 1 controlled marker: no direct VP
    activate(u2, "ao-alpha-anointed");
    expect(gate(u2, { op: "direct_signal", actorId: "ao-alpha-anointed", objectiveId: ALPHA_OBJ })).toContain("已被激活");
  });

  it("08 Unlock Archeotech: Input Code first-use VP (centre 1VP / opponent 2VP), control VP, terminal token control 2VP/3VP", () => {
    const w = combatState(AO_CRIT_UNLOCK);
    place(w, "ao-alpha-anointed", 15, 11); refresh(w);
    activate(w, "ao-alpha-anointed");
    expect(gate(w, { op: "input_code", actorId: "ao-alpha-anointed", objectiveId: CENTRE, destinationId: CENTRE })).toContain("只能对本方目标标记输入代码");

    let s = combatState(AO_CRIT_UNLOCK, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 4);
    expect(s.approvedOps!.unlockTokenAt.alpha).toBe(ALPHA_OBJ);
    expect(s.approvedOps!.unlockTokenAt.beta).toBe(BETA_OBJ);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-alpha-anointed", 15, 11); refresh(s);
    activate(s, "ao-alpha-lead");
    expect(gate(s, { op: "input_code", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ, destinationId: ALPHA_OBJ })).not.toBeNull();
    s = act(s, { op: "input_code", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ, destinationId: CENTRE });
    expect(s.approvedOps!.unlockTokenAt.alpha).toBe(CENTRE);
    expect(scores(s, "alpha").crit).toBe(1);
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").crit).toBe(4); // 1 first-use + 1 more-controlled + 2 terminal centre
    expect(ledger(s, "crit:unlock-archeotech:first-input")[0]!.delta).toBe(1);
    expect(ledger(s, "crit:unlock-archeotech:more-controlled").length).toBe(1);
    expect(ledger(s, "crit:unlock-archeotech:terminal-centre")[0]!.delta).toBe(2);

    let t = combatState(AO_CRIT_UNLOCK, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 4);
    place(t, "ao-alpha-lead", 15, 5); place(t, "ao-alpha-anointed", 15, 17); refresh(t);
    activate(t, "ao-alpha-lead");
    t = act(t, { op: "input_code", actorId: "ao-alpha-lead", objectiveId: ALPHA_OBJ, destinationId: BETA_OBJ });
    expect(scores(t, "alpha").crit).toBe(2);
    settleApprovedOpsTurnEnd(t, P);
    expect(scores(t, "alpha").crit).toBe(6); // 2 first-use + 1 more-controlled + 3 terminal opponent = 6
    expect(ledger(t, "crit:unlock-archeotech:terminal-opponent")[0]!.delta).toBe(3);
  });

  it("09 Sequence Code: assignment order, end-of-TP collection and end-of-battle longest straight", () => {
    expect(aoLongestConsecutiveStraight([1, 6, 4, 5, 5])).toEqual({ unique: [1, 4, 5, 6], length: 3 });
    expect(aoLongestConsecutiveStraight([]).length).toBe(0);
    expect(aoLongestConsecutiveStraight([2, 2, 2]).length).toBe(1);

    let f = combatState(AO_CRIT_SEQUENCE);
    f.approvedOps!.flow = "sequence"; f.strategyStep = "sequence"; f.activeTeam = null;
    expect(approvedOpsSequenceChoice(f)).toEqual({ actor: "alpha", objectiveId: ALPHA_OBJ });
    expect(gate(f, { op: "sequence_choose", actorId: "beta", code: 1 })).not.toBeNull();
    f = act(f, { op: "sequence_choose", actorId: "alpha", code: 4 });
    expect(obj(f, ALPHA_OBJ).sequenceCode).toBe(4);
    expect(approvedOpsSequenceChoice(f)).toEqual({ actor: "beta", objectiveId: BETA_OBJ });
    expect(gate(f, { op: "sequence_choose", actorId: "beta", code: 4 })).not.toBeNull();
    f = act(f, { op: "sequence_choose", actorId: "beta", code: 5 });
    expect(approvedOpsSequenceChoice(f)).toEqual({ actor: "alpha", objectiveId: CENTRE });
    f = act(f, { op: "sequence_choose", actorId: "alpha", code: 6 });
    expect(f.approvedOps!.flow).toBe("gambit");
    expect(obj(f, CENTRE).sequenceCode).toBe(6);

    const s = combatState(AO_CRIT_SEQUENCE);
    place(s, "ao-alpha-lead", 15, 5); place(s, "ao-beta-lead", 15, 17); refresh(s);
    obj(s, ALPHA_OBJ).sequenceCode = 3; obj(s, CENTRE).sequenceCode = 1; obj(s, BETA_OBJ).sequenceCode = 6;
    settleApprovedOpsTurnEnd(s, P);
    expect(s.approvedOps!.teams.alpha!.sequenceCodes).toEqual([3]);
    expect(s.approvedOps!.teams.beta!.sequenceCodes).toEqual([6]);
    expect(obj(s, ALPHA_OBJ).sequenceCode).toBeNull();
    expect(scores(s, "alpha").crit).toBe(0);

    const t = combatState(AO_CRIT_SEQUENCE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 4);
    t.approvedOps!.teams.alpha!.sequenceCodes = [1, 6, 4, 5, 5];
    t.approvedOps!.teams.beta!.sequenceCodes = [1, 2];
    settleApprovedOpsTurnEnd(t, P);
    expect(scores(t, "alpha").crit).toBe(3);
    expect(scores(t, "beta").crit).toBe(2);
    expect(ledger(t, "crit:sequence-code:end").length).toBe(2);
  });
});

/** Put the state into the STRATEGIC GAMBIT step for `team` (same fields as beginGambits). */
function openGambit(s: GameState, team: TeamId): GameState {
  s.approvedOps!.flow = "gambit"; s.subPhase = "strategy"; s.strategyStep = "gambits";
  s.activeTeam = team; s.activeOperativeId = null; s.counteracting = false;
  return s;
}

describe("Tactical Ops: Seekers, Targeted, Ritual, Secure Perimeter, Trophies", () => {
  it("Seekers: gambit takes 3 distinct friendlies, the opponent picks 2, and only distinct seekers contesting objectives score (max 2VP)", () => {
    const base = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 2);
    place(base, "ao-alpha-lead", 15, 5);
    place(base, "ao-alpha-anointed", 15, 11);
    place(base, "ao-alpha-gunner", 15, 17);
    place(base, "ao-beta-lead", 20, 17);
    place(base, "ao-beta-gunner", 10, 17);
    place(base, "ao-beta-warrior", 25, 17);
    refresh(base);
    setTac(base, "alpha", AO_TAC_SEEKERS, false);
    openGambit(base, "alpha");
    expect(approvedOpsAvailableGambit(base, "alpha")).toBe(AO_TAC_SEEKERS);
    const uses = legal(base).filter((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_use");
    expect(uses).toHaveLength(1);
    const chosen = aoSpecOf(uses[0]!)!.operativeIds!;
    expect(chosen).toEqual(["ao-alpha-lead", "ao-alpha-anointed", "ao-alpha-gunner"]);
    // exactly 3 distinct eligible friendlies; no use or pass out of turn
    expect(gate(base, { op: "gambit_use", actorId: "alpha", operativeIds: ["ao-alpha-lead", "ao-alpha-anointed"] })).toContain("三名");
    expect(gate(base, { op: "gambit_use", actorId: "alpha", operativeIds: ["ao-alpha-lead", "ao-alpha-anointed", "ao-alpha-lead"] })).toContain("三名");
    expect(gate(base, { op: "gambit_use", actorId: "beta", operativeIds: ["ao-beta-lead", "ao-beta-gunner", "ao-beta-warrior"] })).not.toBeNull();
    expect(gate(base, { op: "gambit_pass", actorId: "beta" })).not.toBeNull();
    let s = commitOk(base, uses[0]!);
    expect(s.approvedOps!.flow).toBe("gambit_respond");
    expect(s.approvedOps!.pendingGambit).toMatchObject({ kind: "seekers", actor: "alpha", responder: "beta", options: chosen });
    expect(s.approvedOps!.teams.alpha!.usedGambits).toContain(AO_TAC_SEEKERS);
    expect(s.approvedOps!.teams.alpha!.tacRevealed).toBe(true);
    expect(s.approvedOps!.teams.alpha!.seekers).toEqual([]); // not chosen until the opponent responds
    expect(s.activeTeam).toBe("beta");
    const responses = legal(s).filter((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_resolve");
    expect(responses).toHaveLength(3);
    expect(gate(s, { op: "gambit_resolve", actorId: "alpha", operativeIds: ["ao-alpha-lead", "ao-alpha-anointed"] })).not.toBeNull();
    expect(gate(s, { op: "gambit_resolve", actorId: "beta", operativeIds: ["ao-alpha-lead"] })).not.toBeNull();
    s = act(s, { op: "gambit_resolve", actorId: "beta", operativeIds: ["ao-alpha-lead", "ao-alpha-anointed"] });
    expect(s.approvedOps!.teams.alpha!.seekers).toEqual(["ao-alpha-lead", "ao-alpha-anointed"]);
    expect(s.approvedOps!.flow).toBe("gambit");
    expect(s.activeTeam).toBe("beta");
    s = act(s, { op: "gambit_pass", actorId: "beta" });
    expect(s.activeTeam).toBe("alpha");
    // the Seekers gambit is once per TP: alpha now can only pass
    expect(gate(s, { op: "gambit_use", actorId: "alpha", operativeIds: chosen })).not.toBeNull();
    s = act(s, { op: "gambit_pass", actorId: "alpha" });
    expect(s.approvedOps!.flow).toBe("firefight");
    expect(s.subPhase).toBe("firefight");
    // End of TP: lead contests alpha objective + centre, anointed contests centre + beta objective -> 2 distinct seekers -> 2VP.
    settleApprovedOpsTurnEnd(s, P);
    expect(scores(s, "alpha").tac).toBe(2);
    expect(ledger(s, "tac:seekers")).toHaveLength(1);

    // One seeker contesting two markers only scores 1VP (different objectives need different seekers).
    const one = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 2);
    place(one, "ao-alpha-lead", 15, 5);
    setObjectiveCenter(one, CENTRE, 15, 7.2);
    refresh(one); setTac(one, "alpha", AO_TAC_SEEKERS);
    one.approvedOps!.teams.alpha!.seekers = ["ao-alpha-lead"];
    expect(aoWithinMarkerControl(one.operatives.find((o) => o.id === "ao-alpha-lead")!, { x: 15, y: 5 }, P)).toBe(true);
    expect(aoWithinMarkerControl(one.operatives.find((o) => o.id === "ao-alpha-lead")!, { x: 15, y: 7.2 }, P)).toBe(true);
    settleApprovedOpsTurnEnd(one, P);
    expect(scores(one, "alpha").tac).toBe(1);

    // A seeker standing in an enemy control range is not eligible to score at all; the other seeker alone contests one objective.
    const guarded = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, 2);
    place(guarded, "ao-alpha-lead", 15, 5); place(guarded, "ao-alpha-anointed", 15, 11); place(guarded, "ao-beta-lead", 15, 11.5);
    refresh(guarded); setTac(guarded, "alpha", AO_TAC_SEEKERS);
    guarded.approvedOps!.teams.alpha!.seekers = ["ao-alpha-lead", "ao-alpha-anointed"];
    expect(aoEnemyInControlRange(guarded, guarded.operatives.find((o) => o.id === "ao-alpha-anointed")!, P)).toBe(true);
    settleApprovedOpsTurnEnd(guarded, P);
    expect(scores(guarded, "alpha").tac).toBe(1);
  });

  it("Targeted: chooses 3 enemies, responder keeps 2, killing a target scores 1VP once; other kills only credit the kill track", () => {
    const s0 = combatState(AO_CRIT_SECURE, AO_TAC_TARGETED, AO_TAC_SEEKERS, 2);
    place(s0, "ao-alpha-lead", 15, 5);
    place(s0, "ao-alpha-anointed", 10, 5);
    place(s0, "ao-beta-lead", 15, 17);
    place(s0, "ao-beta-anointed", 10, 17);
    place(s0, "ao-beta-gunner", 20, 17);
    refresh(s0);
    setTac(s0, "alpha", AO_TAC_TARGETED, false);
    openGambit(s0, "alpha");
    expect(approvedOpsAvailableGambit(s0, "alpha")).toBe(AO_TAC_TARGETED);
    const use = legal(s0).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_use");
    expect(use).toBeTruthy();
    const ids = aoSpecOf(use!)!.operativeIds!;
    expect(ids).toHaveLength(3);
    expect([...ids].sort()).toEqual(["ao-beta-anointed", "ao-beta-gunner", "ao-beta-lead"]);
    let s = commitOk(s0, use!);
    expect(s.approvedOps!.pendingGambit).toMatchObject({ kind: "targeted", actor: "alpha", responder: "beta", options: ids });
    const pick2 = [ids[0]!, ids[1]!];
    expect(gate(s, { op: "gambit_resolve", actorId: "beta", operativeIds: ["ao-beta-warrior", "ao-beta-butcher"] })).not.toBeNull();
    s = act(s, { op: "gambit_resolve", actorId: "beta", operativeIds: pick2 });
    expect(s.approvedOps!.teams.alpha!.targets).toEqual(pick2);
    expect(s.approvedOps!.teams.alpha!.tacRevealed).toBe(true);
    s = act(s, { op: "gambit_pass", actorId: "beta" });
    s = act(s, { op: "gambit_pass", actorId: "alpha" });
    expect(s.approvedOps!.flow).toBe("firefight");

    const victim = s.operatives.find((o) => o.id === pick2[0]!)!;
    victim.woundsCurrent = 0;
    approvedOpsOnKill(s, "ao-alpha-lead", victim.id, P);
    expect(scores(s, "alpha").tac).toBe(1);
    expect(ledger(s, "tac:targeted-for-elimination")).toHaveLength(1);
    expect(scores(s, "alpha").kill).toBe(1); // first kill of 6 meets threshold 1
    approvedOpsOnKill(s, "ao-alpha-lead", victim.id, P); // duplicate death report for the same victim
    expect(scores(s, "alpha").tac).toBe(1);
    expect(scores(s, "alpha").kill).toBe(1);
    const bystander = s.operatives.find((o) => o.id === ids[2]!)!;
    bystander.woundsCurrent = 0;
    approvedOpsOnKill(s, "ao-alpha-lead", bystander.id, P);
    expect(scores(s, "alpha").tac).toBe(1); // not a target: no tac VP
    expect(scores(s, "alpha").kill).toBe(2); // second kill -> threshold 2
    const victim2 = s.operatives.find((o) => o.id === pick2[1]!)!;
    victim2.woundsCurrent = 0;
    approvedOpsOnKill(s, "ao-alpha-anointed", victim2.id, P);
    expect(scores(s, "alpha").tac).toBe(2);
    expect(ledger(s, "tac:targeted-for-elimination")).toHaveLength(2);
    expect(scores(s, "alpha").kill).toBe(3);
  });

  it("Ritual: TP2-only gambit, site wholly in enemy territory away from the neutral edge; end-of-TP gives control + uncontested VP", () => {
    const s0 = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 2);
    place(s0, "ao-alpha-lead", 15, 5);
    refresh(s0);
    setTac(s0, "alpha", AO_TAC_RITUAL, false);
    openGambit(s0, "alpha");
    expect(approvedOpsAvailableGambit(s0, "alpha")).toBe(AO_TAC_RITUAL);
    // alpha has the top deployment zone, so its ritual site must lie wholly in the opponent half (y >= 11 + marker radius 1)
    // and at least 5 + 1 inches from the neutral board edges (x in [6, 24]).
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 17 }, P)).toBe(true);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 12 }, P)).toBe(true);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 11.9 }, P)).toBe(false);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 5.9, y: 18 }, P)).toBe(false);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 24.1, y: 18 }, P)).toBe(false);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 21.5 }, P)).toBe(false);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 21 }, P)).toBe(true);
    expect(aoLegalRitualPoint(s0, "alpha", { x: 15, y: 5 }, P)).toBe(false); // own territory
    const use = legal(s0).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_use" && a.spec.point?.x === 15 && a.spec.point?.y === 17);
    expect(use).toBeTruthy();
    expect(gate(s0, { op: "gambit_use", actorId: "alpha", point: { x: 15, y: 5 } })).not.toBeNull();
    let s = commitOk(s0, use!);
    expect(s.approvedOps!.teams.alpha!.ritualSite).toEqual({ x: 15, y: 17 });
    expect(s.approvedOps!.teams.alpha!.usedGambits).toContain(AO_TAC_RITUAL);
    expect(s.approvedOps!.teams.alpha!.tacRevealed).toBe(true);
    expect(s.activeTeam).toBe("beta");
    expect(approvedOpsAvailableGambit(s, "alpha")).toBeNull();
    s = act(s, { op: "gambit_pass", actorId: "beta" });
    expect(gate(s, { op: "gambit_use", actorId: "alpha", point: { x: 15, y: 17 } })).not.toBeNull();
    s = act(s, { op: "gambit_pass", actorId: "alpha" });
    expect(s.approvedOps!.flow).toBe("firefight");
    // Not usable at TP3 even if it was never used at TP2.
    const tp3 = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 3);
    setTac(tp3, "alpha", AO_TAC_RITUAL, false); openGambit(tp3, "alpha");
    expect(approvedOpsAvailableGambit(tp3, "alpha")).toBeNull();
    expect(legal(tp3).some((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_use")).toBe(false);

    // Uncontested control: one alpha operative on the site -> 1VP control + 1VP uncontested.
    const a = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 2);
    place(a, "ao-alpha-lead", 15, 17);
    refresh(a); setTac(a, "alpha", AO_TAC_RITUAL);
    a.approvedOps!.teams.alpha!.ritualSite = { x: 15, y: 17 };
    expect(aoRitualControl(a, "alpha", P)).toEqual({ controller: "alpha", enemyContests: false });
    settleApprovedOpsTurnEnd(a, P);
    expect(scores(a, "alpha").tac).toBe(2);
    expect(ledger(a, "tac:ritual:control")).toHaveLength(1);
    expect(ledger(a, "tac:ritual:uncontested")).toHaveLength(1);

    // Contested but still controlled (2 friendlies = 6 APL vs 3): only the control VP is scored.
    const b = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 2);
    place(b, "ao-alpha-lead", 13.2, 17); place(b, "ao-alpha-anointed", 13.8, 17.5); place(b, "ao-beta-lead", 17.2, 17);
    refresh(b); setTac(b, "alpha", AO_TAC_RITUAL);
    b.approvedOps!.teams.alpha!.ritualSite = { x: 15, y: 17 };
    expect(aoRitualControl(b, "alpha", P)).toEqual({ controller: "alpha", enemyContests: true });
    settleApprovedOpsTurnEnd(b, P);
    expect(scores(b, "alpha").tac).toBe(1);
    expect(ledger(b, "tac:ritual:control")).toHaveLength(1);
    expect(ledger(b, "tac:ritual:uncontested")).toHaveLength(0);

    // A friendly operative inside an enemy control range contributes no APL: beta contests the site and controls it.
    const c = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 2);
    place(c, "ao-alpha-lead", 15, 17); place(c, "ao-beta-lead", 15, 17.5);
    refresh(c); setTac(c, "alpha", AO_TAC_RITUAL);
    c.approvedOps!.teams.alpha!.ritualSite = { x: 15, y: 17 };
    expect(aoRitualControl(c, "alpha", P)).toEqual({ controller: "beta", enemyContests: true });
    settleApprovedOpsTurnEnd(c, P);
    expect(scores(c, "alpha").tac).toBe(0);

    // Equal totals (outside each other's control range) contest the site without a controller: no VP for alpha.
    const d = combatState(AO_CRIT_SECURE, AO_TAC_RITUAL, AO_TAC_SEEKERS, 2);
    place(d, "ao-alpha-anointed", 13.5, 17); place(d, "ao-beta-lead", 16.8, 17);
    refresh(d); setTac(d, "alpha", AO_TAC_RITUAL);
    d.approvedOps!.teams.alpha!.ritualSite = { x: 15, y: 17 };
    expect(aoRitualControl(d, "alpha", P)).toEqual({ controller: null, enemyContests: true });
    settleApprovedOpsTurnEnd(d, P);
    expect(scores(d, "alpha").tac).toBe(0);
  });

  it("Secure Perimeter: TP2-only gambit; +1VP for keeping enemies out of your territory and +1VP for a higher centreline APL stat (not effective APL, not the sum of both sides)", () => {
    const s0 = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 2);
    place(s0, "ao-alpha-lead", 15, 11);
    refresh(s0);
    setTac(s0, "alpha", AO_TAC_SECURE_PERIMETER, false);
    openGambit(s0, "alpha");
    expect(approvedOpsAvailableGambit(s0, "alpha")).toBe(AO_TAC_SECURE_PERIMETER);
    const use = legal(s0).find((a) => a.spec?.kind === "approved_ops" && a.spec.op === "gambit_use");
    expect(use).toBeTruthy();
    let s = commitOk(s0, use!);
    expect(s.approvedOps!.teams.alpha!.usedGambits).toContain(AO_TAC_SECURE_PERIMETER);
    expect(s.approvedOps!.teams.alpha!.tacRevealed).toBe(true);
    expect(s.activeTeam).toBe("beta");
    expect(approvedOpsAvailableGambit(s, "alpha")).toBeNull();
    s = act(s, { op: "gambit_pass", actorId: "beta" });
    s = act(s, { op: "gambit_pass", actorId: "alpha" });
    expect(s.approvedOps!.flow).toBe("firefight");
    const tp3 = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 3);
    setTac(tp3, "alpha", AO_TAC_SECURE_PERIMETER, false); openGambit(tp3, "alpha");
    expect(approvedOpsAvailableGambit(tp3, "alpha")).toBeNull();
    const tp1 = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 1);
    setTac(tp1, "alpha", AO_TAC_SECURE_PERIMETER, false); openGambit(tp1, "alpha");
    expect(approvedOpsAvailableGambit(tp1, "alpha")).toBeNull();

    // Alpha lead on the centreline (3 APL stat); beta lead far away in beta territory -> both VP.
    const a = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 2);
    place(a, "ao-alpha-lead", 15, 11); place(a, "ao-beta-lead", 15, 17);
    refresh(a); setTac(a, "alpha", AO_TAC_SECURE_PERIMETER);
    settleApprovedOpsTurnEnd(a, P);
    expect(scores(a, "alpha").tac).toBe(2);
    expect(ledger(a, "tac:secure-perimeter:territory")).toHaveLength(1);
    expect(ledger(a, "tac:secure-perimeter:centreline")).toHaveLength(1);

    // A stunned alpha lead still has an APL *stat* of 3: stunned lowers effective APL only, so 3 vs 3 is not higher -> no VP.
    const b = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 2);
    place(b, "ao-alpha-lead", 15, 11); b.operatives.find((o) => o.id === "ao-alpha-lead")!.statuses.add("stunned");
    place(b, "ao-beta-lead", 15, 5); // wholly inside alpha territory -> denies the territory VP
    place(b, "ao-beta-gunner", 15, 11.5); // centreline, 3 APL stat
    refresh(b); setTac(b, "alpha", AO_TAC_SECURE_PERIMETER);
    settleApprovedOpsTurnEnd(b, P);
    expect(aoEffectiveApl(b.operatives.find((o) => o.id === "ao-alpha-lead")!)).toBe(2);
    expect(scores(b, "alpha").tac).toBe(0);

    // Two alpha operatives on the centreline (6 APL stat) beat beta's 3, while beta still denies the territory VP.
    const c = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 2);
    place(c, "ao-alpha-lead", 15, 11); place(c, "ao-alpha-anointed", 15, 10);
    place(c, "ao-beta-lead", 15, 5); place(c, "ao-beta-gunner", 15, 11.5);
    refresh(c); setTac(c, "alpha", AO_TAC_SECURE_PERIMETER);
    settleApprovedOpsTurnEnd(c, P);
    expect(scores(c, "alpha").tac).toBe(1);
    expect(ledger(c, "tac:secure-perimeter:territory")).toHaveLength(0);
    expect(ledger(c, "tac:secure-perimeter:centreline")).toHaveLength(1);

    // Exact centreline boundary: 1 + baseRadius, not more.
    const e = combatState(AO_CRIT_SECURE, AO_TAC_SECURE_PERIMETER, AO_TAC_SEEKERS, 2);
    const op = place(e, "ao-alpha-lead", 15, 11);
    const reach = 1 + op.baseRadius;
    op.position = { x: 15, y: 11 + reach };
    expect(aoWithinCentreline(e, op, P)).toBe(true);
    op.position = { x: 15, y: 11 + reach + 0.01 };
    expect(aoWithinCentreline(e, op, P)).toBe(false);
  });

  it("Trophies: marker auto-places at the nearest point in friendly control near the victim; claim is 1VP (max 2VP/TP); nothing is placed when no point is valid", () => {
    const reach = (op: Operative) => op.baseRadius + AO_MARKER_RADIUS_IN + P.controlRangeIn;
    // Out of reach of every friendly operative (5in apart, reach ~2.42in each): no legal placement -> no marker, no reveal, no count.
    const far = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SEEKERS, 2);
    const farKiller = place(far, "ao-alpha-lead", 15, 17);
    const farVictim = place(far, "ao-beta-lead", 20, 17);
    refresh(far); setTac(far, "alpha", AO_TROPHIES, false);
    expect(aoTrophyPlacementPoint(far, "alpha", farVictim, P, "ao-alpha-lead")).toBeNull();
    farVictim.woundsCurrent = 0;
    approvedOpsOnKill(far, "ao-alpha-lead", farVictim.id, P);
    expect(far.approvedOps!.teams.alpha!.trophyMarkers).toEqual([]);
    expect(far.approvedOps!.teams.alpha!.trophiesPlaced).toBe(0);
    expect(far.approvedOps!.teams.alpha!.tacRevealed).toBe(false);
    expect(farKiller.woundsCurrent).toBeGreaterThan(0);

    // Victim 2.8in away: marker goes to the nearest point on the victim side of the killer control circle, not the victim position.
    const near = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SEEKERS, 2);
    const killer = place(near, "ao-alpha-lead", 17.2, 17);
    const victim = place(near, "ao-beta-lead", 20, 17);
    refresh(near); setTac(near, "alpha", AO_TROPHIES, false);
    const expectedX = killer.position.x + reach(killer);
    const pt = aoTrophyPlacementPoint(near, "alpha", victim, P, "ao-alpha-lead");
    expect(pt).not.toBeNull();
    expect(pt!.x).toBeCloseTo(expectedX, 9);
    expect(pt!.y).toBeCloseTo(17, 9);
    expect(Math.hypot(pt!.x - 20, pt!.y - 17)).toBeLessThanOrEqual(reach(victim) + 1e-9); // within the victim control range per the card
    expect(Math.hypot(pt!.x - killer.position.x, pt!.y - killer.position.y)).toBeLessThanOrEqual(reach(killer) + 1e-9);
    expect(pt!.x).toBeLessThan(20); // not the victim position
    victim.woundsCurrent = 0;
    approvedOpsOnKill(near, "ao-alpha-lead", victim.id, P);
    const placed = near.approvedOps!.teams.alpha!.trophyMarkers;
    expect(placed).toHaveLength(1);
    expect(placed[0]!.id).toBe("ao-trophy-alpha-1");
    expect(placed[0]!.position.x).toBeCloseTo(expectedX, 9);
    expect(near.approvedOps!.teams.alpha!.trophiesPlaced).toBe(1);
    expect(near.approvedOps!.teams.alpha!.tacRevealed).toBe(true);

    // Victim already inside a friendly operative control range: marker at the victim position (a point in both ranges).
    const close = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SEEKERS, 2);
    const cKiller = place(close, "ao-alpha-lead", 15, 17);
    const cVictim = place(close, "ao-beta-lead", 15.5, 17);
    refresh(close); setTac(close, "alpha", AO_TROPHIES, false);
    expect(aoTrophyPlacementPoint(close, "alpha", cVictim, P, "ao-alpha-lead")).toEqual({ x: 15.5, y: 17 });
    cVictim.woundsCurrent = 0;
    approvedOpsOnKill(close, "ao-alpha-lead", cVictim.id, P);
    expect(close.approvedOps!.teams.alpha!.trophyMarkers.map((m) => m.position)).toEqual([{ x: 15.5, y: 17 }]);
    expect(cKiller.woundsCurrent).toBeGreaterThan(0);

    // Claim Trophy: another alpha operative controlling the marker, away from enemy control range.
    place(close, "ao-alpha-anointed", 15.5, 18.5); refresh(close);
    activate(close, "ao-alpha-anointed");
    expect(gate(close, { op: "claim_trophy", actorId: "ao-alpha-anointed", trophyId: "ao-trophy-alpha-1" })).toBeNull();
    expect(gate(close, { op: "claim_trophy", actorId: "ao-alpha-anointed", trophyId: "nope" })).toContain("找不到");
    expect(gate(close, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "ao-trophy-alpha-1" })).not.toBeNull(); // not the active operative
    let s = act(close, { op: "claim_trophy", actorId: "ao-alpha-anointed", trophyId: "ao-trophy-alpha-1" });
    expect(s.approvedOps!.teams.alpha!.trophyMarkers).toEqual([]);
    expect(s.approvedOps!.teams.alpha!.trophiesClaimedTp).toBe(1);
    expect(scores(s, "alpha").tac).toBe(1);
    expect(ledger(s, "tac:claim-trophy")).toHaveLength(1);

    // Claim Trophy VP is capped at 2VP per TP (a third claim is legal but scores nothing), and one operative cannot claim twice in one activation.
    let cap = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SEEKERS, 2);
    place(cap, "ao-alpha-lead", 15, 11); place(cap, "ao-alpha-anointed", 15, 12); place(cap, "ao-alpha-gunner", 15, 10.5);
    refresh(cap); setTac(cap, "alpha", AO_TROPHIES, false);
    cap.approvedOps!.teams.alpha!.trophyMarkers = [
      { id: "cap-1", position: { x: 15, y: 10 } },
      { id: "cap-2", position: { x: 15, y: 10 } },
      { id: "cap-3", position: { x: 15, y: 10 } },
    ];
    activate(cap, "ao-alpha-lead");
    cap = act(cap, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "cap-1" });
    expect(scores(cap, "alpha").tac).toBe(1);
    expect(gate(cap, { op: "claim_trophy", actorId: "ao-alpha-lead", trophyId: "cap-2" })).toContain("已执行过 claim_trophy");
    activate(cap, "ao-alpha-anointed");
    cap = act(cap, { op: "claim_trophy", actorId: "ao-alpha-anointed", trophyId: "cap-2" });
    expect(scores(cap, "alpha").tac).toBe(2);
    activate(cap, "ao-alpha-gunner");
    cap = act(cap, { op: "claim_trophy", actorId: "ao-alpha-gunner", trophyId: "cap-3" });
    expect(scores(cap, "alpha").tac).toBe(2); // 3rd claim of the TP: legal action, no VP
    expect(cap.approvedOps!.teams.alpha!.trophiesClaimedTp).toBe(3);
    expect(cap.approvedOps!.teams.alpha!.trophyMarkers).toEqual([]);
    expect(ledger(cap, "tac:claim-trophy")).toHaveLength(2);

    // At most 6 Trophy markers per battle: a 7th kill places nothing.
    const six = combatState(AO_CRIT_SECURE, AO_TROPHIES, AO_TAC_SEEKERS, 2);
    place(six, "ao-alpha-lead", 15, 17); const sixVictim = place(six, "ao-beta-lead", 15.5, 17);
    refresh(six); setTac(six, "alpha", AO_TROPHIES, false);
    six.approvedOps!.teams.alpha!.trophiesPlaced = 6;
    sixVictim.woundsCurrent = 0;
    approvedOpsOnKill(six, "ao-alpha-lead", sixVictim.id, P);
    expect(six.approvedOps!.teams.alpha!.trophyMarkers).toEqual([]);
    expect(six.approvedOps!.teams.alpha!.trophiesPlaced).toBe(6);
  });

  it("unsupported data-only Tac Ops (Blood Rites) are rejected at setup and its mission action is not an AO action", () => {
    const s = fresh(AO_CRIT_SECURE);
    expect(s.approvedOps!.flow).toBe("setup_tac");
    const bloodRites = "OP-TAC-2026-SEEKANDDESTROY-02";
    expect(gate(s, { op: "setup_choose_tac", actorId: "alpha", tacOpId: bloodRites })).not.toBeNull();
    expect(approvedOpsActivationGate(s, { ...specOf({ op: "setup_choose_tac", actorId: "alpha", tacOpId: bloodRites }) }, P)).not.toBeNull();
    const r = commit(s, approvedOpsAction(specOf({ op: "setup_choose_tac", actorId: "alpha", tacOpId: bloodRites }), P), ctx);
    expect(r.ok).toBe(false);
    // Blood Rites' action (Blood Ritual) is not in the implemented Approved Ops action vocabulary.
    const bad = checkApprovedOpsActionSpec({ id: "ao-raw", kind: "approved_ops", actorId: "ao-alpha-lead", op: "blood_ritual" });
    expect(bad.ok).toBe(false);
    expect(checkApprovedOpsActionSpec({ id: "ao-ok", kind: "approved_ops", actorId: "alpha", op: "setup_choose_tac", tacOpId: AO_TAC_SEEKERS }).ok).toBe(true);
  });
});

const BETA_IDS = ["ao-beta-lead", "ao-beta-anointed", "ao-beta-balefire", "ao-beta-butcher", "ao-beta-gunner", "ao-beta-warrior"];
const ALPHA_LEAD = "ao-alpha-lead";

/** Put a victim at zero wounds and report the kill through the public hook. */
function killPath(state: GameState, victimId: string, killerId: string = ALPHA_LEAD): void {
  const victim = state.operatives.find((o) => o.id === victimId);
  if (!victim) throw new Error("unknown victim " + victimId);
  victim.woundsCurrent = 0;
  approvedOpsOnKill(state, killerId, victimId, P);
}

describe("Kill Op scoring and battle-end Primary bonus", () => {
  it("Kill Op (6 enemies): thresholds at exactly 1/2/3/5/6 kills award one grade each; a 4th kill scores nothing; duplicates and kills beyond the top grade score nothing", () => {
    const s = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 2);
    const ao = s.approvedOps!; const st = ao.teams.alpha!;
    const vp0 = s.vp[ALPHA]!;
    expect(ao.startingEnemyCounts.alpha).toBe(6);
    expect(AO_KILL_THRESHOLDS[6]).toEqual([1, 2, 3, 5, 6]);
    expect(st.kills).toBe(0); expect(st.killGrade).toBe(0); expect(st.scores.kill).toBe(0);
    killPath(s, BETA_IDS[0]!); // kill 1 == threshold 1
    expect(st.kills).toBe(1); expect(st.killGrade).toBe(1); expect(st.scores.kill).toBe(1);
    expect(ledger(s, "kill:threshold-1")).toHaveLength(1); expect(s.vp[ALPHA]).toBe(vp0 + 1);
    killPath(s, BETA_IDS[1]!); // kill 2 == threshold 2
    expect(st.killGrade).toBe(2); expect(st.scores.kill).toBe(2); expect(ledger(s, "kill:threshold-2")).toHaveLength(1);
    killPath(s, BETA_IDS[2]!); // kill 3 == threshold 3
    expect(st.killGrade).toBe(3); expect(st.scores.kill).toBe(3); expect(ledger(s, "kill:threshold-3")).toHaveLength(1);
    expect(s.vp[ALPHA]).toBe(vp0 + 3);
    killPath(s, BETA_IDS[3]!); // kill 4 is below the next threshold (5): no grade, no VP
    expect(st.kills).toBe(4); expect(st.killGrade).toBe(3); expect(st.scores.kill).toBe(3);
    expect(ledger(s, "kill:threshold-4")).toHaveLength(0); expect(s.vp[ALPHA]).toBe(vp0 + 3);
    // Same victim reported again: creditedKillIds blocks any double award.
    approvedOpsOnKill(s, ALPHA_LEAD, BETA_IDS[3]!, P);
    expect(st.kills).toBe(4); expect(st.killGrade).toBe(3); expect(st.scores.kill).toBe(3); expect(s.vp[ALPHA]).toBe(vp0 + 3);
    expect(ledger(s, "kill:threshold-5")).toHaveLength(0);
    killPath(s, BETA_IDS[4]!); // kill 5 == threshold 5
    expect(st.kills).toBe(5); expect(st.killGrade).toBe(4); expect(st.scores.kill).toBe(4);
    expect(ledger(s, "kill:threshold-4")).toHaveLength(1); // source names the reached grade, not the kill number
    killPath(s, BETA_IDS[5]!); // kill 6 == threshold 6 (top grade)
    expect(st.kills).toBe(6); expect(st.killGrade).toBe(5); expect(st.scores.kill).toBe(5);
    expect(ledger(s, "kill:threshold-5")).toHaveLength(1); expect(s.vp[ALPHA]).toBe(vp0 + 5);
    // A seventh kill is beyond the highest grade: it is counted but scores nothing more.
    const extra = { ...s.operatives.find((o) => o.id === BETA_IDS[0]!)!, id: "ao-beta-extra", woundsCurrent: 0 };
    s.operatives.push(extra);
    approvedOpsOnKill(s, ALPHA_LEAD, "ao-beta-extra", P);
    expect(st.kills).toBe(7); expect(st.killGrade).toBe(5); expect(st.scores.kill).toBe(5); expect(s.vp[ALPHA]).toBe(vp0 + 5);
    expect(ao.ledger.filter((e) => e.team === ALPHA && e.category === "kill")).toHaveLength(5);
  });

  it("Kill Op: a starting count of 8 uses its own row [2,3,5,6,8] — first kill is below threshold, exact hits award one grade each", () => {
    const s = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 2);
    const ao = s.approvedOps!; const st = ao.teams.alpha!;
    ao.startingEnemyCounts.alpha = 8;
    expect(AO_KILL_THRESHOLDS[8]).toEqual([2, 3, 5, 6, 8]);
    killPath(s, BETA_IDS[0]!); // kill 1: below threshold 2
    expect(st.kills).toBe(1); expect(st.killGrade).toBe(0); expect(st.scores.kill).toBe(0); expect(s.vp[ALPHA]).toBe(0);
    expect(ao.ledger.filter((e) => e.category === "kill")).toHaveLength(0);
    killPath(s, BETA_IDS[1]!); // kill 2 == threshold 2
    expect(st.killGrade).toBe(1); expect(st.scores.kill).toBe(1); expect(ledger(s, "kill:threshold-1")).toHaveLength(1);
    killPath(s, BETA_IDS[2]!); // kill 3 == threshold 3
    expect(st.killGrade).toBe(2); expect(st.scores.kill).toBe(2); expect(ledger(s, "kill:threshold-2")).toHaveLength(1);
    killPath(s, BETA_IDS[3]!); // kill 4: below 5
    expect(st.killGrade).toBe(2); expect(st.scores.kill).toBe(2);
    killPath(s, BETA_IDS[4]!); // kill 5 == threshold 5
    expect(st.killGrade).toBe(3); expect(st.scores.kill).toBe(3); expect(ledger(s, "kill:threshold-3")).toHaveLength(1);
    killPath(s, BETA_IDS[5]!); // kill 6 == threshold 6
    expect(st.killGrade).toBe(4); expect(st.scores.kill).toBe(4); expect(ledger(s, "kill:threshold-4")).toHaveLength(1);
    expect(s.vp[ALPHA]).toBe(4);
  });

  it("Kill Op: one kill that crosses several thresholds awards every crossed grade exactly once (while loop, not a single step)", () => {
    const s = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 2);
    const st = s.approvedOps!.teams.alpha!;
    st.kills = 5; // five previous kills already credited, grades not yet advanced (loaded counters)
    killPath(s, BETA_IDS[0]!); // kills 6 -> crosses 1, 2, 3, 5 and 6
    expect(st.kills).toBe(6); expect(st.killGrade).toBe(5); expect(st.scores.kill).toBe(5);
    expect([1, 2, 3, 4, 5].map((n) => ledger(s, "kill:threshold-" + n).length)).toEqual([1, 1, 1, 1, 1]);
    expect(s.vp[ALPHA]).toBe(5);
    const extra = { ...s.operatives.find((o) => o.id === BETA_IDS[1]!)!, id: "ao-beta-extra", woundsCurrent: 0 };
    s.operatives.push(extra);
    approvedOpsOnKill(s, ALPHA_LEAD, "ao-beta-extra", P);
    expect(st.kills).toBe(7); expect(st.killGrade).toBe(5); expect(st.scores.kill).toBe(5);
  });

  it("Kill Op: living victims, friendly fire, dead killers and unknown ids are ignored without side effects", () => {
    const s = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 2);
    const st = s.approvedOps!.teams.alpha!;
    approvedOpsOnKill(s, ALPHA_LEAD, "ao-beta-lead", P); // victim still has wounds
    expect(st.kills).toBe(0);
    const friendly = s.operatives.find((o) => o.id === "ao-alpha-gunner")!; friendly.woundsCurrent = 0;
    approvedOpsOnKill(s, ALPHA_LEAD, "ao-alpha-gunner", P); // same team
    expect(st.kills).toBe(0);
    const victim = s.operatives.find((o) => o.id === "ao-beta-lead")!; victim.woundsCurrent = 0;
    const killer = s.operatives.find((o) => o.id === ALPHA_LEAD)!; killer.woundsCurrent = 0;
    approvedOpsOnKill(s, ALPHA_LEAD, "ao-beta-lead", P); // killer is incapacitated
    expect(st.kills).toBe(0);
    killer.woundsCurrent = 1;
    approvedOpsOnKill(s, "no-such-killer", "ao-beta-lead", P);
    approvedOpsOnKill(s, ALPHA_LEAD, "no-such-victim", P);
    expect(st.kills).toBe(0); expect(st.creditedKillIds).toEqual([]);
    expect(s.vp[ALPHA]).toBe(0); expect(s.vp[BETA]).toBe(0);
    expect(s.approvedOps!.ledger).toHaveLength(0);
  });

  it("Kill Op: higher Kill grade gives +1VP once, only at battle end, comparing grade (not raw kills); equal grades award neither side", () => {
    // Mid-battle (TP3): a much higher grade must not score the end-of-battle bonus.
    const mid = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 3);
    mid.approvedOps!.teams.alpha!.killGrade = 5; mid.approvedOps!.teams.alpha!.kills = 6;
    settleApprovedOpsTurnEnd(mid, P);
    expect(ledger(mid, "kill:higher-grade")).toHaveLength(0);
    expect(scores(mid, "alpha").kill).toBe(0);

    // Battle end: beta has the higher grade (3) even though alpha has more raw kills (4 vs 3).
    const higher = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 4);
    higher.approvedOps!.teams.alpha!.killGrade = 2; higher.approvedOps!.teams.alpha!.kills = 4;
    higher.approvedOps!.teams.beta!.killGrade = 3; higher.approvedOps!.teams.beta!.kills = 3;
    settleApprovedOpsTurnEnd(higher, P);
    expect(ledger(higher, "kill:higher-grade")).toHaveLength(1);
    expect(ledger(higher, "kill:higher-grade")[0]!.team).toBe(BETA);
    expect(scores(higher, "beta").kill).toBe(1);
    expect(scores(higher, "alpha").kill).toBe(0);
    const vpAfter = higher.vp[BETA]!;
    // Settling again is a no-op: the terminal bonus and primary bonus are awarded once only.
    settleApprovedOpsTurnEnd(higher, P);
    expect(ledger(higher, "kill:higher-grade")).toHaveLength(1);
    expect(higher.vp[BETA]).toBe(vpAfter);

    // Equal grades: nobody gets the +1VP.
    const eq = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 4);
    eq.approvedOps!.teams.alpha!.killGrade = 3; eq.approvedOps!.teams.alpha!.kills = 5;
    eq.approvedOps!.teams.beta!.killGrade = 3; eq.approvedOps!.teams.beta!.kills = 3;
    settleApprovedOpsTurnEnd(eq, P);
    expect(ledger(eq, "kill:higher-grade")).toHaveLength(0);
    expect(scores(eq, "alpha").kill).toBe(0); expect(scores(eq, "beta").kill).toBe(0);
  });

  it("Primary Op: the battle-end bonus is ceil(category VP / 2), added to total VP outside the 6VP category cap, ledgered once", () => {
    const s = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 4);
    const ao = s.approvedOps!;
    ao.teams.alpha!.primary = "crit"; ao.teams.beta!.primary = "tac";
    expect(scoreApprovedOpsVp(s, "alpha", "crit", 6, "test:fill")).toBe(6);
    expect(scoreApprovedOpsVp(s, "alpha", "crit", 2, "test:overflow")).toBe(0); // category cap at 6
    expect(scoreApprovedOpsVp(s, "beta", "tac", 5, "test:fill")).toBe(5);
    const before = { ...s.vp };
    settleApprovedOpsTurnEnd(s, P);
    expect(ao.primaryRevealed).toBe(true);
    expect(ao.teams.alpha!.primaryBonus).toBe(3); // ceil(6/2)
    expect(ao.teams.beta!.primaryBonus).toBe(3); // ceil(5/2)
    expect(scores(s, "alpha").crit).toBe(6); // the category total itself is still capped at 6
    expect(s.vp[ALPHA]).toBe(before[ALPHA]! + 3);
    expect(s.vp[BETA]).toBe(before[BETA]! + 3);
    expect(s.vp[ALPHA]!).toBeGreaterThan(6); // primary bonus pushes total VP past the per-category cap
    expect(s.vp[ALPHA]).toBe(9); expect(s.vp[BETA]).toBe(8);
    const bonuses = ao.ledger.filter((e) => e.category === "primary_bonus");
    expect(bonuses.map((e) => [e.team, e.delta, e.tp, e.capped, e.source])).toEqual([
      ["alpha", 3, 4, false, "primary:revealed-bonus-assumption"],
      ["beta", 3, 4, false, "primary:revealed-bonus-assumption"],
    ]);
    expect(ledger(s, "primary:revealed-bonus-assumption")).toHaveLength(2);
    const lastTwo = s.vpLedger.slice(-2);
    expect(lastTwo.map((e) => [e.team, e.delta, e.reason])).toEqual([["alpha", 3, "approved_ops"], ["beta", 3, "approved_ops"]]);
    // Second settle must not pay again.
    const frozen = JSON.stringify([s.vp, ao.ledger, ao.teams.alpha!.primaryBonus, ao.teams.beta!.primaryBonus]);
    settleApprovedOpsTurnEnd(s, P);
    expect(JSON.stringify([s.vp, ao.ledger, ao.teams.alpha!.primaryBonus, ao.teams.beta!.primaryBonus])).toBe(frozen);

    // Odd category totals round up (ceil), and a zero-VP primary pays nothing and adds no ledger entry.
    const r = combatState(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SEEKERS, 4);
    r.approvedOps!.teams.alpha!.primary = "crit"; r.approvedOps!.teams.beta!.primary = "kill";
    expect(scoreApprovedOpsVp(r, "alpha", "crit", 3, "test:fill")).toBe(3);
    settleApprovedOpsTurnEnd(r, P);
    expect(r.approvedOps!.teams.alpha!.primaryBonus).toBe(2); // ceil(3/2)
    expect(r.vp[ALPHA]).toBe(5);
    expect(r.approvedOps!.teams.beta!.primaryBonus).toBe(0);
    expect(r.vp[BETA]).toBe(0);
    expect(ledger(r, "primary:revealed-bonus-assumption").map((e) => e.team)).toEqual(["alpha"]);
  });
});

interface LifecycleRun { state: GameState; steps: number; actions: Record<string, number>; activationsByTp: Record<number, number>; tpsSeen: number[] }

/** Deterministic seeded full-game driver: the first legal candidate of each flow bucket. */
function playSeededLifecycle(seed: string): LifecycleRun {
  let s = fresh(AO_CRIT_SECURE, AO_TAC_SEEKERS, AO_TAC_SECURE_PERIMETER, seed);
  const actions: Record<string, number> = {};
  const activationsByTp: Record<number, number> = {};
  const tpsSeen = new Set<number>();
  let steps = 0;
  for (let guard = 0; guard < 800 && s.phase !== "game_end"; guard += 1) {
    if (s.phase === "turning_point") tpsSeen.add(s.tp);
    const list = legal(s);
    const flow = s.approvedOps!.flow;
    if (!list.length) throw new Error("lifecycle: no legal candidate at tp " + s.tp + " flow " + flow);
    const aoOp = (a: Action): ApprovedOpsActionSpec | null => (a.spec?.kind === "approved_ops" ? a.spec : null);
    let pick: Action | undefined;
    if (s.phase === "deploy") pick = list.find((a) => a.kind === "deploy");
    else if (flow === "setup_tac") pick = list.find((a) => aoOp(a)?.op === "setup_choose_tac");
    else if (flow === "setup_roll") pick = list.find((a) => aoOp(a)?.op === "setup_roll");
    else if (flow === "setup_decide" || flow === "initiative_decide") pick = list.find((a) => (aoOp(a)?.op === "setup_decide" || aoOp(a)?.op === "tp_decide") && aoOp(a)?.chosenTeam === "alpha");
    else if (flow === "setup_drop_zone") pick = list.find((a) => aoOp(a)?.op === "setup_drop_zone" && aoOp(a)?.edge === "top") ?? list.find((a) => aoOp(a)?.op === "setup_drop_zone");
    else if (flow === "initiative_roll") pick = list.find((a) => aoOp(a)?.op === "tp_roll");
    else if (flow === "initiative_cards") pick = list.find((a) => aoOp(a)?.op === "tp_initiative_pass");
    else if (flow === "primary") pick = list.find((a) => aoOp(a)?.op === "primary_choose" && a.actorId === "alpha") ?? list.find((a) => aoOp(a)?.op === "primary_choose");
    else if (flow === "gambit") pick = list.find((a) => aoOp(a)?.op === "gambit_pass");
    else if (flow === "gambit_respond") pick = list.find((a) => aoOp(a)?.op === "gambit_resolve");
    else if (flow === "sequence") pick = list.find((a) => aoOp(a)?.op === "sequence_choose");
    else if (flow === "firefight") {
      if (s.activeOperativeId) pick = list.find((a) => a.kind === "end_activation");
      else pick = list.find((a) => a.kind === "activate") ?? list.find((a) => a.kind === "skip_counteract") ?? list.find((a) => a.kind === "counteract");
    }
    if (!pick) throw new Error("lifecycle: no policy candidate at tp " + s.tp + " flow " + flow + " phase " + s.phase);
    const beforeTp = s.tp; const beforePhase = s.phase;
    const r = commit(s, pick, ctx);
    if (!r.ok) throw new Error("lifecycle: commit rejected at step " + steps + ": " + r.reason + " " + r.detail);
    const key = pick.spec?.kind === "approved_ops" ? pick.spec.op : pick.kind;
    actions[key] = (actions[key] ?? 0) + 1;
    if (key === "activate" && beforePhase === "turning_point") activationsByTp[beforeTp] = (activationsByTp[beforeTp] ?? 0) + 1;
    s = r.state; steps += 1;
  }
  return { state: s, steps, actions, activationsByTp, tpsSeen: [...tpsSeen].sort((a, b) => a - b) };
}

describe("deterministic seeded full-game lifecycle (synthetic board, candidate-driven)", () => {
  it("plays four full Turning Points to game_end through legal candidates; both teams activate all 6 operatives each TP; re-running reproduces the same final state hash", () => {
    const first = playSeededLifecycle("ao-kernel-lifecycle");
    const s = first.state; const ao = s.approvedOps!;
    expect(s.phase).toBe("game_end");
    expect(s.tp).toBe(4);
    expect(first.tpsSeen).toEqual([1, 2, 3, 4]);
    expect(first.actions.deploy).toBe(12);
    for (const tp of [1, 2, 3, 4]) {
      expect(first.activationsByTp[tp], "TP " + tp + " activations").toBe(12);
    }
    expect(first.actions.end_activation).toBe(48);
    expect(first.actions.setup_choose_tac).toBe(2);
    expect(first.actions.tp_roll).toBe(4);
    expect(first.actions.tp_decide).toBe(4);
    expect(first.actions.primary_choose).toBe(2);
    expect(first.actions.gambit_pass).toBe(6); // TP1 has no Strategic Gambit step; TP2-4 have one pass per team
    // Every TP is a complete firefight with no leftover active operative; no repeated turn was added.
    expect(s.activeOperativeId).toBeNull();
    expect(s.counteracting).toBe(false);
    expect(s.result).not.toBeNull();
    expect(s.result!.vp).toEqual(s.vp);
    expect(s.result!.tp).toBe(4);
    for (const team of [ALPHA, BETA] as TeamId[]) {
      expect(s.operatives.filter((o) => o.team === team && o.activationState === "expended")).toHaveLength(6);
      expect(ao.teams[team]!.primary).not.toBeNull();
    }
    // Ledger arithmetic: regular category VP match the sum of ledger entries (capped ones included).
    for (const team of [ALPHA, BETA] as TeamId[]) {
      for (const category of ["crit", "kill", "tac"] as const) {
        const fromLedger = ao.ledger.filter((e) => e.team === team && e.category === category).reduce((n, e) => n + e.delta, 0);
        expect(fromLedger).toBe(ao.teams[team]!.scores[category]);
      }
    }
    // Determinism: an identical fresh run reproduces the same final state hash.
    const second = playSeededLifecycle("ao-kernel-lifecycle");
    expect(second.steps).toBe(first.steps);
    expect(stateHash(second.state)).toBe(stateHash(first.state));
  });
});